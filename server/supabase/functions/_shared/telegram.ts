// Telegram helpers: Mini App initData verification and Bot API calls.

const enc = new TextEncoder();

async function hmac(key: BufferSource, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface InitData {
  user: TgUser;
  auth_date: number;
  start_param?: string;
  query_id?: string;
}

/**
 * Validates Telegram Mini App initData (HMAC-SHA256 per Telegram docs):
 * secret = HMAC_SHA256(key="WebAppData", msg=bot_token)
 * hash   = HMAC_SHA256(key=secret, msg=data_check_string)
 * Returns parsed data or null when invalid / older than maxAgeSec.
 */
export async function verifyInitData(raw: string, botToken: string, maxAgeSec = 24 * 3600): Promise<InitData | null> {
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = await hmac(enc.encode("WebAppData"), botToken);
  const calc = toHex(await hmac(secret, dataCheckString));
  if (!safeEqual(calc, hash)) return null;

  const authDate = Number(params.get("auth_date") ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;

  const userRaw = params.get("user");
  if (!userRaw) return null;
  let user: TgUser;
  try {
    user = JSON.parse(userRaw);
  } catch {
    return null;
  }
  return {
    user,
    auth_date: authDate,
    start_param: params.get("start_param") ?? undefined,
    query_id: params.get("query_id") ?? undefined,
  };
}

// ---------------------------------------------------------------------
// Bot API
// ---------------------------------------------------------------------
import { db } from "./db.ts";

// Bot token: env secret TELEGRAM_BOT_TOKEN, or row 'telegram_bot_token' in app_secrets
// (service-role only). Cached per function instance.
let cachedToken = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
export async function botToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  const r = await db().from("app_secrets").select("value").eq("key", "telegram_bot_token").maybeSingle();
  cachedToken = (r.data?.value as string | undefined) ?? "";
  return cachedToken;
}

export class TgApiError extends Error {
  constructor(public code: number, public description: string) {
    super(`Telegram ${code}: ${description}`);
  }
}

// deno-lint-ignore no-explicit-any
export async function tg<T = any>(method: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${await botToken()}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new TgApiError(data.error_code ?? res.status, data.description ?? "unknown");
  return data.result as T;
}

// Mini App URL: env MINI_APP_URL, or row 'mini_app_url' in app_secrets (so it can be
// switched on without redeploying functions). Cached per instance for 5 minutes.
let cachedAppUrl: { v: string; at: number } | null = null;
export async function miniAppUrl(): Promise<string> {
  const env = Deno.env.get("MINI_APP_URL");
  if (env) return env;
  if (cachedAppUrl && Date.now() - cachedAppUrl.at < 300_000) return cachedAppUrl.v;
  const r = await db().from("app_secrets").select("value").eq("key", "mini_app_url").maybeSingle();
  cachedAppUrl = { v: (r.data?.value as string | undefined) ?? "", at: Date.now() };
  return cachedAppUrl.v;
}

/** Inline keyboard with a single button that opens the Mini App (undefined until the app is live). */
export async function openAppButton(text: string, startapp?: string) {
  const base = await miniAppUrl();
  if (!base) return undefined;
  const url = startapp ? `${base}${base.includes("?") ? "&" : "?"}startapp=${encodeURIComponent(startapp)}` : base;
  return { inline_keyboard: [[{ text, web_app: { url } }]] };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Webhook secret derived from the bot token, so no extra secret has to be
 * configured: HMAC_SHA256("sparta-webhook", token) → first 48 hex chars.
 */
export async function webhookSecret(): Promise<string> {
  const explicit = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  if (explicit) return explicit;
  return toHex(await hmac(enc.encode("sparta-webhook"), await botToken())).slice(0, 48);
}

export const botUsername = () => Deno.env.get("BOT_USERNAME") ?? "Spartafit_bot";

// ---------------------------------------------------------------------
// Web login (Telegram Login Widget) and web sessions for the browser admin / web app
// https://core.telegram.org/widgets/login#checking-authorization
// ---------------------------------------------------------------------
export async function verifyLoginWidget(data: Record<string, unknown>, token: string, maxAgeSec = 24 * 3600): Promise<TgUser | null> {
  const hash = String(data.hash ?? "");
  if (!hash) return null;
  const check = Object.keys(data).filter((k) => k !== "hash" && data[k] != null && data[k] !== "").sort()
    .map((k) => `${k}=${data[k]}`).join("\n");
  const secret = await crypto.subtle.digest("SHA-256", enc.encode(token));
  if (!safeEqual(toHex(await hmac(secret, check)), hash)) return null;
  const authDate = Number(data.auth_date ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  return { id: Number(data.id), first_name: String(data.first_name ?? ""), last_name: data.last_name ? String(data.last_name) : undefined, username: data.username ? String(data.username) : undefined } as TgUser;
}

const SESSION_DAYS = 7;
async function sessionKey(token: string) {
  return await hmac(enc.encode("SpartaWebSession"), token);
}
/** Signed "tgId.expiry.signature" token for the browser; no server-side storage needed. */
export async function signSession(tgId: number, token: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const body = `${tgId}.${exp}`;
  return `${body}.${toHex(await hmac(await sessionKey(token), body))}`;
}
export async function verifySession(raw: string, token: string): Promise<number | null> {
  const [id, exp, sig] = raw.split(".");
  if (!id || !exp || !sig || Number(exp) < Date.now() / 1000) return null;
  const calc = toHex(await hmac(await sessionKey(token), `${id}.${exp}`));
  return safeEqual(calc, sig) ? Number(id) : null;
}
