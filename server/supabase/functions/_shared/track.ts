// Analytics foundation: traffic sources, event log, error log.
// Everything here is fire-and-forget: analytics must never break the user flow.
import { db } from "./db.ts";

/**
 * Start-parameter formats:
 *   tr_<CODE>_<channel>  — trainer / blogger link, e.g. tr_ALISHER_reels
 *   tr_<CODE>            — trainer link without channel
 *   p_<CODE>             — legacy partner link
 *   src_<channel>        — our own channel, e.g. src_instagram, src_gym, src_ads
 *   ref_<code>           — friend invitation
 */
export interface Source {
  partnerCode?: string;
  source: string;
  channel: string | null;
}

const clean = (s: string) => s.replace(/[^A-Za-z0-9-]/g, "").slice(0, 32);

export function parseSource(param?: string | null): Source | null {
  if (!param) return null;
  if (param.startsWith("tr_")) {
    const [code, ...rest] = param.slice(3).split("_");
    if (!code) return null;
    const c = clean(code).toUpperCase();
    return { partnerCode: c, source: c, channel: rest.length ? clean(rest.join("-")).toLowerCase() : null };
  }
  if (param.startsWith("p_")) {
    const c = clean(param.slice(2)).toUpperCase();
    return { partnerCode: c, source: c, channel: null };
  }
  if (param.startsWith("src_")) return { source: "own", channel: clean(param.slice(4)).toLowerCase() || null };
  if (param.startsWith("ref_")) return { source: "referral", channel: "friend" };
  return null;
}

type UserLike = { id: string; partner_id?: string | null } | null | undefined;

export function track(user: UserLike, kind: string, props: Record<string, unknown> = {}): Promise<void> {
  return (async () => {
    try {
      await db().from("app_events").insert({ user_id: user?.id ?? null, partner_id: user?.partner_id ?? null, kind, props });
    } catch (e) {
      console.error("track", kind, e);
    }
  })();
}

export function logError(
  source: "api" | "bot" | "cron" | "app",
  err: unknown,
  extra: { user_id?: string | null; code?: string; path?: string; props?: Record<string, unknown> } = {},
): Promise<void> {
  return (async () => {
    try {
      const message = err instanceof Error ? `${err.message}\n${(err.stack ?? "").split("\n").slice(1, 4).join("\n")}` : String(err);
      await db().from("error_log").insert({
        source,
        user_id: extra.user_id ?? null,
        code: extra.code ?? null,
        path: extra.path ?? null,
        message: message.slice(0, 2000),
        props: extra.props ?? {},
      });
    } catch (e) {
      console.error("logError", e);
    }
  })();
}
