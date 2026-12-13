// Small companion API for features added after v1 (kept separate so the main api stays stable).
// Same auth as api: Telegram initData verified with the bot token.
//   PATCH /ext/name { display_name } — name shown in the app (Telegram nickname may be "Spiderman").
import { db } from "../_shared/db.ts";
import { botToken, verifyInitData } from "../_shared/telegram.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-telegram-init-data",
  "Access-Control-Allow-Methods": "PATCH, OPTIONS",
};
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", ...cors } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const init = await verifyInitData(req.headers.get("x-telegram-init-data") ?? "", await botToken());
  if (!init) return json({ error: "invalid_init_data" }, 401);
  const path = new URL(req.url).pathname.replace(/^.*?\/ext/, "");
  if (req.method === "PATCH" && path === "/name") {
    const body = await req.json().catch(() => ({}));
    const name = String(body.display_name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (name.length < 1) return json({ error: "invalid_name" }, 422);
    const sb = db();
    const user = (await sb.from("users").select("id").eq("tg_id", init.user.id).maybeSingle()).data;
    if (!user) return json({ error: "user_not_found" }, 404);
    const r = await sb.from("profiles").update({ display_name: name }).eq("user_id", user.id);
    if (r.error) return json({ error: "db" }, 500);
    return json({ ok: true, display_name: name });
  }
  return json({ error: "not_found" }, 404);
});
