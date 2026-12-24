// HTTP helpers shared by all Edge Functions.

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "content-type, x-telegram-init-data, x-web-session, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders, ...extra },
  });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
  console.error("unhandled", e);
  return json({ error: "internal" }, 500);
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  if (req.method === "GET" || req.method === "DELETE") return {} as T;
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

// --- tiny validators (no dependency) ---
export function num(v: unknown, min: number, max: number, field: string, optional = false): number | undefined {
  if (v === undefined || v === null || v === "") {
    if (optional) return undefined;
    throw new HttpError(422, "invalid_" + field);
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(422, "invalid_" + field);
  return n;
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string, optional = false): T | undefined {
  if (v === undefined || v === null) {
    if (optional) return undefined;
    throw new HttpError(422, "invalid_" + field);
  }
  if (!allowed.includes(v as T)) throw new HttpError(422, "invalid_" + field);
  return v as T;
}

export function strArr(v: unknown, allowed: readonly string[] | null, field: string, max = 20): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) throw new HttpError(422, "invalid_" + field);
  for (const x of v) {
    if (typeof x !== "string" || (allowed && !allowed.includes(x))) throw new HttpError(422, "invalid_" + field);
  }
  return v as string[];
}

/** Today's date in Tashkent (UTC+5, no DST) as YYYY-MM-DD. */
export function todayTashkent(offsetDays = 0): string {
  return new Date(Date.now() + 5 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
}

/** ISO weekday 1..7 and hour in Tashkent. */
export function nowTashkent(): { weekday: number; hour: number; date: string } {
  const d = new Date(Date.now() + 5 * 3600_000);
  const wd = d.getUTCDay();
  return { weekday: wd === 0 ? 7 : wd, hour: d.getUTCHours(), date: d.toISOString().slice(0, 10) };
}
