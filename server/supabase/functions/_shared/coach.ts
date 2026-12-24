// Trainers & VIP: who coaches whom, and the bot notifications around it.
// Rules: a client who came by a trainer's link gets that trainer; others pick from the catalog;
// if nobody is picked within 24 h, the least-loaded free coach is assigned; the owner can reassign.
import { db } from "./db.ts";
import { openAppButton, tg } from "./telegram.ts";
import { track } from "./track.ts";
import { adminChatIds } from "./admin.ts";

type Row = Record<string, any>;

export async function activeAssignment(clientId: string) {
  return (await db().from("coach_assignments").select("id, coach_id, source, created_at, partners!inner(id, name, bio, specialization, photo_url, city, instagram, user_id)")
    .eq("client_id", clientId).eq("status", "active").maybeSingle()).data as Row | null;
}

async function freeCoaches(): Promise<Row[]> {
  return ((await db().rpc("available_coaches")).data ?? []) as Row[];
}

/** Ends the current assignment (if any) and links the client to the coach. */
export async function assignCoach(clientId: string, coachId: string, source: "own" | "chosen" | "auto" | "admin", reason?: string) {
  const sb = db();
  const cur = await activeAssignment(clientId);
  if (cur?.coach_id === coachId) return cur;
  if (cur) await sb.from("coach_assignments").update({ status: "ended", ended_at: new Date().toISOString(), end_reason: reason ?? "reassigned" }).eq("id", cur.id);
  const ins = await sb.from("coach_assignments").insert({ client_id: clientId, coach_id: coachId, source }).select("id").single();
  if (ins.error) throw new Error("coach.assign: " + ins.error.message);
  await notifyAssigned(clientId, coachId);
  await track({ id: clientId } as never, "coach_assigned", { coach: coachId, source });
  return await activeAssignment(clientId);
}

async function notifyAssigned(clientId: string, coachId: string) {
  const sb = db();
  const [client, coach] = await Promise.all([
    sb.from("users").select("tg_id, first_name, lang, blocked_bot").eq("id", clientId).single(),
    sb.from("partners").select("name, users:user_id(tg_id, lang)").eq("id", coachId).single(),
  ]);
  const c = client.data as Row, p = coach.data as Row;
  if (c && !c.blocked_bot) {
    const ru = c.lang === "ru";
    await tg("sendMessage", {
      chat_id: c.tg_id,
      text: ru ? `👑 Ваш личный тренер — ${p.name}.\nНапишите ему в приложении: Профиль → «Мой тренер». Он увидит Ваши тренировки, вес и питание и составит план.`
        : `👑 Shaxsiy murabbiyingiz — ${p.name}.\nIlovada yozing: Profil → «Mening murabbiyim». U mashgʻulot, vazn va ovqatlanishingizni koʻrib, reja tuzadi.`,
      reply_markup: await openAppButton(ru ? "💬 Написать тренеру" : "💬 Murabbiyga yozish", "coach"),
    }).catch(() => {});
  }
  if (p?.users?.tg_id) {
    const ru = p.users.lang !== "uz";
    await tg("sendMessage", {
      chat_id: p.users.tg_id,
      text: ru ? `🆕 У Вас новый VIP-клиент: ${c?.first_name ?? "клиент"}.\nОткройте кабинет партнёра → «VIP-клиенты», поздоровайтесь и составьте план в течение дня.`
        : `🆕 Yangi VIP-mijoz: ${c?.first_name ?? "mijoz"}.\nHamkor kabineti → «VIP-mijozlar» boʻlimida salom bering va bir kun ichida reja tuzing.`,
      reply_markup: await openAppButton(ru ? "📋 Открыть кабинет" : "📋 Kabinetni ochish", "partner"),
    }).catch(() => {});
  }
}

/** After a VIP purchase: own trainer if the client came by a trainer's link, otherwise ask to choose. */
export async function onVipStart(clientId: string) {
  const sb = db();
  if (await activeAssignment(clientId)) return;
  const u = (await sb.from("users").select("tg_id, lang, partner_id").eq("id", clientId).single()).data as Row;
  if (u?.partner_id) {
    const own = (await freeCoaches()).find((c) => c.id === u.partner_id);
    if (own) {
      await assignCoach(clientId, own.id, "own");
      return;
    }
  }
  const ru = u?.lang === "ru";
  await tg("sendMessage", {
    chat_id: u.tg_id,
    text: ru ? "👑 VIP активирован! Выберите личного тренера в приложении — если не выберете за 24 часа, мы подберём свободного тренера сами."
      : "👑 VIP faollashdi! Ilovada shaxsiy murabbiyni tanlang — 24 soat ichida tanlamasangiz, boʻsh murabbiyni oʻzimiz tayinlaymiz.",
    reply_markup: await openAppButton(ru ? "👑 Выбрать тренера" : "👑 Murabbiy tanlash", "coach"),
  }).catch(() => {});
}

/** Cron: VIP clients without a coach for more than 24 h get the least-loaded free coach. */
export async function autoAssignCoaches(): Promise<number> {
  const sb = db();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const subs = ((await sb.from("subscriptions").select("user_id, started_at, subscription_plans!inner(tier)")
    .in("status", ["active", "trial", "past_due"]).gt("current_period_end", new Date().toISOString())
    .eq("subscription_plans.tier", 3).lt("started_at", dayAgo)).data ?? []) as Row[];
  let n = 0;
  for (const s of subs) {
    if (await activeAssignment(s.user_id)) continue;
    const free = await freeCoaches();
    if (!free.length) {
      for (const chat of await adminChatIds()) {
        await tg("sendMessage", { chat_id: chat, text: "⚠️ VIP-клиент ждёт тренера больше суток, а свободных тренеров нет. Назначьте вручную: админка → Люди → карточка клиента." }).catch(() => {});
      }
      break;
    }
    await assignCoach(s.user_id, free[0].id, "auto");
    n++;
  }
  return n;
}

/** Bot ping about a new chat message, at most one per 10 minutes per recipient. */
export async function notifyMessage(assignmentId: string, to: "client" | "coach", preview: string) {
  const sb = db();
  const a = (await sb.from("coach_assignments").select("client_id, partners!inner(name, user_id)").eq("id", assignmentId).single()).data as Row;
  const recipientId = to === "client" ? a.client_id : a.partners.user_id;
  const r = (await sb.from("users").select("id, tg_id, lang, first_name, blocked_bot").eq("id", recipientId).single()).data as Row;
  if (!r || r.blocked_bot) return;
  const bucket = Math.floor(Date.now() / 600_000); // 10-minute windows (notification_log is unique per user/kind/day)
  const recent = (await sb.from("notification_log").select("id", { count: "exact", head: true }).eq("user_id", r.id).in("kind", [`cm:${bucket}`, `cm:${bucket - 1}`])).count ?? 0;
  if (recent) return;
  const ru = r.lang !== "uz";
  const from = to === "client" ? a.partners.name : (ru ? "клиент" : "mijoz");
  await tg("sendMessage", {
    chat_id: r.tg_id,
    text: `💬 ${ru ? "Новое сообщение от" : "Yangi xabar:"} ${from}:\n«${preview.slice(0, 140)}${preview.length > 140 ? "…" : ""}»`,
    reply_markup: await openAppButton(ru ? "Ответить" : "Javob berish", to === "client" ? "coach" : "partner"),
  }).catch(() => {});
  await sb.from("notification_log").insert({ user_id: r.id, kind: `cm:${bucket}`, sent_on: new Date().toISOString().slice(0, 10), ok: true });
}
