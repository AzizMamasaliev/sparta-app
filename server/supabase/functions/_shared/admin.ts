// Owner reports: daily digest and bot commands for admins (Russian only).
import { db } from "./db.ts";

// deno-lint-ignore no-explicit-any
type Row = any;

export const CHURN_LABELS: Record<string, string> = {
  bug: "Ошибка / баг",
  payment_access: "Оплата или доступ",
  trainer: "Не устроил тренер",
  price: "Дорого",
  no_result: "Нет результата",
  no_time: "Нет времени",
  other_app: "Другое приложение",
  other: "Другое",
};

export const FEEDBACK_LABELS: Record<string, string> = {
  idea: "💡 Идея",
  bug: "🐞 Ошибка",
  inconvenience: "😕 Неудобно",
  trainer: "🏋️ Тренер",
  praise: "❤️ Похвала",
  other: "💬 Другое",
};

export async function adminChatIds(): Promise<number[]> {
  const env = (Deno.env.get("ADMIN_TG_IDS") ?? "").split(",").map((s) => Number(s.trim())).filter(Boolean);
  const db_ = (await db().from("users").select("tg_id").eq("is_admin", true)).data ?? [];
  return [...new Set([...env, ...db_.map((u: Row) => Number(u.tg_id))])];
}

const n = (v: unknown) => Number(v ?? 0).toLocaleString("ru-RU");

export async function overview(days: number): Promise<Row> {
  const { data, error } = await db().rpc("admin_overview", { p_days: days });
  if (error) throw new Error("overview: " + error.message);
  return data;
}

/** Morning digest: yesterday + last 7 days. */
export async function buildDigest(): Promise<string> {
  const [d1, d7] = await Promise.all([overview(1), overview(7)]);
  const p = d1.period, w = d7.period, t = d1.totals;
  const churn = Object.entries(d7.churn ?? {}).map(([k, v]) => `${CHURN_LABELS[k] ?? k} — ${v}`).join(", ") || "нет";
  const src = (d7.sources ?? []).slice(0, 5).map((s: Row) => `${s.source}${s.channel !== "—" ? "/" + s.channel : ""}: ${s.users}`).join(", ") ||
    "нет";
  const newFb = (d1.feedback ?? {}).new ?? 0;
  return [
    "🛡 SPARTA — сводка за сутки",
    "",
    `👥 Новые: ${n(p.new_users)} · анкета: ${n(p.onboarded)}`,
    `🏋️ Тренировок: ${n(p.workouts)} · питание: ${n(p.food_logs)} записей`,
    `💳 Оплат: ${n(p.payments)} · ⭐ ${n(p.revenue_stars)} · ${n(p.revenue_uzs)} сум`,
    `🎁 Пробных: ${n(p.trials)} · экран Premium открыли: ${n(p.paywall_views)}`,
    `🚪 Ушли: ${n(p.churned)} · 💬 отзывов: ${n(p.feedback)} · ⚠️ ошибок: ${n(p.errors)}`,
    "",
    `Всего: ${n(t.users)} · активны за 7 дн.: ${n(t.active_7d)} · Premium сейчас: ${n(t.premium_now)}`,
    `За 7 дней: +${n(w.new_users)} новых, ${n(w.payments)} оплат`,
    `Источники (7 дн.): ${src}`,
    `Причины ухода (7 дн.): ${churn}`,
    newFb ? `\n📥 Необработанных отзывов: ${newFb} — /feedback` : null,
  ].filter((l) => l !== null).join("\n");
}

