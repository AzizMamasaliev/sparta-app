// Service-role Supabase client. Only Edge Functions hold this key.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { parseSource, track } from "./track.ts";

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (!client) {
    client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

/** Throws on Supabase error, returns data otherwise. */
// deno-lint-ignore no-explicit-any
export function must<T = any>(res: { data: unknown; error: { message: string } | null }, ctx = "db"): T {
  if (res.error) throw new Error(`${ctx}: ${res.error.message}`);
  return res.data as T;
}

export type Lang = "uz" | "ru";

export interface UserRow {
  id: string;
  tg_id: number;
  first_name: string | null;
  username: string | null;
  lang: Lang;
  is_admin: boolean;
  ref_code: string;
  referrer_id: string | null;
  partner_id: string | null;
  first_source?: string | null;
  notify: boolean;
  blocked_bot: boolean;
  created_at: string;
}

/**
 * Insert-or-update a user by Telegram id. On first insert we attach the
 * referrer / partner from the start parameter (ref_<code> or p_<CODE>).
 */
export async function upsertTgUser(
  tgUser: {
    id: number;
    first_name?: string;
    last_name?: string;
    username?: string;
    language_code?: string;
    is_premium?: boolean;
    photo_url?: string;
  },
  startParam?: string,
): Promise<{ user: UserRow; isNew: boolean }> {
  const sb = db();
  const existing = must(await sb.from("users").select("*").eq("tg_id", tgUser.id).maybeSingle(), "user.get") as UserRow | null;

  const src = parseSource(startParam);
  if (existing) {
    const upd = must(
      await sb.from("users").update({
        ...(src ? { last_source: src.source, last_channel: src.channel, last_source_at: new Date().toISOString() } : {}),
        username: tgUser.username ?? null,
        first_name: tgUser.first_name ?? null,
        last_name: tgUser.last_name ?? null,
        photo_url: tgUser.photo_url ?? null,
        is_premium_tg: !!tgUser.is_premium,
        last_seen_at: new Date().toISOString(),
        blocked_bot: false,
      }).eq("id", existing.id).select("*").single(),
      "user.update",
    ) as UserRow;
    return { user: upd, isNew: false };
  }

  let referrer_id: string | null = null;
  let partner_id: string | null = null;
  if (startParam?.startsWith("ref_")) {
    const r = await sb.from("users").select("id, partner_id").eq("ref_code", startParam.slice(4)).maybeSingle();
    referrer_id = r.data?.id ?? null;
    partner_id = r.data?.partner_id ?? null; // a friend of a trainer's client stays with that trainer
  } else if (src?.partnerCode) {
    const p = await sb.from("partners").select("id").eq("code", src.partnerCode).eq("is_active", true).maybeSingle();
    partner_id = p.data?.id ?? null;
  }

  const lang: Lang = tgUser.language_code === "ru" ? "ru" : "uz";
  const ins = await sb.from("users").insert({
    tg_id: tgUser.id,
    username: tgUser.username ?? null,
    first_name: tgUser.first_name ?? null,
    last_name: tgUser.last_name ?? null,
    photo_url: tgUser.photo_url ?? null,
    is_premium_tg: !!tgUser.is_premium,
    lang,
    referrer_id,
    partner_id,
    first_source: src?.source ?? null,
    first_channel: src?.channel ?? null,
    last_source: src?.source ?? null,
    last_channel: src?.channel ?? null,
    last_source_at: src ? new Date().toISOString() : null,
  }).select("*").single();

  // Race: the bot and the Mini App may create the same user simultaneously.
  if (ins.error?.code === "23505") {
    const again = must(await sb.from("users").select("*").eq("tg_id", tgUser.id).single(), "user.race") as UserRow;
    return { user: again, isNew: false };
  }
  const user = must(ins, "user.insert") as UserRow;
  await sb.from("user_stats").insert({ user_id: user.id });
  if (referrer_id) await sb.rpc("check_rewards", { p_user: referrer_id }); // invite rewards for the friend who invited
  await track(user, "signup", { source: src?.source ?? "organic", channel: src?.channel ?? null, start: startParam ?? null });
  return { user, isNew: true };
}

export async function premiumUntil(userId: string): Promise<string | null> {
  const { data } = await db().rpc("premium_until", { p_user: userId });
  return (data as string | null) ?? null;
}

export async function hasPremium(userId: string): Promise<boolean> {
  const until = await premiumUntil(userId);
  return !!until && new Date(until) > new Date();
}
