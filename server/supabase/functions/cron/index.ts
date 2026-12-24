// Scheduled jobs, called by pg_cron through pg_net (migration 20261014010000_cron.sql).
// The shared secret lives in table app_secrets (key = 'cron'), readable only by the service role.
//   POST /cron?task=hourly   — expire subscriptions, workout reminders, trial-ending notices
//   POST /cron?task=weekly   — Sunday 20:00: weekly reports + squad league results in groups
import { autoAssignCoaches } from "../_shared/coach.ts";
import { coachReplyReminders, dailyBackup, errorAlert } from "../_shared/ops.ts";
import { db } from "../_shared/db.ts";
import { json, nowTashkent, todayTashkent } from "../_shared/http.ts";
import { t } from "../_shared/i18n.ts";
import { openAppButton, sleep, tg, TgApiError } from "../_shared/telegram.ts";
import { logError, track } from "../_shared/track.ts";
import { adminChatIds, buildDigest, CHURN_LABELS } from "../_shared/admin.ts";

// deno-lint-ignore no-explicit-any
type Row = any;

/** Sends once per (user, kind, day) thanks to the unique index on notification_log. */
async function notifyOnce(user: Row, kind: string, text: string, button?: string | Record<string, unknown>) {
  const sb = db();
  const lock = await sb.from("notification_log").insert({ user_id: user.id, kind, sent_on: todayTashkent() }).select("id").single();
  if (lock.error) return false; // already sent today
  try {
    const markup = typeof button === "string" ? await openAppButton(button) : button;
    await tg("sendMessage", { chat_id: user.tg_id, text, ...(markup ? { reply_markup: markup } : {}) });
    return true;
  } catch (e) {
    const err = e instanceof TgApiError ? e : null;
    await sb.from("notification_log").update({ ok: false, error: String(e) }).eq("id", lock.data.id);
    if (err?.code === 403) await sb.from("users").update({ blocked_bot: true, blocked_at: new Date().toISOString() }).eq("id", user.id);
    if (err?.code === 429) await sleep(2000);
    return false;
  } finally {
    await sleep(40); // stay well below Telegram's ~30 msg/s limit
  }
}