export async function statsText(days: number): Promise<string> {
  const o = await overview(days);
  const t = o.totals, p = o.period, f = o.funnel;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + "%" : "—");
  const goals: Record<string, string> = { lose: "похудеть", gain: "масса", tone: "рельеф", health: "здоровье", strength: "сила" };
  const g = Object.entries(o.goals ?? {}).map(([k, v]) => `${goals[k] ?? k} ${v}`).join(", ") || "—";
  return [
    `📊 SPARTA — ${days} дн.`,
    "",
    `Всего пользователей: ${n(t.users)} (анкета: ${n(t.onboarded)})`,
    `Активны: сегодня ${n(t.active_1d)} · 7 дн. ${n(t.active_7d)} · 30 дн. ${n(t.active_30d)}`,
    `Неактивны 14+ дн.: ${n(t.inactive_14d)} · заблокировали бота: ${n(t.blocked_bot)}`,
    `Premium сейчас: ${n(t.premium_now)} · платили хоть раз: ${n(t.paid_ever)}`,
    `Средний возраст: ${t.avg_age ?? "—"} · М ${n(t.male)} / Ж ${n(t.female)} · uz ${n(t.lang_uz)} / ru ${n(t.lang_ru)}`,
    `Цели: ${g}`,
    "",
    `За период: +${n(p.new_users)} новых, ${n(p.workouts)} тренировок, ${n(p.payments)} оплат (⭐ ${n(p.revenue_stars)}, ${n(p.revenue_uzs)} сум)`,
    `Воронка новых: старт ${n(f.started)} → анкета ${n(f.onboarded)} (${pct(f.onboarded, f.started)}) → тренировка ${n(f.first_workout)} (${
      pct(f.first_workout, f.started)
    }) → Premium-экран ${n(f.paywall)} → оплата ${n(f.paid)} (${pct(f.paid, f.started)})`,
  ].join("\n");
}

export async function sourcesText(days: number): Promise<string> {
  const o = await overview(days);
  const rows = (o.sources ?? []).slice(0, 20).map((s: Row) =>
    `• ${s.source}${s.channel !== "—" ? " / " + s.channel : ""}: ${s.users} чел., анкета ${s.onboarded}, активны ${s.active_7d}, оплат ${s.paid}`
  );
  const tr = (o.trainers ?? []).slice(0, 20).map((x: Row) =>
    `• ${x.name} (${x.code}, ${x.share_pct}%): ${x.users} чел., активны ${x.active_7d}, Premium ${x.premium_now}, ⭐ ${x.revenue_stars}, ушли ${x.churned}`
  );
  return [`🔗 Источники за ${days} дн.:`, ...(rows.length ? rows : ["нет данных"]), "", "🏋️ Тренеры (всё время):", ...(tr.length ? tr : ["пока нет — /trainer"])]
    .join("\n");
}

export async function feedbackText(): Promise<string> {
  const items = (await db().from("feedback").select("id, kind, rating, text, created_at, users(first_name, username)")
    .eq("status", "new").order("created_at", { ascending: false }).limit(10)).data ?? [];
  if (!items.length) return "📥 Новых отзывов нет.";
  return ["📥 Новые отзывы (последние 10):", ...items.map((f: Row) =>
    `\n#${f.id} ${FEEDBACK_LABELS[f.kind] ?? f.kind}${f.rating ? " · " + "★".repeat(f.rating) : ""} — ${f.users?.first_name ?? "—"}${
      f.users?.username ? " @" + f.users.username : ""
    }\n${(f.text ?? "").slice(0, 300)}`
  ), "\nОтметить: /done <номер>"].join("\n");
}

export async function churnText(): Promise<string> {
  const items = (await db().from("churn_reasons").select("reason, comment, was_trial, created_at, users(first_name, username)")
    .order("created_at", { ascending: false }).limit(15)).data ?? [];
  if (!items.length) return "🚪 Причин ухода пока нет.";
  const agg: Record<string, number> = {};
  for (const i of items as Row[]) agg[i.reason] = (agg[i.reason] ?? 0) + 1;
  return [
    "🚪 Почему уходят (последние 15):",
    Object.entries(agg).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${CHURN_LABELS[k] ?? k}: ${v}`).join(" · "),
    ...items.map((i: Row) =>
      `\n• ${CHURN_LABELS[i.reason] ?? i.reason}${i.was_trial ? " (после пробного)" : ""} — ${i.users?.first_name ?? "—"}${
        i.comment ? `\n  «${i.comment.slice(0, 200)}»` : ""
      }`
    ),
  ].join("\n");
}

export async function errorsText(): Promise<string> {
  const items = (await db().from("error_log").select("source, code, path, message, created_at").order("created_at", { ascending: false })
    .limit(10)).data ?? [];
  if (!items.length) return "✅ Ошибок нет.";
  return ["⚠️ Последние ошибки:", ...items.map((e: Row) =>
    `\n• ${new Date(e.created_at).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent" })} [${e.source}] ${e.path ?? ""}\n  ${
      (e.message ?? "").split("\n")[0].slice(0, 200)
    }`
  )].join("\n");
}
