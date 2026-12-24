// Operations: daily backups, error alerts for the owner, reminders for trainers about unanswered clients.
import { db } from "./db.ts";
import { adminChatIds } from "./admin.ts";
import { openAppButton, tg } from "./telegram.ts";

// deno-lint-ignore no-explicit-any
type Row = any;

/** Everything that holds user or business data. app_secrets is never copied. */
const BACKUP_TABLES = [
  "users", "profiles", "user_stats", "subscriptions", "payments", "promo_codes", "promo_redemptions",
  "partners", "coach_assignments", "coach_messages", "coach_plans",
  "workouts", "workout_sets", "personal_records", "body_metrics", "food_logs", "water_logs", "favorites",
  "user_programs", "user_achievements", "xp_events", "squads", "squad_members", "challenges", "challenge_participants",
  "feedback", "churn_reasons", "outreach_queue", "admin_audit",
  "programs", "program_days", "program_day_exercises", "exercises", "foods", "subscription_plans", "achievements", "motivation_quotes",
];
const KEEP_DAYS = 14;

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Dumps all data tables into backups/YYYY-MM-DD.json.gz and keeps the last 14 days. */
export async function dailyBackup(date: string): Promise<{ file: string; rows: number; bytes: number }> {
  const sb = db();
  const out: Record<string, Row[]> = {};
  let rows = 0;
  for (const t of BACKUP_TABLES) {
    const all: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select("*").range(from, from + 999);
      if (error) {
        out[`_error_${t}`] = [{ message: error.message }];
        break;
      }
      all.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    out[t] = all;
    rows += all.length;
  }
  const body = await gzip(JSON.stringify({ created_at: new Date().toISOString(), tables: out }));
  const file = `${date}.json.gz`;
  const up = await sb.storage.from("backups").upload(file, body, { contentType: "application/gzip", upsert: true });
  if (up.error) throw new Error("backup upload: " + up.error.message);
  // rotation
  const list = (await sb.storage.from("backups").list("", { limit: 100, sortBy: { column: "name", order: "asc" } })).data ?? [];
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  const old = list.map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n) && n.slice(0, 10) < cutoff);
  if (old.length) await sb.storage.from("backups").remove(old);
  return { file, rows, bytes: body.length };
}

/** Last backups for the admin panel. */
export async function backupList(): Promise<{ name: string; size: number; created_at: string }[]> {
  const list = (await db().storage.from("backups").list("", { limit: 30, sortBy: { column: "name", order: "desc" } })).data ?? [];
  return list.filter((f) => f.name.endsWith(".json.gz")).map((f) => ({ name: f.name, size: Number((f.metadata as Row)?.size ?? 0), created_at: f.created_at ?? "" }));
}

/** Short-lived download link for one backup (admin only). */
export async function backupLink(name: string): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name)) throw new Error("bad name");
  const { data, error } = await db().storage.from("backups").createSignedUrl(name, 600);
  if (error || !data) throw new Error("signed url: " + error?.message);
  return data.signedUrl;
}

/** Hourly: tells admins about new server errors in the last hour (one message, top messages grouped). */
export async function errorAlert(): Promise<number> {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const rows = ((await db().from("error_log").select("source, path, code, message").gte("created_at", since).limit(200)).data ?? []) as Row[];
  if (!rows.length) return 0;
  const groups = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.source}${r.path ? " " + r.path : ""}${r.code ? " [" + r.code + "]" : ""}: ${String(r.message ?? "").split("\n")[0].slice(0, 120)}`;
    groups.set(k, (groups.get(k) ?? 0) + 1);
  }
  const top = [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `• ${n}× ${k}`).join("\n");
  const text = `⚠️ SPARTA: ошибок за час — ${rows.length}\n\n${top}\n\nПодробности: веб-админка → Ошибки.`;
  for (const chat of await adminChatIds()) await tg("sendMessage", { chat_id: chat, text }).catch(() => {});
  return rows.length;
}

/**
 * Hourly (09:00–21:00 Tashkent): a client message unanswered for 12 h → reminder to the trainer (max once per 12 h);
 * unanswered for 24 h → the owner is told too.
 */
export async function coachReplyReminders(): Promise<{ coach: number; owner: number }> {
  const sb = db();
  const h12 = new Date(Date.now() - 12 * 3600_000).toISOString();
  const h24 = new Date(Date.now() - 24 * 3600_000).toISOString();
  const pending = ((await sb.from("coach_messages").select("assignment_id, created_at").eq("sender", "client").is("read_at", null).lt("created_at", h12)).data ?? []) as Row[];
  const oldest = new Map<string, string>();
  for (const m of pending) if (!oldest.has(m.assignment_id) || m.created_at < oldest.get(m.assignment_id)!) oldest.set(m.assignment_id, m.created_at);
  let coach = 0;
  const late: string[] = [];
  for (const [aid, first] of oldest) {
    const a = (await sb.from("coach_assignments").select("id, status, last_reminded_at, client_id, partners!inner(name, user_id)").eq("id", aid).single()).data as Row;
    if (!a || a.status !== "active" || (a.last_reminded_at && a.last_reminded_at > h12)) continue;
    const coachUser = (await sb.from("users").select("tg_id, lang, blocked_bot").eq("id", a.partners.user_id).maybeSingle()).data as Row;
    const client = (await sb.from("users").select("first_name").eq("id", a.client_id).maybeSingle()).data as Row;
    if (coachUser && !coachUser.blocked_bot) {
      const ru = coachUser.lang !== "uz";
      await tg("sendMessage", {
        chat_id: coachUser.tg_id,
        text: ru
          ? `⏰ ${client?.first_name ?? "Клиент"} ждёт Вашего ответа больше 12 часов. VIP-клиенты платят за внимание — ответьте, пожалуйста.`
          : `⏰ ${client?.first_name ?? "Mijoz"} 12 soatdan beri javobingizni kutmoqda. Iltimos, javob bering.`,
        reply_markup: await openAppButton(ru ? "Открыть чат" : "Chatni ochish", "partner"),
      }).catch(() => {});
      coach++;
    }
    await sb.from("coach_assignments").update({ last_reminded_at: new Date().toISOString() }).eq("id", aid);
    if (first < h24) late.push(`• ${a.partners.name} → ${client?.first_name ?? "клиент"} (с ${new Date(first).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent" })})`);
  }
  if (late.length) {
    const text = `🕒 VIP-клиенты без ответа тренера больше суток:\n${late.join("\n")}\n\nМожно сменить тренера: веб-админка → пользователь → «Тренер (VIP)».`;
    for (const chat of await adminChatIds()) await tg("sendMessage", { chat_id: chat, text }).catch(() => {});
  }
  return { coach, owner: late.length };
}