async function hourly() {
  const sb = db();
  const { weekday, hour } = nowTashkent();
  const ended = ((await sb.rpc("expire_subscriptions_list")).data ?? []) as Row[];
  const expired = ended.length;

  // 0) Churn survey: ask everyone whose subscription / trial just ended why they left
  let surveys = 0;
  for (const e of ended) {
    const u = (await sb.from("users").select("id, tg_id, first_name, lang, blocked_bot, partner_id").eq("id", e.user_id).maybeSingle()).data;
    if (!u) continue;
    await track(u, "sub_expired", { was_trial: e.was_trial, subscription_id: e.subscription_id });
    if (u.blocked_bot) continue;
    const ru = u.lang === "ru";
    const L: Record<string, [string, string]> = {
      bug: ["Xatolik / ishlamadi", "Ошибка / не работало"],
      payment_access: ["Toʻlov yoki kirish muammosi", "Проблема с оплатой или доступом"],
      trainer: ["Murabbiy yoqmadi", "Не устроил тренер"],
      price: ["Qimmat", "Дорого"],
      no_result: ["Natija boʻlmadi", "Нет результата"],
      no_time: ["Vaqt yoʻq", "Нет времени"],
      other_app: ["Boshqa ilova", "Другое приложение"],
      other: ["Boshqa sabab", "Другое"],
    };
    const keys = Object.keys(CHURN_LABELS);
    const rows = [];
    for (let i = 0; i < keys.length; i += 2) {
      rows.push(keys.slice(i, i + 2).map((k) => ({ text: L[k][ru ? 1 : 0], callback_data: `churn:${k}:${e.subscription_id}` })));
    }
    const text = t(e.was_trial ? "churn_q_trial" : "churn_q", u.lang, { name: u.first_name ?? "" });
    if (await notifyOnce(u, "churn_survey", text, { inline_keyboard: rows })) surveys++;
  }

  // 1) Workout reminders: users whose reminder hour is now and today is a planned day
  const hh = String(hour).padStart(2, "0");
  const due = (await sb.from("profiles")
    .select("user_id, remind_time, workout_days, level, users!inner(id, tg_id, first_name, lang, notify, blocked_bot)")
    .contains("workout_days", [weekday])
    .gte("remind_time", `${hh}:00`).lt("remind_time", `${hh}:59:59`)
    .eq("users.notify", true).eq("users.blocked_bot", false)).data ?? [] as Row[];

  let reminders = 0;
  for (const p of due as Row[]) {
    const u = p.users;
    const trained = (await sb.from("workouts").select("id", { count: "exact", head: true }).eq("user_id", u.id)
      .gte("started_at", `${todayTashkent()}T00:00:00+05:00`)).count ?? 0;
    if (trained > 0) continue;
    const st = (await sb.from("user_stats").select("current_streak").eq("user_id", u.id).maybeSingle()).data;
    const text = t("reminder_workout", u.lang, {
      name: u.first_name ?? "",
      title: u.lang === "ru" ? "Тренировка" : "Mashgʻulot",
      minutes: p.level === "beginner" ? 20 : p.level === "advanced" ? 50 : 40,
      streak: st?.current_streak ?? 0,
    }) + (p.level === "beginner" ? "\n\n" + t("reminder_beginner", u.lang) : "");
    if (await notifyOnce(u, "workout_reminder", text, t("start_workout", u.lang))) reminders++;
  }

  // 2) Trial ends within 24h (sent at 12:00)
  let trials = 0;
  if (hour === 12) {
    const soon = (await sb.from("subscriptions").select("user_id, users!inner(id, tg_id, lang, blocked_bot)")
      .eq("status", "trial").gt("current_period_end", new Date().toISOString())
      .lt("current_period_end", new Date(Date.now() + 24 * 3600_000).toISOString())
      .eq("users.blocked_bot", false)).data ?? [];
    for (const s of soon as Row[]) if (await notifyOnce(s.users, "trial_ending", t("trial_ending", s.users.lang), "Premium")) trials++;
  }

  // 3) Streak at risk (sent at 20:00): last workout 2 days ago, streak ≥ 3
  let streaks = 0;
  if (hour === 20) {
    const risk = (await sb.from("user_stats").select("current_streak, users!inner(id, tg_id, lang, notify, blocked_bot)")
      .eq("last_active_on", todayTashkent(-2)).gte("current_streak", 3)
      .eq("users.notify", true).eq("users.blocked_bot", false)).data ?? [];
    for (const r of risk as Row[]) {
      if (
        await notifyOnce(
          r.users,
          "streak_risk",
          t("reminder_streak_risk", r.users.lang, { streak: r.current_streak }),
          t("start_workout", r.users.lang),
        )
      ) streaks++;
    }
  }
  // 3b) 19:00 — ask users who disappeared 14+ days ago what stopped them (once per 60 days)
  let inactive = 0;
  if (hour === 19) {
    const since60 = new Date(Date.now() - 60 * 86400_000).toISOString();
    const cand = (await sb.from("users").select("id, tg_id, first_name, lang, partner_id")
      .lt("last_seen_at", new Date(Date.now() - 14 * 86400_000).toISOString()).gt("last_seen_at", since60)
      .eq("blocked_bot", false).limit(200)).data ?? [];
    const asked = cand.length
      ? new Set(((await sb.from("notification_log").select("user_id").eq("kind", "inactive_survey")
        .in("user_id", cand.map((u: Row) => u.id)).gt("created_at", since60)).data ?? []).map((r: Row) => r.user_id))
      : new Set();
    const L: [string, string, string][] = [
      ["no_time", "Vaqt yoʻq", "Нет времени"],
      ["no_result", "Natija boʻlmadi", "Нет результата"],
      ["bug", "Ilovada muammo", "Что-то не работало"],
      ["trainer", "Murabbiy / dastur yoqmadi", "Не подошла программа / тренер"],
      ["other_app", "Boshqa ilova", "Другое приложение"],
      ["other", "Boshqa sabab", "Другое"],
    ];
    for (const u of cand) {
      if (asked.has(u.id)) continue;
      const ru = u.lang === "ru";
      const rows = [];
      for (let i = 0; i < L.length; i += 2) {
        rows.push(L.slice(i, i + 2).map(([k, uz, r]) => ({ text: ru ? r : uz, callback_data: `churn:${k}:inactive` })));
      }
      if (await notifyOnce(u, "inactive_survey", t("inactive_q", u.lang, { name: u.first_name ?? "" }), { inline_keyboard: rows })) {
        inactive++;
        await track(u, "inactive_survey");
      }
    }
  }

  // 4) Owner digest at 09:00 Tashkent
  let digest = 0;
  if (hour === 9) {
    const text = await buildDigest();
    for (const chatId of await adminChatIds()) {
      const lock = await sb.from("app_events").select("id", { count: "exact", head: true }).eq("kind", "admin_digest")
        .eq("props->>chat", String(chatId)).gt("created_at", new Date(Date.now() - 20 * 3600_000).toISOString());
      if ((lock.count ?? 0) > 0) continue;
      try {
        await tg("sendMessage", { chat_id: chatId, text });
        await sb.from("app_events").insert({ kind: "admin_digest", props: { chat: String(chatId) } });
        digest++;
      } catch (e) {
        await logError("cron", e, { code: "admin_digest", props: { chat: chatId } });
      }
    }
  }
  // 4a) VIP coaching: assign a coach after 24 h without a choice; end coaching when VIP has ended
  let coaches = 0;
  try {
    coaches = await autoAssignCoaches();
    const act = ((await sb.from("coach_assignments").select("id, client_id").eq("status", "active")).data ?? []) as Row[];
    for (const a of act) {
      const tier = Number((await sb.rpc("user_tier", { p_user: a.client_id })).data ?? 0);
      if (tier < 3) await sb.from("coach_assignments").update({ status: "ended", ended_at: new Date().toISOString(), end_reason: "vip_ended" }).eq("id", a.id);
    }
  } catch (e) {
    console.error("coaching", e);
  }

  // 4c) Trainers: unanswered VIP clients (daytime only)
  let replies = { coach: 0, owner: 0 };
  if (hour >= 9 && hour <= 21) {
    try {
      replies = await coachReplyReminders();
    } catch (e) {
      await logError("cron", e, { code: "coach_reminders" });
    }
  }

  // 4d) Daily backup at 03:00 Tashkent
  let backup: unknown = null;
  if (hour === 3) {
    try {
      backup = await dailyBackup(todayTashkent());
    } catch (e) {
      await logError("cron", e, { code: "backup" });
    }
  }

  // 4b) Body measurements: Sundays at 11:00, if the last one is older than 14 days and we have not asked in 13 days
  let measure = 0;
  if (hour === 11 && weekday === 7) {
    const cutoff = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10);
    const asked = new Date(Date.now() - 13 * 86400_000).toISOString().slice(0, 10);
    const users = ((await sb.from("profiles").select("onboarding_done_at, users!inner(id, tg_id, lang, notify, blocked_bot)")
      .not("onboarding_done_at", "is", null).lt("onboarding_done_at", cutoff)
      .eq("users.notify", true).eq("users.blocked_bot", false).limit(5000)).data ?? []) as Row[];
    for (const r of users) {
      const u = r.users;
      const last = (await sb.from("body_metrics").select("measured_on").eq("user_id", u.id).order("measured_on", { ascending: false }).limit(1).maybeSingle()).data;
      if (last && last.measured_on > cutoff) continue;
      const recent = (await sb.from("notification_log").select("id", { count: "exact", head: true }).eq("user_id", u.id).eq("kind", "measure").gte("sent_on", asked)).count ?? 0;
      if (recent) continue;
      if (await notifyOnce(u, "measure", t("measure_reminder", u.lang), t("open_app", u.lang))) measure++;
    }
  }

  // 5) Daily motivation at 08:00 (users can switch it off with the button under the message)
  let motivation = 0;
  if (hour === 8) {
    const quotes = ((await sb.from("motivation_quotes").select("id, text_uz, text_ru").eq("is_active", true).order("id")).data ?? []) as Row[];
    if (quotes.length) {
      const day = Math.floor(Date.now() / 86400_000);
      const users = ((await sb.from("users").select("id, tg_id, lang, first_name").eq("notify", true).eq("motivation", true)
        .eq("blocked_bot", false).limit(5000)).data ?? []) as Row[];
      const app = await openAppButton("💪 SPARTA");
      for (const u of users) {
        const q = quotes[(day + Number(u.tg_id)) % quotes.length];
        const ru = u.lang === "ru";
        const kb = [...(app?.inline_keyboard ?? []), [{ text: ru ? "🔕 Не присылать мотивацию" : "🔕 Motivatsiya yubormang", callback_data: "motiv:off" }]];
        const text = `${ru ? "☀️ Доброе утро" : "☀️ Xayrli tong"}${u.first_name ? ", " + u.first_name : ""}!\n\n${ru ? q.text_ru : q.text_uz}`;
        if (await notifyOnce(u, "motivation", text, { inline_keyboard: kb })) motivation++;
      }
    }
  }

  // 6) Partner outreach: 5 ready messages to the owner on weekdays at 13:00
  let outreach = 0;
  if (hour === 13 && weekday <= 5) {
    const today = todayTashkent();
    const done = (await sb.from("outreach_queue").select("id", { count: "exact", head: true }).eq("sent_on", today)).count ?? 0;
    if (done === 0) {
      const rows = ((await sb.from("outreach_queue").select("*").eq("status", "new").order("id").limit(5)).data ?? []) as Row[];
      const left = (await sb.from("outreach_queue").select("id", { count: "exact", head: true }).eq("status", "new")).count ?? 0;
      const chats = await adminChatIds();
      if (rows.length) {
        for (const chat of chats) {
          await tg("sendMessage", { chat_id: chat, text: `📨 Партнёры на сегодня: ${rows.length} сообщений (≈5 минут).\nКопируйте текст и отправляйте в Instagram, затем отмечайте кнопкой. Осталось в списке: ${left}.` }).catch(() => {});
        }
        for (const r of rows) {
          const kb = { inline_keyboard: [[{ text: "✅ Отправил", callback_data: `out:done:${r.id}` }, { text: "⏭ Пропустить", callback_data: `out:skip:${r.id}` }],
            [{ text: "💬 Ответил", callback_data: `out:replied:${r.id}` }, { text: "🤝 Подключился", callback_data: `out:joined:${r.id}` }]] };
          const head = `👤 ${r.name} · ${r.kind === "gym" ? "зал" : r.kind === "blogger" ? "блогер" : "тренер"}${r.city ? " · " + r.city : ""}\n📍 ${r.contact ?? "—"}${String(r.contact ?? "").startsWith("@") ? `\nhttps://instagram.com/${String(r.contact).slice(1)}` : ""}`;
          for (const chat of chats) {
            await tg("sendMessage", { chat_id: chat, text: head, disable_web_page_preview: true }).catch(() => {});
            await tg("sendMessage", { chat_id: chat, text: r.message, reply_markup: kb }).catch(() => {});
          }
          await sb.from("outreach_queue").update({ status: "sent_to_owner", sent_on: today, updated_at: new Date().toISOString() }).eq("id", r.id);
          outreach++;
        }
      }
    }
  }
  // last: alert admins about errors of the past hour (includes errors from the steps above)
  let errors = 0;
  try {
    errors = await errorAlert();
  } catch (e) {
    console.error("errorAlert", e);
  }
  return { expired, surveys, inactive, reminders, trials, streaks, digest, measure, coaches, replies, backup, errors, motivation, outreach };
}

async function weekly() {
  const sb = db();
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();

  // Squad results into linked groups
  const squads = (await sb.from("squads").select("id, name, tg_chat_id").not("tg_chat_id", "is", null)).data ?? [];
  let boards = 0;
  for (const s of squads) {
    const board = ((await sb.rpc("squad_week_board", { p_squad: s.id })).data ?? []) as Row[];
    if (!board.length || board[0].xp_week === 0) continue;
    const medals = ["🥇", "🥈", "🥉"];
    const rows = board.slice(0, 10).map((r, i) => `${medals[i] ?? `${i + 1}.`} ${r.first_name ?? "—"} — ${r.xp_week} XP`).join("\n");
    try {
      await tg("sendMessage", {
        chat_id: s.tg_chat_id,
        text: t("squad_board", "uz", { squad: s.name, rows, winner: board[0].first_name ?? "—" }) + "\n\n" +
          t("squad_board", "ru", { squad: s.name, rows, winner: board[0].first_name ?? "—" }),
      });
      boards++;
    } catch (e) {
      if (e instanceof TgApiError && (e.code === 403 || e.code === 400)) {
        await sb.from("squads").update({ tg_chat_id: null }).eq("id", s.id);
      }
    }
    await sleep(60);
  }

  // Personal weekly report for users who trained this week
  const active =
    (await sb.from("workouts").select("user_id, total_volume_kg").gte("started_at", weekAgo).not("finished_at", "is", null)).data ?? [];
  const agg = new Map<string, { n: number; vol: number }>();
  for (const w of active) {
    const a = agg.get(w.user_id) ?? { n: 0, vol: 0 };
    a.n++;
    a.vol += Number(w.total_volume_kg);
    agg.set(w.user_id, a);
  }
  let reports = 0;
  for (const [userId, a] of agg) {
    const u = (await sb.from("users").select("id, tg_id, lang, notify, blocked_bot").eq("id", userId).single()).data;
    if (!u || !u.notify || u.blocked_bot) continue;
    const xp = ((await sb.from("xp_events").select("amount").eq("user_id", userId).gte("created_at", weekAgo)).data ?? []).reduce(
      (s: number, r: Row) => s + r.amount,
      0,
    );
    const m = (await sb.from("body_metrics").select("weight_kg, measured_on").eq("user_id", userId).not("weight_kg", "is", null).order(
      "measured_on",
      { ascending: false },
    ).limit(2)).data ?? [];
    const weight = m.length === 2
      ? `${m[0].weight_kg} kg (${(Number(m[0].weight_kg) - Number(m[1].weight_kg)).toFixed(1)})`
      : m[0]
      ? `${m[0].weight_kg} kg`
      : "—";
    if (
      await notifyOnce(u, "weekly_report", t("weekly_report", u.lang, { workouts: a.n, volume: Math.round(a.vol), xp, weight }), "SPARTA")
    ) reports++;
  }
  // Owner: weekly summary of partner outreach and growth
  const oq = ((await sb.from("outreach_queue").select("status, updated_at")).data ?? []) as Row[];
  const wk = (r: Row) => r.updated_at >= weekAgo;
  const cnt = (st: string[], recent = true) => oq.filter((r) => st.includes(r.status) && (!recent || wk(r))).length;
  const [newUsers, newPartners, paid] = await Promise.all([
    sb.from("users").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
    sb.from("partners").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
    sb.from("payments").select("id", { count: "exact", head: true }).eq("status", "paid").gte("paid_at", weekAgo),
  ]);
  const summary = `📊 Итог недели SPARTA\n\n` +
    `Партнёрам отправлено: ${cnt(["done", "replied", "joined"])}\nОтветили: ${cnt(["replied", "joined"])}\nПодключились: ${cnt(["joined"])}\n` +
    `В очереди осталось: ${cnt(["new"], false)}\n\nНовых пользователей: ${newUsers.count ?? 0}\nНовых партнёров: ${newPartners.count ?? 0}\nОплат: ${paid.count ?? 0}\n\n` +
    `Подробности — в админ-панели.`;
  for (const chat of await adminChatIds()) await tg("sendMessage", { chat_id: chat, text: summary }).catch(() => {});

  return { boards, reports };
}

Deno.serve(async (req) => {
  const secret = (await db().from("app_secrets").select("value").eq("key", "cron").maybeSingle()).data?.value;
  if (!secret || req.headers.get("x-cron-secret") !== secret) return new Response("forbidden", { status: 403 });
  const task = new URL(req.url).searchParams.get("task");
  try {
    if (task === "hourly") return json(await hourly());
    if (task === "weekly") return json(await weekly());
    return json({ error: "unknown_task" }, 400);
  } catch (e) {
    console.error("cron", task, e);
    await logError("cron", e, { code: task ?? undefined });
    return json({ error: String(e) }, 500);
  }
});
