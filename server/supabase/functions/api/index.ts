// SPARTA API — the only door to user data (BFF pattern).
// Every request carries Telegram initData in the "X-Telegram-Init-Data" header;
// it is verified with the bot token, then the service-role client is used.
//
// Deployed with verify_jwt = false (see supabase/config.toml).
import { db, must, premiumUntil, upsertTgUser, type UserRow } from "../_shared/db.ts";
import { corsHeaders, errorResponse, HttpError, json, num, oneOf, readJson, strArr, todayTashkent } from "../_shared/http.ts";
import { botToken, botUsername, signSession, tg, TgApiError, verifyInitData, verifyLoginWidget, verifySession } from "../_shared/telegram.ts";
import { calcTargets, e1rm, type Goal, portionMacros, type Sex, workoutKcal } from "../_shared/nutrition.ts";
import { createStarsInvoiceLink, startTrial } from "../_shared/billing.ts";
import { translit } from "../_shared/parse.ts";
import { logError, track } from "../_shared/track.ts";
import { activeAssignment, assignCoach, notifyMessage } from "../_shared/coach.ts";
import { backupLink, backupList, dailyBackup } from "../_shared/ops.ts";

const GOALS = ["lose", "gain", "tone", "health", "strength"] as const;
const LEVELS = ["beginner", "intermediate", "advanced"] as const;
const PLACES = ["home", "gym", "outdoor", "any"] as const;
const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
const HEALTH = ["knees", "back", "shoulders", "pressure", "heart", "pregnancy", "diabetes"] as const;
const EQUIPMENT = [
  "none",
  "dumbbells",
  "barbell",
  "pullup_bar",
  "dip_bars",
  "bench",
  "cable",
  "machine",
  "kettlebell",
  "bands",
  "mat",
] as const;

interface Ctx {
  user: UserRow;
  premium: boolean;
  /** 0 = free, 1 = Standard, 2 = Premium, 3 = Individual */
  tier: number;
  premiumUntil: string | null;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
}
type Handler = (ctx: Ctx) => Promise<unknown>;

// ---------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------
const routes: { method: string; pattern: RegExp; keys: string[]; handler: Handler; admin?: boolean }[] = [];
function route(method: string, path: string, handler: Handler, admin = false) {
  const keys: string[] = [];
  const pattern = new RegExp("^" + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "$");
  routes.push({ method, pattern, keys, handler, admin });
}

// ---------------------------------------------------------------------
// Me & profile
// ---------------------------------------------------------------------
route("GET", "/me", async ({ user, premium, premiumUntil, tier }) => {
  const sb = db();
  const [profile, stats, program] = await Promise.all([
    sb.from("profiles").select("*").eq("user_id", user.id).maybeSingle(),
    sb.from("user_stats").select("*").eq("user_id", user.id).maybeSingle(),
    sb.from("user_programs").select("*, programs(slug, title_uz, title_ru, weeks, days_per_week)").eq("user_id", user.id).eq(
      "status",
      "active",
    ).maybeSingle(),
  ]);
  const partner = (await sb.from("partners").select("id, name, code").eq("user_id", user.id).eq("is_active", true).maybeSingle()).data;
  return { user, profile: profile.data, stats: stats.data, active_program: program.data, premium, tier, premium_until: premiumUntil, partner };
});

// ---------------------------------------------------------------------
// Partner cabinet: a trainer / blogger / gym sees only their own clients
// ---------------------------------------------------------------------
async function myPartner(userId: string) {
  const p = (await db().from("partners").select("id, code").eq("user_id", userId).eq("is_active", true).maybeSingle()).data;
  if (!p) throw new HttpError(403, "not_partner");
  return p;
}

route("GET", "/partner/overview", async ({ user, query }) => {
  const p = await myPartner(user.id);
  const days = num(query.get("days") ?? 30, 1, 365, "days")!;
  const data = must(await db().rpc("admin_partner", { p_id: p.id, p_days: days }), "partner.overview") as Record<string, unknown>;
  const partner = data.partner as Record<string, unknown>;
  return {
    ...data,
    partner: { name: partner.name, code: partner.code, kind: partner.kind, share_pct: partner.share_pct, instagram: partner.instagram },
    links: trainerLinks(p.code),
  };
});

route("GET", "/partner/clients", async ({ user, query }) => {
  const p = await myPartner(user.id);
  const sb = db();
  const filter = query.get("filter") ?? "all";
  let req = sb.from("users").select("id, first_name, created_at, last_seen_at, first_channel, blocked_bot, profiles(goal, onboarding_done_at)")
    .eq("partner_id", p.id).order("last_seen_at", { ascending: false }).limit(300);
  if (filter === "active") req = req.gt("last_seen_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  if (filter === "inactive") req = req.lt("last_seen_at", new Date(Date.now() - 14 * 86400_000).toISOString());
  const users = must(await req, "partner.clients") as Array<Record<string, unknown> & { id: string }>;
  const ids = users.map((u) => u.id);
  const [subs, wk] = ids.length
    ? await Promise.all([
      sb.from("subscriptions").select("user_id, status").in("user_id", ids).in("status", ["trial", "active"]).gt("current_period_end", new Date().toISOString()),
      sb.from("workouts").select("user_id").in("user_id", ids).not("finished_at", "is", null).gt("finished_at", new Date(Date.now() - 30 * 86400_000).toISOString()),
    ])
    : [{ data: [] }, { data: [] }];
  const prem = new Map((subs.data ?? []).map((s) => [s.user_id, s.status]));
  const cnt = new Map<string, number>();
  for (const w of wk.data ?? []) cnt.set(w.user_id, (cnt.get(w.user_id) ?? 0) + 1);
  // Only what a trainer needs to help: first name, goal, activity. No Telegram IDs or usernames.
  let rows = users.map((u) => ({
    id: u.id, first_name: u.first_name, created_at: u.created_at, last_seen_at: u.last_seen_at, channel: u.first_channel,
    blocked_bot: u.blocked_bot, goal: (u.profiles as { goal?: string } | null)?.goal ?? null,
    onboarded: Boolean((u.profiles as { onboarding_done_at?: string } | null)?.onboarding_done_at),
    premium: prem.get(u.id) ?? null, workouts_30d: cnt.get(u.id) ?? 0,
  }));
  if (filter === "premium") rows = rows.filter((r) => r.premium);
  if (filter === "no_onboarding") rows = rows.filter((r) => !r.onboarded);
  return { clients: rows };
});

route("POST", "/lang", async ({ user, body }) => {
  const lang = oneOf(body.lang, ["uz", "ru"] as const, "lang")!;
  must(await db().from("users").update({ lang }).eq("id", user.id), "lang");
  return { ok: true, lang };
});

const DAYS: Record<number, number[]> = { 1: [3], 2: [2, 5], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7] };
export function defaultWorkoutDays(n: number): number[] {
  return DAYS[Math.min(7, Math.max(1, Math.round(n || 3)))];
}

async function saveProfile(user: UserRow, body: Record<string, unknown>, finishOnboarding: boolean) {
  const sb = db();
  const current = (await sb.from("profiles").select("*").eq("user_id", user.id).maybeSingle()).data ?? {};
  const year = new Date().getFullYear();
  const merged = {
    sex: oneOf(body.sex ?? current.sex, ["male", "female"] as const, "sex")!,
    birth_year: num(body.birth_year ?? current.birth_year, year - 90, year - 12, "birth_year")!,
    height_cm: num(body.height_cm ?? current.height_cm, 100, 250, "height_cm")!,
    weight_kg: num(body.weight_kg ?? current.weight_kg, 30, 300, "weight_kg")!,
    target_weight_kg: num(body.target_weight_kg ?? current.target_weight_kg, 30, 300, "target_weight_kg", true) ?? null,
    goal: oneOf(body.goal ?? current.goal, GOALS, "goal")!,
    level: oneOf(body.level ?? current.level, LEVELS, "level")!,
    place: oneOf(body.place ?? current.place, PLACES, "place")!,
    days_per_week: num(body.days_per_week ?? current.days_per_week, 1, 7, "days_per_week")!,
    workout_days: (body.workout_days ?? current.workout_days ?? []) as number[],
    remind_time: (body.remind_time ?? current.remind_time ?? "19:00") as string,
    equipment: body.equipment !== undefined ? strArr(body.equipment, EQUIPMENT, "equipment") : (current.equipment ?? ["none"]),
    health_flags: body.health_flags !== undefined ? strArr(body.health_flags, HEALTH, "health_flags") : (current.health_flags ?? []),
    ramadan_mode: body.ramadan_mode !== undefined ? !!body.ramadan_mode : (current.ramadan_mode ?? false),
  };
  if (!Array.isArray(merged.workout_days) || merged.workout_days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    throw new HttpError(422, "invalid_workout_days");
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(merged.remind_time)) throw new HttpError(422, "invalid_remind_time");
  // Reminders need concrete weekdays: derive them from days/week unless the user picked them.
  if (body.workout_days === undefined && merged.workout_days.length !== merged.days_per_week) {
    merged.workout_days = defaultWorkoutDays(merged.days_per_week);
  }

  const t = calcTargets({
    sex: merged.sex as Sex,
    age: year - merged.birth_year,
    height_cm: merged.height_cm,
    weight_kg: merged.weight_kg,
    days_per_week: merged.days_per_week,
    goal: merged.goal as Goal,
    health_flags: merged.health_flags,
  });

  const row = {
    user_id: user.id,
    ...merged,
    bmi: t.bmi,
    bmr: t.bmr,
    tdee: t.tdee,
    // A trainer's diet (VIP) keeps its targets until the trainer changes them
    ...((current as Record<string, unknown>)?.coach_diet
      ? {}
      : { kcal_target: t.kcal_target, protein_g: t.protein_g, fat_g: t.fat_g, carbs_g: t.carbs_g }),
    water_ml: t.water_ml,
    ...(finishOnboarding && !current.onboarding_done_at ? { onboarding_done_at: new Date().toISOString() } : {}),
  };
  const profile = must(await sb.from("profiles").upsert(row).select("*").single(), "profile.upsert");

  // First weight point for the progress chart
  await sb.from("body_metrics").upsert(
    { user_id: user.id, measured_on: todayTashkent(), weight_kg: merged.weight_kg },
    { onConflict: "user_id,measured_on" },
  );
  return { profile, targets: t };
}

route("POST", "/onboarding", async ({ user, body }) => {
  if (body.lang === "uz" || body.lang === "ru") await db().from("users").update({ lang: body.lang }).eq("id", user.id);
  const first = !(await db().from("profiles").select("onboarding_done_at").eq("user_id", user.id).maybeSingle()).data?.onboarding_done_at;
  const res = await saveProfile(user, body, true);
  if (first) await track(user, "onboarding_done", { goal: res.profile.goal, place: res.profile.place, level: res.profile.level });
  const recommended = await recommendPrograms(res.profile);
  return { ...res, recommended };
});

route("PATCH", "/profile", ({ user, body }) => saveProfile(user, body, false));

route("POST", "/settings/notify", async ({ user, body }) => {
  must(await db().from("users").update({ notify: !!body.notify }).eq("id", user.id), "notify");
  return { ok: true };
});

// ---------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------
route("GET", "/catalog", async () => {
  const sb = db();
  const [muscles, equipment, counts] = await Promise.all([
    sb.from("muscle_groups").select("*").order("sort"),
    sb.from("equipment").select("*").order("sort"),
    sb.from("exercises").select("primary_muscle").eq("is_published", true),
  ]);
  const byMuscle: Record<string, number> = {};
  for (const r of counts.data ?? []) byMuscle[r.primary_muscle] = (byMuscle[r.primary_muscle] ?? 0) + 1;
  return { muscles: (muscles.data ?? []).map((m) => ({ ...m, exercises_count: byMuscle[m.id] ?? 0 })), equipment: equipment.data };
});

// deno-lint-ignore no-explicit-any
function lockExercise(e: any, premium: boolean) {
  if (!e.is_premium || premium) return { ...e, locked: false };
  return { ...e, locked: true, media_url: null, video_url: null, steps_uz: [], steps_ru: [], mistakes_uz: [], mistakes_ru: [] };
}

async function userFlags(userId: string): Promise<{ flags: string[]; equipment: string[] }> {
  const p = await db().from("profiles").select("health_flags, equipment").eq("user_id", userId).maybeSingle();
  return { flags: p.data?.health_flags ?? [], equipment: p.data?.equipment ?? ["none"] };
}

route("GET", "/exercises", async ({ user, premium, query }) => {
  const sb = db();
  let q = sb.from("exercises").select(
    "id, slug, name_uz, name_ru, primary_muscle, secondary_muscles, equipment, place, level, unit, thumb_url, is_premium, contraindications",
  )
    .eq("is_published", true).order("sort");
  const muscle = query.get("muscle");
  if (muscle) q = q.or(`primary_muscle.eq.${muscle.replace(/[^a-z_]/g, "")},secondary_muscles.cs.{${muscle.replace(/[^a-z_]/g, "")}}`);
  const place = query.get("place");
  if (place && (PLACES as readonly string[]).includes(place) && place !== "any") q = q.in("place", [place, "any"]);
  const list = must(await q, "exercises") as Array<{ contraindications: string[]; is_premium: boolean; equipment: string[] }>;
  const { flags, equipment } = await userFlags(user.id);
  const onlyMine = query.get("my_equipment") === "1";
  return list
    .map((e) => ({
      ...lockExercise(e, premium),
      caution: e.contraindications.some((c) => flags.includes(c)),
      available: e.equipment.every((x) => x === "none" || x === "mat" || equipment.includes(x)),
    }))
    .filter((e) => !onlyMine || e.available);
});

route("GET", "/exercises/:slug", async ({ user, premium, params }) => {
  const sb = db();
  const ex = must(await sb.from("exercises").select("*").eq("slug", params.slug).eq("is_published", true).maybeSingle(), "exercise");
  if (!ex) throw new HttpError(404, "exercise_not_found");
  const [alts, pr, last] = await Promise.all([
    sb.from("exercises").select("slug, name_uz, name_ru, thumb_url, equipment, is_premium")
      .eq("primary_muscle", ex.primary_muscle).eq("is_published", true).neq("id", ex.id).limit(6),
    sb.from("personal_records").select("*").eq("user_id", user.id).eq("exercise_id", ex.id).maybeSingle(),
    sb.from("workout_sets").select("weight_kg, reps, duration_sec, created_at, workouts!inner(user_id)")
      .eq("exercise_id", ex.id).eq("workouts.user_id", user.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const { flags } = await userFlags(user.id);
  return {
    exercise: lockExercise(ex, premium),
    caution: (ex.contraindications as string[]).some((c) => flags.includes(c)),
    alternatives: alts.data ?? [],
    personal_record: pr.data,
    recent_sets: last.data ?? [],
    favorite: Boolean((await sb.from("favorites").select("exercise_id").eq("user_id", user.id).eq("exercise_id", ex.id).maybeSingle()).data),
  };
});

// ---------------------------------------------------------------------
// Favorites ("Мой комплекс") and last used weights
// ---------------------------------------------------------------------
const FAV_COLS = "id, slug, name_uz, name_ru, primary_muscle, unit, place, equipment, thumb_url, is_premium";
route("GET", "/favorites", async ({ user, premium, tier }) => {
  const rows = must(await db().from("favorites").select(`position, created_at, exercises(${FAV_COLS})`).eq("user_id", user.id)
    .order("position").order("created_at"), "favorites") as Array<{ exercises: Record<string, unknown> | null }>;
  return { items: rows.map((r) => r.exercises).filter(Boolean).map((e) => lockExercise(e as never, premium)), limit: FAV_LIMIT[tier] };
});

const FAV_LIMIT = [5, 15, 30, 30];
route("POST", "/favorites/toggle", async ({ user, body, tier }) => {
  const sb = db();
  const exId = String(body.exercise_id ?? "");
  const has = (await sb.from("favorites").select("exercise_id").eq("user_id", user.id).eq("exercise_id", exId).maybeSingle()).data;
  if (has) {
    must(await sb.from("favorites").delete().eq("user_id", user.id).eq("exercise_id", exId), "fav.del");
    return { favorite: false };
  }
  const count = (await sb.from("favorites").select("exercise_id", { count: "exact", head: true }).eq("user_id", user.id)).count ?? 0;
  if (count >= FAV_LIMIT[tier]) {
    await track(user, "free_limit_hit", { feature: "favorites", tier });
    throw new HttpError(402, "favorites_limit");
  }
  const ins = await sb.from("favorites").insert({ user_id: user.id, exercise_id: exId, position: count });
  if (ins.error?.code === "23503") throw new HttpError(404, "exercise_not_found");
  must(ins, "fav.add");
  await track(user, "favorite_add", { exercise_id: exId });
  return { favorite: true };
});

/** Last weight / reps per exercise, so the player starts from what the user lifted last time on any device. */
route("GET", "/last-sets", async ({ user, query }) => {
  const ids = (query.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 40);
  if (!ids.length) return { last: {} };
  const rows = (await db().from("workout_sets").select("exercise_id, weight_kg, reps, created_at, workouts!inner(user_id)")
    .eq("workouts.user_id", user.id).in("exercise_id", ids).order("created_at", { ascending: false }).limit(400)).data ?? [];
  const last: Record<string, { weight_kg: number | null; reps: number | null }> = {};
  for (const r of rows) if (!last[r.exercise_id]) last[r.exercise_id] = { weight_kg: r.weight_kg, reps: r.reps };
  return { last };
});

// ---------------------------------------------------------------------
// Programs
// ---------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
async function recommendPrograms(profile: any) {
  const sb = db();
  const list = must(await sb.from("programs").select("*").eq("is_published", true).order("sort"), "programs") as Array<
    Record<string, unknown> & { id: string }
  >;
  const score = (p: Record<string, unknown>) =>
    (p.goal === profile.goal ? 3 : 0) +
    (p.level === profile.level ? 2 : 0) +
    (p.place === profile.place || p.place === "any" ? 2 : 0) +
    (Math.abs(Number(p.days_per_week) - Number(profile.days_per_week)) <= 1 ? 1 : 0) +
    (p.gender_focus === "any" || (p.gender_focus === "female" && profile.sex === "female") ||
        (p.gender_focus === "male" && profile.sex === "male")
      ? 1
      : -2);
  return list.map((p) => ({ ...p, score: score(p) })).sort((a, b) => b.score - a.score).slice(0, 3);
}

route("GET", "/programs", async ({ user, premium }) => {
  const sb = db();
  const profile = (await sb.from("profiles").select("*").eq("user_id", user.id).maybeSingle()).data;
  const all = must(await sb.from("programs").select("*").eq("is_published", true).order("sort"), "programs") as Array<
    Record<string, unknown>
  >;
  const rec = profile ? (await recommendPrograms(profile)).map((p) => p.id as string) : [];
  return all.map((p) => ({ ...p, locked: !!p.is_premium && !premium, recommended: rec.includes(String(p.id)) }));
});

route("GET", "/programs/:slug", async ({ premium, params }) => {
  const sb = db();
  const program = must(await sb.from("programs").select("*").eq("slug", params.slug).eq("is_published", true).maybeSingle(), "program");
  if (!program) throw new HttpError(404, "program_not_found");
  const days = must(
    await sb.from("program_days")
      .select(
        "id, week, day, title_uz, title_ru, focus, is_rest, program_day_exercises(position, sets, reps_min, reps_max, duration_sec, rest_sec, note_uz, note_ru, exercises(id, slug, name_uz, name_ru, thumb_url, primary_muscle, is_premium, unit, equipment))",
      )
      .eq("program_id", program.id).order("week").order("day"),
    "program_days",
  );
  const locked = program.is_premium && !premium;
  // Locked programs show week 1 as a preview only
  return { program: { ...program, locked }, days: locked ? (days as Array<{ week: number }>).filter((d) => d.week === 1) : days };
});

route("POST", "/programs/:slug/start", async ({ user, premium, params }) => {
  const sb = db();
  const program = must(
    await sb.from("programs").select("id, is_premium").eq("slug", params.slug).eq("is_published", true).maybeSingle(),
    "program",
  );
  if (!program) throw new HttpError(404, "program_not_found");
  if (program.is_premium && !premium) throw new HttpError(402, "premium_required");
  await sb.from("user_programs").update({ status: "abandoned", finished_at: new Date().toISOString() }).eq("user_id", user.id).eq(
    "status",
    "active",
  );
  await track(user, "program_start", { program: params.slug });
  return must(await sb.from("user_programs").insert({ user_id: user.id, program_id: program.id }).select("*").single(), "program.start");
});

// ---------------------------------------------------------------------
// Today: next workout + recovery map + nutrition summary
// ---------------------------------------------------------------------
route("GET", "/today", async ({ user }) => {
  const sb = db();
  const day = todayTashkent();
  const up = (await sb.from("user_programs").select("*").eq("user_id", user.id).eq("status", "active").maybeSingle()).data;
  let next = null;
  if (up) {
    next = (await sb.from("program_days")
      .select(
        "id, week, day, title_uz, title_ru, focus, is_rest, program_day_exercises(position, sets, reps_min, reps_max, duration_sec, rest_sec, exercises(id, slug, name_uz, name_ru, thumb_url, primary_muscle, is_premium, unit, equipment))",
      )
      .eq("program_id", up.program_id).eq("week", up.current_week).eq("day", up.current_day).maybeSingle()).data;
  }
  const [recovery, stats, food, water, profile, trainedToday] = await Promise.all([
    sb.rpc("muscle_recovery", { p_user: user.id }),
    sb.from("user_stats").select("*").eq("user_id", user.id).maybeSingle(),
    sb.from("food_logs").select("kcal, protein_g, fat_g, carbs_g").eq("user_id", user.id).eq("logged_on", day),
    sb.from("water_logs").select("ml").eq("user_id", user.id).eq("logged_on", day),
    sb.from("profiles").select("kcal_target, protein_g, fat_g, carbs_g, water_ml").eq("user_id", user.id).maybeSingle(),
    sb.from("workouts").select("id", { count: "exact", head: true }).eq("user_id", user.id).not("finished_at", "is", null)
      .gte("started_at", `${day}T00:00:00+05:00`),
  ]);
  const eaten = (food.data ?? []).reduce((a, r) => ({
    kcal: a.kcal + r.kcal,
    protein_g: a.protein_g + Number(r.protein_g),
    fat_g: a.fat_g + Number(r.fat_g),
    carbs_g: a.carbs_g + Number(r.carbs_g),
  }), { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 });
  return {
    date: day,
    program: up,
    next_day: next,
    trained_today: (trainedToday.count ?? 0) > 0,
    recovery: recoveryMap(recovery.data ?? []),
    stats: stats.data,
    nutrition: { targets: profile.data, eaten, water_ml: (water.data ?? []).reduce((a, r) => a + r.ml, 0) },
  };
});

/** Converts hours-since-training into a 0..100 readiness score per muscle. */
function recoveryMap(rows: Array<{ muscle: string; hours_since: number | null; sets_7d: number }>) {
  const fullRecoveryHours = (m: string) => (["quads", "hamstrings", "glutes", "back", "chest"].includes(m) ? 72 : 48);
  return rows.map((r) => {
    const readiness = r.hours_since === null ? 100 : Math.min(100, Math.round((Number(r.hours_since) / fullRecoveryHours(r.muscle)) * 100));
    return { muscle: r.muscle, readiness, sets_7d: r.sets_7d, hours_since: r.hours_since };
  });
}

route("GET", "/recovery", async ({ user }) => recoveryMap((await db().rpc("muscle_recovery", { p_user: user.id })).data ?? []));

// ---------------------------------------------------------------------
// Workouts
// ---------------------------------------------------------------------
route("POST", "/workouts", async ({ user, body }) => {
  const sb = db();
  // Only one unfinished workout at a time: reuse it (user reopened the app)
  const open = (await sb.from("workouts").select("*").eq("user_id", user.id).is("finished_at", null)
    .gte("started_at", new Date(Date.now() - 6 * 3600_000).toISOString()).maybeSingle()).data;
  if (open) return open;
  await track(user, "workout_start", { program_day_id: body.program_day_id ?? null });
  return must(
    await sb.from("workouts").insert({
      user_id: user.id,
      program_day_id: typeof body.program_day_id === "string" ? body.program_day_id : null,
      title: typeof body.title === "string" ? body.title.slice(0, 80) : null,
    }).select("*").single(),
    "workout.start",
  );
});

async function ownWorkout(userId: string, id: string) {
  const w = (await db().from("workouts").select("*").eq("id", id).eq("user_id", userId).maybeSingle()).data;
  if (!w) throw new HttpError(404, "workout_not_found");
  return w;
}

route("POST", "/workouts/:id/sets", async ({ user, params, body }) => {
  const w = await ownWorkout(user.id, params.id);
  if (w.finished_at) throw new HttpError(409, "workout_finished");
  const row = {
    workout_id: w.id,
    exercise_id: String(body.exercise_id ?? ""),
    set_no: num(body.set_no, 1, 30, "set_no")!,
    weight_kg: num(body.weight_kg, 0, 500, "weight_kg", true) ?? null,
    reps: num(body.reps, 0, 200, "reps", true) ?? null,
    duration_sec: num(body.duration_sec, 0, 3600, "duration_sec", true) ?? null,
    rir: num(body.rir, 0, 5, "rir", true) ?? null,
    done: body.done !== false,
  };
  if (!/^[0-9a-f-]{36}$/.test(row.exercise_id)) throw new HttpError(422, "invalid_exercise_id");
  return must(
    await db().from("workout_sets").upsert(row, { onConflict: "workout_id,exercise_id,set_no" }).select("*").single(),
    "set.upsert",
  );
});

route("DELETE", "/workouts/:id/sets/:setId", async ({ user, params }) => {
  await ownWorkout(user.id, params.id);
  must(await db().from("workout_sets").delete().eq("id", params.setId).eq("workout_id", params.id), "set.delete");
  return { ok: true };
});

route("POST", "/workouts/:id/finish", async ({ user, params, body }) => {
  const sb = db();
  const w = await ownWorkout(user.id, params.id);
  if (w.finished_at) throw new HttpError(409, "workout_finished");

  const sets = must(
    await sb.from("workout_sets").select("*, exercises(id, primary_muscle, secondary_muscles, met)").eq("workout_id", w.id).eq(
      "done",
      true,
    ),
    "sets",
  ) as Array<{
    exercise_id: string;
    weight_kg: number | null;
    reps: number | null;
    exercises: { primary_muscle: string; secondary_muscles: string[]; met: number };
  }>;
  if (sets.length === 0) throw new HttpError(422, "no_sets");

  const finished = new Date();
  const duration = Math.max(60, Math.min(4 * 3600, Math.round((finished.getTime() - new Date(w.started_at).getTime()) / 1000)));
  const volume = sets.reduce((a, s) => a + Number(s.weight_kg ?? 0) * Number(s.reps ?? 0), 0);
  const muscles = [...new Set(sets.map((s) => s.exercises.primary_muscle))];
  const avgMet = sets.reduce((a, s) => a + Number(s.exercises.met), 0) / sets.length;
  const profile = (await sb.from("profiles").select("weight_kg").eq("user_id", user.id).maybeSingle()).data;
  const kcal = workoutKcal(avgMet, Number(profile?.weight_kg ?? 70), duration);

  // Personal records (by estimated 1RM)
  const best: Record<string, { w: number; r: number; e: number }> = {};
  for (const s of sets) {
    const e = e1rm(Number(s.weight_kg ?? 0), Number(s.reps ?? 0));
    if (e > (best[s.exercise_id]?.e ?? 0)) best[s.exercise_id] = { w: Number(s.weight_kg), r: Number(s.reps), e };
  }
  const prs: string[] = [];
  if (Object.keys(best).length) {
    const old = must(
      await sb.from("personal_records").select("*").eq("user_id", user.id).in("exercise_id", Object.keys(best)),
      "prs",
    ) as Array<{ exercise_id: string; best_e1rm: number }>;
    const oldMap = Object.fromEntries(old.map((o) => [o.exercise_id, Number(o.best_e1rm)]));
    for (const [exId, b] of Object.entries(best)) {
      if (b.e > (oldMap[exId] ?? 0)) {
        prs.push(exId);
        await sb.from("personal_records").upsert({
          user_id: user.id,
          exercise_id: exId,
          best_weight: b.w,
          best_reps: b.r,
          best_e1rm: b.e,
          achieved_at: finished.toISOString(),
        });
      }
    }
  }

  must(
    await sb.from("workouts").update({
      finished_at: finished.toISOString(),
      duration_sec: duration,
      total_volume_kg: Math.round(volume * 10) / 10,
      kcal,
      muscles_worked: muscles,
      rating: num(body.rating, 1, 5, "rating", true) ?? null,
      note: typeof body.note === "string" ? body.note.slice(0, 500) : null,
    }).eq("id", w.id),
    "workout.finish",
  );

  // Streak: kept while rest between workouts is at most 2 days
  const today = todayTashkent();
  const st = (await sb.from("user_stats").select("*").eq("user_id", user.id).single()).data!;
  let streak = st.current_streak as number;
  if (st.last_active_on !== today) {
    const gapOk = st.last_active_on && st.last_active_on >= todayTashkent(-3);
    streak = gapOk ? streak + 1 : 1;
  }
  await sb.from("user_stats").update({
    current_streak: streak,
    best_streak: Math.max(streak, st.best_streak as number),
    last_active_on: today,
    workouts_total: (st.workouts_total as number) + 1,
    volume_total_kg: Number(st.volume_total_kg) + volume,
  }).eq("user_id", user.id);

  // XP
  const xp = 100 + Math.min(60, Math.round(duration / 60)) + prs.length * 50;
  const totalXp = (await sb.rpc("award_xp", { p_user: user.id, p_kind: "workout", p_amount: xp, p_ref: w.id })).data;

  // Achievements
  const earned: string[] = [];
  const give = async (id: string, cond: boolean) => {
    if (!cond) return;
    const r = await sb.from("user_achievements").insert({ user_id: user.id, achievement_id: id });
    if (!r.error) earned.push(id);
  };
  await give("first_workout", (st.workouts_total as number) === 0);
  await give("first_pr", prs.length > 0);
  await give("streak_7", streak >= 7);
  await give("streak_30", streak >= 30);
  for (const id of ((await sb.rpc("check_rewards", { p_user: user.id })).data ?? []) as string[]) if (!earned.includes(id)) earned.push(id);

  // Advance the program
  if (w.program_day_id) await advanceProgram(user.id, w.program_day_id);
  await track(user, "workout_done", { duration_sec: duration, volume_kg: Math.round(volume), sets: sets.length });

  return {
    workout_id: w.id,
    duration_sec: duration,
    volume_kg: Math.round(volume),
    kcal,
    muscles,
    prs,
    xp,
    total_xp: totalXp,
    streak,
    achievements: earned,
  };
});

async function advanceProgram(userId: string, programDayId: string) {
  const sb = db();
  const up =
    (await sb.from("user_programs").select("*, programs(weeks, days_per_week)").eq("user_id", userId).eq("status", "active").maybeSingle())
      .data;
  if (!up) return;
  const pd = (await sb.from("program_days").select("program_id, week, day").eq("id", programDayId).maybeSingle()).data;
  if (!pd || pd.program_id !== up.program_id || pd.week !== up.current_week || pd.day !== up.current_day) return;
  let { current_week: week, current_day: day } = up;
  day += 1;
  if (day > up.programs.days_per_week) {
    day = 1;
    week += 1;
  }
  if (week > up.programs.weeks) {
    await sb.from("user_programs").update({ status: "completed", finished_at: new Date().toISOString() }).eq("id", up.id);
    await sb.rpc("award_xp", { p_user: userId, p_kind: "program_complete", p_amount: 500, p_ref: up.id });
  } else {
    await sb.from("user_programs").update({ current_week: week, current_day: day }).eq("id", up.id);
  }
}

route("GET", "/workouts", async ({ user, query }) => {
  const limit = Math.min(50, Number(query.get("limit") ?? 20));
  return must(
    await db().from("workouts").select("id, title, started_at, duration_sec, total_volume_kg, kcal, muscles_worked")
      .eq("user_id", user.id).not("finished_at", "is", null).order("started_at", { ascending: false }).limit(limit),
    "workouts",
  );
});

// ---------------------------------------------------------------------
// Nutrition
// ---------------------------------------------------------------------
route("GET", "/foods/search", async ({ query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 40);
  if (q.length < 2) return [];
  const sb = db();
  const cols = "id, slug, name_uz, name_ru, category, kcal_100g, protein_100g, fat_100g, carbs_100g, portions, photo_url, is_local";
  const fts = await sb.from("foods").select(cols).eq("is_published", true)
    .textSearch("search", q.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}ʻʼ'-]/gu, "") + ":*").filter((w) => w.length > 2).join(" & "), {
      config: "simple",
    })
    .limit(20);
  if ((fts.data ?? []).length > 0) return fts.data;
  // Uzbek Cyrillic ("ош", "лағмон") is matched against Latin names too
  const like = q.replace(/[%_,()]/g, "");
  const lat = translit(like).replace(/[%_,()]/g, "");
  return must(
    await sb.from("foods").select(cols).eq("is_published", true)
      .or(`name_uz.ilike.%${like}%,name_ru.ilike.%${like}%,name_uz.ilike.%${lat}%,slug.ilike.%${lat}%`).limit(20),
    "foods.like",
  );
});

const FREE_FOOD_LOGS_PER_DAY = 3;
/** Foods the user logged recently — one tap to log again. */
route("GET", "/food-logs/recent", async ({ user }) => {
  const rows = (await db().from("food_logs").select("food_id, grams, meal, created_at, foods(id, name_uz, name_ru, kcal_100g, portions)")
    .eq("user_id", user.id).not("food_id", "is", null).order("created_at", { ascending: false }).limit(60)).data ?? [];
  const seen = new Set<string>();
  const items = [];
  for (const r of rows) {
    if (!r.food_id || seen.has(r.food_id)) continue;
    seen.add(r.food_id);
    items.push({ food: r.foods, grams: r.grams, meal: r.meal });
    if (items.length >= 10) break;
  }
  return { items };
});

/** Copy yesterday's diary (or one meal of it) to today. */
route("POST", "/food-logs/copy-yesterday", async ({ user, premium, tier, body }) => {
  const sb = db();
  if (tier < 2) {
    await track(user, "free_limit_hit", { feature: "food_copy", tier });
    throw new HttpError(402, "tier_required");
  }
  const today = todayTashkent();
  const y = new Date(new Date(today + "T12:00:00Z").getTime() - 86400_000).toISOString().slice(0, 10);
  let q = sb.from("food_logs").select("food_id, custom_name, meal, grams, kcal, protein_g, fat_g, carbs_g").eq("user_id", user.id).eq("logged_on", y);
  if (body.meal) q = q.eq("meal", oneOf(body.meal, MEALS, "meal")!);
  let rows = (await q.order("created_at")).data ?? [];
  if (!rows.length) throw new HttpError(404, "nothing_yesterday");
  if (!premium) {
    const { count } = await sb.from("food_logs").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("logged_on", today);
    const left = FREE_FOOD_LOGS_PER_DAY - (count ?? 0);
    if (left <= 0) {
      await track(user, "free_limit_hit", { feature: "food_copy" });
      throw new HttpError(402, "free_limit");
    }
    rows = rows.slice(0, left);
  }
  must(await sb.from("food_logs").insert(rows.map((r) => ({ ...r, user_id: user.id, logged_on: today }))), "food.copy");
  await track(user, "food_copy_yesterday", { n: rows.length });
  return { copied: rows.length };
});

route("POST", "/food-logs", async ({ user, premium, body }) => {
  const sb = db();
  if (!premium) {
    // Free tier: a taste of the diary — 3 entries a day, then the paywall
    const { count } = await sb.from("food_logs").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("logged_on", todayTashkent());
    if ((count ?? 0) >= FREE_FOOD_LOGS_PER_DAY) {
      await track(user, "free_limit_hit", { feature: "food_log" });
      throw new HttpError(402, "free_limit");
    }
  }
  const meal = oneOf(body.meal, MEALS, "meal")!;
  const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : todayTashkent();
  const food = must(await sb.from("foods").select("*").eq("id", String(body.food_id ?? "")).maybeSingle(), "food");
  if (!food) throw new HttpError(404, "food_not_found");
  let grams = num(body.grams, 1, 5000, "grams", true);
  if (grams === undefined) {
    const portion = (food.portions as Array<{ key: string; g: number }>).find((p) => p.key === body.portion_key);
    if (!portion) throw new HttpError(422, "invalid_portion");
    grams = portion.g * num(body.qty ?? 1, 0.25, 20, "qty")!;
  }
  const m = portionMacros(food, grams);
  await track(user, "food_log", { meal, grams });
  return must(
    await sb.from("food_logs").insert({ user_id: user.id, food_id: food.id, meal, grams, logged_on: date, ...m }).select("*").single(),
    "food_log",
  );
});

route("DELETE", "/food-logs/:id", async ({ user, params }) => {
  must(await db().from("food_logs").delete().eq("id", params.id).eq("user_id", user.id), "food_log.delete");
  return { ok: true };
});

route("GET", "/nutrition/day", async ({ user, query }) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.get("date") ?? "") ? query.get("date")! : todayTashkent();
  const sb = db();
  const [logs, water, profile] = await Promise.all([
    sb.from("food_logs").select("*, foods(name_uz, name_ru, photo_url)").eq("user_id", user.id).eq("logged_on", date).order("created_at"),
    sb.from("water_logs").select("ml").eq("user_id", user.id).eq("logged_on", date),
    sb.from("profiles").select("kcal_target, protein_g, fat_g, carbs_g, water_ml").eq("user_id", user.id).maybeSingle(),
  ]);
  return { date, logs: logs.data ?? [], water_ml: (water.data ?? []).reduce((a, r) => a + r.ml, 0), targets: profile.data };
});

route("POST", "/water", async ({ user, body }) => {
  const ml = num(body.ml, 50, 2000, "ml")!;
  must(await db().from("water_logs").insert({ user_id: user.id, ml, logged_on: todayTashkent() }), "water");
  return { ok: true };
});

// ---------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------
route("POST", "/metrics", async ({ user, body }) => {
  const sb = db();
  const today = todayTashkent();
  // Merge with today's row so adding one measurement does not erase the others
  const prev = (await sb.from("body_metrics").select("*").eq("user_id", user.id).eq("measured_on", today).maybeSingle()).data ?? {};
  const pick = (k: string, lo: number, hi: number) => num(body[k], lo, hi, k, true) ?? (prev as Record<string, number | null>)[k] ?? null;
  const row = {
    user_id: user.id,
    measured_on: today,
    weight_kg: pick("weight_kg", 30, 300),
    waist_cm: pick("waist_cm", 40, 250),
    chest_cm: pick("chest_cm", 50, 250),
    hips_cm: pick("hips_cm", 50, 250),
    arm_cm: pick("arm_cm", 15, 80),
    thigh_cm: pick("thigh_cm", 25, 120),
    calf_cm: pick("calf_cm", 15, 70),
  };
  const res = must(await sb.from("body_metrics").upsert(row, { onConflict: "user_id,measured_on" }).select("*").single(), "metrics");
  if (body.weight_kg) await saveProfile(user, { weight_kg: row.weight_kg }, false); // recompute targets
  await track(user, "measure", { fields: Object.keys(body).length });
  return res;
});

route("GET", "/progress", async ({ user }) => {
  const sb = db();
  const since = new Date(Date.now() - 180 * 86400_000).toISOString();
  const [metrics, workouts, prs, achievements] = await Promise.all([
    sb.from("body_metrics").select("measured_on, weight_kg, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, calf_cm").eq("user_id", user.id).order(
      "measured_on",
    ),
    sb.from("workouts").select("started_at, duration_sec, total_volume_kg").eq("user_id", user.id).not("finished_at", "is", null).gte(
      "started_at",
      since,
    ),
    sb.from("personal_records").select("best_weight, best_reps, best_e1rm, achieved_at, exercises(slug, name_uz, name_ru)").eq(
      "user_id",
      user.id,
    ).order("achieved_at", { ascending: false }).limit(20),
    sb.from("user_achievements").select("earned_at, achievements(*)").eq("user_id", user.id),
  ]);
  return { metrics: metrics.data ?? [], workouts: workouts.data ?? [], records: prs.data ?? [], achievements: achievements.data ?? [] };
});

// ---------------------------------------------------------------------
// Trainers & VIP: client side
// ---------------------------------------------------------------------
const COACH_PUBLIC = (p: Record<string, any>) => ({ id: p.id, name: p.name, bio: p.bio, specialization: p.specialization ?? [], photo_url: p.photo_url, city: p.city, instagram: p.instagram });
const EX_COLS = "id, slug, name_uz, name_ru, unit, equipment, thumb_url, primary_muscle";

async function myAssignment(userId: string) {
  const a = await activeAssignment(userId);
  if (!a) throw new HttpError(404, "no_coach");
  return a;
}

route("GET", "/coach", async ({ user, tier }) => {
  if (tier < 3) return { vip: false };
  const sb = db();
  const a = await activeAssignment(user.id);
  if (!a) return { vip: true, coach: null, coaches: (((await sb.rpc("available_coaches")).data ?? []) as Record<string, any>[]).map(COACH_PUBLIC) };
  const [unread, plans] = await Promise.all([
    sb.from("coach_messages").select("id", { count: "exact", head: true }).eq("assignment_id", a.id).eq("sender", "coach").is("read_at", null),
    sb.from("coach_plans").select("id, kind, title, body, due_on, done_at, created_at").eq("assignment_id", a.id).order("created_at", { ascending: false }).limit(60),
  ]);
  return { vip: true, assignment_id: a.id, since: a.created_at, coach: COACH_PUBLIC(a.partners), unread: unread.count ?? 0, plans: plans.data ?? [] };
});

route("POST", "/coach/choose", async ({ user, tier, body }) => {
  if (tier < 3) throw new HttpError(402, "tier_required");
  const id = String(body.coach_id ?? "");
  const free = ((await db().rpc("available_coaches")).data ?? []) as { id: string }[];
  if (!free.some((c) => c.id === id)) throw new HttpError(409, "coach_unavailable");
  await assignCoach(user.id, id, "chosen");
  return { ok: true };
});

async function chat(assignmentId: string, readerSide: "client" | "coach") {
  const sb = db();
  const other = readerSide === "client" ? "coach" : "client";
  await sb.from("coach_messages").update({ read_at: new Date().toISOString() }).eq("assignment_id", assignmentId).eq("sender", other).is("read_at", null);
  const rows = (await sb.from("coach_messages").select("id, sender, text, created_at, read_at").eq("assignment_id", assignmentId).order("id", { ascending: false }).limit(150)).data ?? [];
  return rows.reverse();
}

async function postMessage(assignmentId: string, sender: "client" | "coach", text: unknown) {
  const t = String(text ?? "").trim().slice(0, 4000);
  if (!t) throw new HttpError(400, "empty");
  const row = must(await db().from("coach_messages").insert({ assignment_id: assignmentId, sender, text: t }).select("id, sender, text, created_at, read_at").single(), "coach.msg");
  await notifyMessage(assignmentId, sender === "client" ? "coach" : "client", t);
  return row;
}

route("GET", "/coach/messages", async ({ user }) => ({ items: await chat((await myAssignment(user.id)).id, "client") }));
route("POST", "/coach/messages", async ({ user, body }) => postMessage((await myAssignment(user.id)).id, "client", body.text));

route("POST", "/coach/plans/:id/done", async ({ user, params }) => {
  const a = await myAssignment(user.id);
  const sb = db();
  const plan = (await sb.from("coach_plans").select("id, done_at").eq("id", params.id).eq("assignment_id", a.id).maybeSingle()).data;
  if (!plan) throw new HttpError(404, "not_found");
  const done_at = plan.done_at ? null : new Date().toISOString();
  await sb.from("coach_plans").update({ done_at }).eq("id", plan.id);
  return { done_at };
});

/** A trainer's program with exercise details, ready for the workout player. */
route("GET", "/coach/program/:id", async ({ user, params }) => {
  const a = await myAssignment(user.id);
  const sb = db();
  const plan = (await sb.from("coach_plans").select("id, title, body").eq("id", params.id).eq("assignment_id", a.id).eq("kind", "program").maybeSingle()).data as Record<string, any> | null;
  if (!plan) throw new HttpError(404, "not_found");
  const ids = [...new Set(((plan.body?.days ?? []) as any[]).flatMap((d) => (d.items ?? []).map((i: any) => i.exercise_id)))];
  const ex = ids.length ? (await sb.from("exercises").select(EX_COLS).in("id", ids)).data ?? [] : [];
  return { ...plan, exercises: ex };
});

// ---------------------------------------------------------------------
// Trainers & VIP: trainer side (partner of kind "trainer")
// ---------------------------------------------------------------------
async function myCoachPartner(userId: string) {
  const p = (await db().from("partners").select("id, name, kind, bio, specialization, photo_url, accepts_vip, vip_capacity").eq("user_id", userId).eq("is_active", true).maybeSingle()).data;
  if (!p) throw new HttpError(403, "not_partner");
  return p as Record<string, any>;
}
async function coachAssignment(userId: string, clientId: string) {
  const p = await myCoachPartner(userId);
  const a = (await db().from("coach_assignments").select("id, client_id, created_at, source").eq("coach_id", p.id).eq("client_id", clientId).eq("status", "active").maybeSingle()).data;
  if (!a) throw new HttpError(404, "not_your_client");
  return a as Record<string, any>;
}

route("GET", "/partner/coach-profile", async ({ user }) => {
  const p = await myCoachPartner(user.id);
  const load = (await db().from("coach_assignments").select("id", { count: "exact", head: true }).eq("coach_id", p.id).eq("status", "active")).count ?? 0;
  return { ...p, load };
});

route("PATCH", "/partner/coach-profile", async ({ user, body }) => {
  const p = await myCoachPartner(user.id);
  const patch: Record<string, unknown> = {};
  if (body.bio !== undefined) patch.bio = String(body.bio ?? "").slice(0, 600) || null;
  if (body.specialization !== undefined) patch.specialization = strArr(body.specialization, null, "specialization", 8).map((x) => x.slice(0, 40));
  if (body.accepts_vip !== undefined) patch.accepts_vip = !!body.accepts_vip;
  if (body.vip_capacity !== undefined) patch.vip_capacity = num(body.vip_capacity, 0, 200, "vip_capacity");
  if (body.kind === "trainer" && p.kind !== "trainer") patch.kind = "trainer";
  return must(await db().from("partners").update(patch).eq("id", p.id).select("id, bio, specialization, accepts_vip, vip_capacity, kind").single(), "coach.profile");
});

route("GET", "/partner/vip", async ({ user }) => {
  const p = await myCoachPartner(user.id);
  const sb = db();
  const rows = ((await sb.from("coach_assignments").select("id, client_id, created_at, source, users!coach_assignments_client_id_fkey(first_name, last_name, last_seen_at)")
    .eq("coach_id", p.id).eq("status", "active").order("created_at", { ascending: false })).data ?? []) as Record<string, any>[];
  const ids = rows.map((r) => r.client_id);
  const aids = rows.map((r) => r.id);
  const [profiles, stats, unread] = ids.length
    ? await Promise.all([
      sb.from("profiles").select("user_id, goal, weight_kg, target_weight_kg, level").in("user_id", ids),
      sb.from("user_stats").select("user_id, current_streak, last_active_on, workouts_total").in("user_id", ids),
      sb.from("coach_messages").select("assignment_id").in("assignment_id", aids).eq("sender", "client").is("read_at", null),
    ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const by = (arr: any[] | null, k: string) => new Map((arr ?? []).map((x) => [x[k], x]));
  const P = by(profiles.data, "user_id"), S = by(stats.data, "user_id");
  const U = new Map<string, number>();
  for (const m of (unread.data ?? []) as any[]) U.set(m.assignment_id, (U.get(m.assignment_id) ?? 0) + 1);
  return {
    capacity: p.vip_capacity,
    items: rows.map((r) => ({
      client_id: r.client_id, since: r.created_at, source: r.source,
      name: [r.users?.first_name, r.users?.last_name].filter(Boolean).join(" ") || "—",
      last_seen_at: r.users?.last_seen_at, profile: P.get(r.client_id) ?? null, stats: S.get(r.client_id) ?? null, unread: U.get(r.id) ?? 0,
    })),
  };
});

route("GET", "/partner/vip/:cid", async ({ user, params }) => {
  const a = await coachAssignment(user.id, params.cid);
  const sb = db();
  const cid = a.client_id;
  const [u, profile, stats, workouts, metrics, plans, food] = await Promise.all([
    sb.from("users").select("first_name, last_name, lang").eq("id", cid).single(),
    sb.from("profiles").select("sex, birth_year, height_cm, weight_kg, target_weight_kg, goal, level, place, days_per_week, kcal_target, protein_g, fat_g, carbs_g, coach_diet, health_flags").eq("user_id", cid).maybeSingle(),
    sb.from("user_stats").select("current_streak, best_streak, workouts_total, last_active_on").eq("user_id", cid).maybeSingle(),
    sb.from("workouts").select("id, title, finished_at, duration_sec, total_volume_kg").eq("user_id", cid).not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(12),
    sb.from("body_metrics").select("measured_on, weight_kg, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, calf_cm").eq("user_id", cid).order("measured_on", { ascending: false }).limit(12),
    sb.from("coach_plans").select("id, kind, title, body, due_on, done_at, created_at").eq("assignment_id", a.id).order("created_at", { ascending: false }).limit(60),
    sb.from("food_logs").select("logged_on, kcal").eq("user_id", cid).gte("logged_on", new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10)),
  ]);
  const kcalByDay: Record<string, number> = {};
  for (const f of (food.data ?? []) as any[]) kcalByDay[f.logged_on] = (kcalByDay[f.logged_on] ?? 0) + Number(f.kcal ?? 0);
  return {
    client_id: cid, since: a.created_at,
    name: [u.data?.first_name, u.data?.last_name].filter(Boolean).join(" "),
    profile: profile.data, stats: stats.data, workouts: workouts.data ?? [], metrics: metrics.data ?? [], plans: plans.data ?? [],
    food_week: Object.entries(kcalByDay).sort().map(([day, kcal]) => ({ day, kcal: Math.round(kcal) })),
    messages: await chat(a.id, "coach"),
  };
});

route("POST", "/partner/vip/:cid/messages", async ({ user, params, body }) => postMessage((await coachAssignment(user.id, params.cid)).id, "coach", body.text));

route("POST", "/partner/vip/:cid/plans", async ({ user, params, body }) => {
  const a = await coachAssignment(user.id, params.cid);
  const kind = oneOf(body.kind, ["program", "diet", "task"] as const, "kind");
  const title = String(body.title ?? "").trim().slice(0, 120) || (kind === "diet" ? "План питания" : kind === "program" ? "Программа" : "Задание");
  const b = (body.body ?? {}) as Record<string, any>;
  const sb = db();
  let clean: Record<string, unknown> = {};
  if (kind === "program") {
    const days = (Array.isArray(b.days) ? b.days : []).slice(0, 7).map((d: any, i: number) => ({
      title: String(d.title ?? `День ${i + 1}`).slice(0, 60),
      items: (Array.isArray(d.items) ? d.items : []).slice(0, 15).map((it: any) => ({
        exercise_id: String(it.exercise_id), sets: num(it.sets ?? 3, 1, 10, "sets"), reps: num(it.reps ?? 10, 1, 100, "reps"),
        rest_sec: num(it.rest_sec ?? 60, 10, 600, "rest_sec"), note: it.note ? String(it.note).slice(0, 120) : undefined,
      })),
    })).filter((d: any) => d.items.length);
    if (!days.length) throw new HttpError(400, "empty_program");
    clean = { days };
  } else if (kind === "diet") {
    clean = {
      kcal: num(b.kcal, 800, 6000, "kcal"), protein_g: num(b.protein_g, 20, 400, "protein_g"),
      fat_g: num(b.fat_g, 10, 300, "fat_g"), carbs_g: num(b.carbs_g, 0, 800, "carbs_g"),
      notes: b.notes ? String(b.notes).slice(0, 2000) : null,
    };
    // The client's daily targets follow the trainer's diet
    await sb.from("profiles").update({ kcal_target: clean.kcal, protein_g: clean.protein_g, fat_g: clean.fat_g, carbs_g: clean.carbs_g, coach_diet: true }).eq("user_id", a.client_id);
  } else {
    const text = String(b.text ?? "").trim().slice(0, 600);
    if (!text) throw new HttpError(400, "empty_task");
    clean = { text };
  }
  const due_on = body.due_on ? String(body.due_on).slice(0, 10) : null;
  const plan = must(await sb.from("coach_plans").insert({ assignment_id: a.id, kind, title, body: clean, due_on }).select("*").single(), "coach.plan");
  await notifyMessage(a.id, "client", `📋 ${title}`);
  return plan;
});

route("DELETE", "/partner/vip/plans/:id", async ({ user, params }) => {
  const p = await myCoachPartner(user.id);
  const sb = db();
  const plan = (await sb.from("coach_plans").select("id, kind, coach_assignments!inner(coach_id, client_id)").eq("id", params.id).maybeSingle()).data as Record<string, any> | null;
  if (!plan || plan.coach_assignments.coach_id !== p.id) throw new HttpError(404, "not_found");
  await sb.from("coach_plans").delete().eq("id", plan.id);
  if (plan.kind === "diet") await sb.from("profiles").update({ coach_diet: false }).eq("user_id", plan.coach_assignments.client_id);
  return { ok: true };
});

// ---------------------------------------------------------------------
// Trainers & VIP: owner
// ---------------------------------------------------------------------
route("POST", "/partner/coach-photo", async ({ user, body }) => {
  const p = await myCoachPartner(user.id);
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data ?? ""));
  if (!m) throw new HttpError(422, "invalid_photo");
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bytes.length > 1_000_000) throw new HttpError(413, "photo_too_big");
  const sb = db();
  const path = `${p.id}/${Date.now()}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
  const up = await sb.storage.from("coach-photos").upload(path, bytes, { contentType: `image/${m[1]}`, upsert: true });
  if (up.error) throw new Error("photo upload: " + up.error.message);
  const url = sb.storage.from("coach-photos").getPublicUrl(path).data.publicUrl;
  const old = String(p.photo_url ?? "");
  must(await sb.from("partners").update({ photo_url: url }).eq("id", p.id), "coach.photo");
  const oldPath = old.split("/coach-photos/")[1];
  if (oldPath) await sb.storage.from("coach-photos").remove([oldPath]).catch(() => {});
  return { photo_url: url };
});

route("GET", "/admin/vip", async () => {
  const sb = db();
  const act = ((await sb.from("coach_assignments").select("id, client_id, coach_id, source, created_at, partners!inner(name), users!coach_assignments_client_id_fkey(first_name, last_name)").eq("status", "active").order("created_at", { ascending: false })).data ?? []) as Record<string, any>[];
  const aids = act.map((a) => a.id);
  const [msgs, plans, vipSubs] = await Promise.all([
    aids.length ? sb.from("coach_messages").select("assignment_id, sender, created_at, read_at").in("assignment_id", aids).order("id", { ascending: false }).limit(2000) : Promise.resolve({ data: [] }),
    aids.length ? sb.from("coach_plans").select("assignment_id, kind").in("assignment_id", aids) : Promise.resolve({ data: [] }),
    sb.from("subscriptions").select("user_id, plan_id, current_period_end").eq("status", "active").like("plan_id", "individual%").gt("current_period_end", new Date().toISOString()),
  ]);
  const stat = new Map<string, { unread: number; oldest: string | null; last: string | null; total: number; plans: number }>();
  for (const a of act) stat.set(a.id, { unread: 0, oldest: null, last: null, total: 0, plans: 0 });
  for (const m of (msgs.data ?? []) as any[]) {
    const x = stat.get(m.assignment_id)!;
    x.total++;
    if (!x.last) x.last = m.created_at;
    if (m.sender === "client" && !m.read_at) { x.unread++; if (!x.oldest || m.created_at < x.oldest) x.oldest = m.created_at; }
  }
  for (const p of (plans.data ?? []) as any[]) stat.get(p.assignment_id)!.plans++;
  const withCoach = new Set(act.map((a) => a.client_id));
  const noCoachIds = [...new Set(((vipSubs.data ?? []) as any[]).map((s) => s.user_id))].filter((id) => !withCoach.has(id));
  const noCoach = noCoachIds.length ? ((await sb.from("users").select("id, first_name, last_name").in("id", noCoachIds)).data ?? []) : [];
  return {
    assignments: act.map((a) => ({
      id: a.id, client_id: a.client_id, client: [a.users?.first_name, a.users?.last_name].filter(Boolean).join(" ") || "—",
      coach: a.partners.name, source: a.source, since: a.created_at, ...stat.get(a.id),
    })),
    no_coach: noCoach.map((u: any) => ({ id: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "—" })),
  };
}, true);

route("GET", "/admin/backups", async () => ({ items: await backupList() }), true);
route("POST", "/admin/backups/run", async () => dailyBackup(todayTashkent()), true);
route("GET", "/admin/backups/:name/link", async ({ params }) => ({ url: await backupLink(params.name) }), true);

route("GET", "/admin/coaches", async () => {
  const sb = db();
  const trainers = ((await sb.from("partners").select("id, name, city, accepts_vip, vip_capacity, user_id, is_active").eq("kind", "trainer").order("name")).data ?? []) as Record<string, any>[];
  const loads = ((await sb.from("coach_assignments").select("coach_id").eq("status", "active")).data ?? []) as { coach_id: string }[];
  const L = new Map<string, number>();
  for (const l of loads) L.set(l.coach_id, (L.get(l.coach_id) ?? 0) + 1);
  return { items: trainers.map((t) => ({ ...t, load: L.get(t.id) ?? 0, linked: !!t.user_id })) };
}, true);

route("GET", "/admin/users/:id/coach", async ({ params }) => {
  const a = await activeAssignment(params.id);
  return { coach: a ? { id: a.coach_id, name: a.partners.name, source: a.source, since: a.created_at } : null };
}, true);

route("POST", "/admin/users/:id/coach", async ({ params, body }) => {
  const sb = db();
  if (!body.partner_id) {
    await sb.from("coach_assignments").update({ status: "ended", ended_at: new Date().toISOString(), end_reason: "admin" }).eq("client_id", params.id).eq("status", "active");
    return { coach: null };
  }
  const p = (await sb.from("partners").select("id, kind, user_id").eq("id", String(body.partner_id)).maybeSingle()).data;
  if (!p || p.kind !== "trainer" || !p.user_id) throw new HttpError(409, "not_a_linked_trainer");
  await assignCoach(params.id, p.id, "admin", "admin");
  return { ok: true };
}, true);

// ---------------------------------------------------------------------
// Motivation of the day and rewards with progress
// ---------------------------------------------------------------------
route("GET", "/motivation/today", async ({ user }) => {
  const quotes = (await db().from("motivation_quotes").select("id, kind, text_uz, text_ru").eq("is_active", true).order("id")).data ?? [];
  if (!quotes.length) return { quote: null };
  const day = Math.floor(Date.now() / 86400_000);
  return { quote: quotes[(day + Number(user.tg_id)) % quotes.length], motivation: (user as UserRow & { motivation?: boolean }).motivation ?? true };
});

route("PATCH", "/motivation", async ({ user, body }) => {
  await db().from("users").update({ motivation: !!body.on }).eq("id", user.id);
  return { ok: true };
});

route("GET", "/rewards", async ({ user, tier }) => {
  const sb = db();
  const fresh = ((await sb.rpc("check_rewards", { p_user: user.id })).data ?? []) as string[];
  const [all, mine, metrics] = await Promise.all([
    sb.from("achievements").select("*").order("sort"),
    sb.from("user_achievements").select("achievement_id, earned_at").eq("user_id", user.id),
    sb.rpc("reward_metrics", { p_user: user.id }),
  ]);
  const got = new Map((mine.data ?? []).map((r: { achievement_id: string; earned_at: string }) => [r.achievement_id, r.earned_at]));
  const m = (metrics.data ?? {}) as Record<string, number>;
  return {
    tier,
    fresh,
    metrics: m,
    items: (all.data ?? []).map((a: Record<string, unknown>) => ({
      ...a,
      earned_at: got.get(a.id as string) ?? null,
      value: a.metric ? Math.min(Number(m[a.metric as string] ?? 0), Number(a.goal ?? 0)) : got.has(a.id as string) ? 1 : 0,
      goal: a.goal ?? 1,
      locked_tier: Number(a.tier_min ?? 0) > tier,
    })),
  };
});

// ---------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------
route("GET", "/billing/plans", async ({ premium, premiumUntil, user, tier }) => {
  const plans = must(await db().from("subscription_plans").select("*").eq("is_active", true).order("sort"), "plans");
  const usedTrial = ((await db().from("subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id)).count ?? 0) > 0;
  return { plans, premium, tier, premium_until: premiumUntil, trial_available: !usedTrial, pay_site: Deno.env.get("PAY_SITE_URL") ?? null };
});

route("POST", "/billing/stars-invoice", async ({ user, body }) => {
  const link = await createStarsInvoiceLink(user, String(body.plan_id ?? ""));
  await track(user, "checkout_open", { plan: body.plan_id ?? null });
  return { link };
});

route("POST", "/billing/trial", async ({ user }) => ({ premium_until: await startTrial(user) }));

route("POST", "/promo/redeem", async ({ user, body }) => {
  const sb = db();
  const code = String(body.code ?? "").trim().toUpperCase().slice(0, 30);
  const promo = (await sb.from("promo_codes").select("*").eq("code", code).eq("is_active", true).maybeSingle()).data;
  if (!promo || (promo.expires_at && new Date(promo.expires_at) < new Date()) || (promo.max_uses && promo.used_count >= promo.max_uses)) {
    throw new HttpError(404, "promo_invalid");
  }
  const red = await sb.from("promo_redemptions").insert({ code, user_id: user.id });
  if (red.error) throw new HttpError(409, "promo_already_used");
  await sb.from("promo_codes").update({ used_count: promo.used_count + 1 }).eq("code", code);
  if (promo.partner_id && !user.partner_id) await sb.from("users").update({ partner_id: promo.partner_id }).eq("id", user.id);
  if (promo.kind === "trial_days" || promo.kind === "free_days") {
    const until = (await sb.rpc("grant_premium", {
      p_user: user.id,
      p_plan: null,
      p_provider: "promo",
      p_days: promo.value,
      p_ref: `promo:${code}`,
      p_period_end: null,
    })).data;
    return { kind: promo.kind, premium_until: until };
  }
  return { kind: promo.kind, discount_pct: promo.value }; // applied on the pay site
});

// ---------------------------------------------------------------------
// Squads (отряды) & leagues
// ---------------------------------------------------------------------
route("POST", "/squads", async ({ user, body }) => {
  const sb = db();
  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 40) throw new HttpError(422, "invalid_name");
  const owned = (await sb.from("squads").select("id", { count: "exact", head: true }).eq("owner_id", user.id)).count ?? 0;
  if (owned >= 3) throw new HttpError(409, "too_many_squads");
  const squad = must(await sb.from("squads").insert({ name, owner_id: user.id }).select("*").single(), "squad");
  await sb.from("squad_members").insert({ squad_id: squad.id, user_id: user.id, role: "owner" });
  await sb.from("user_achievements").insert({ user_id: user.id, achievement_id: "squad_founder" });
  const bot = botUsername();
  return { squad, invite_link: `https://t.me/${bot}?start=sq_${squad.invite_code}` };
});

route("POST", "/squads/join", async ({ user, body }) => {
  const sb = db();
  const code = String(body.code ?? "").replace(/^sq_/, "").slice(0, 12);
  const squad = (await sb.from("squads").select("*").eq("invite_code", code).maybeSingle()).data;
  if (!squad) throw new HttpError(404, "squad_not_found");
  const size = (await sb.from("squad_members").select("user_id", { count: "exact", head: true }).eq("squad_id", squad.id)).count ?? 0;
  if (size >= 30) throw new HttpError(409, "squad_full");
  await sb.from("squad_members").upsert({ squad_id: squad.id, user_id: user.id }, { onConflict: "squad_id,user_id" });
  return { squad };
});

route("GET", "/squads/mine", async ({ user }) => {
  const sb = db();
  const mem = must(await sb.from("squad_members").select("squads(*)").eq("user_id", user.id), "squads.mine") as unknown as Array<
    { squads: { id: string } }
  >;
  return Promise.all(
    mem.map(async (m) => ({ ...m.squads, board: (await sb.rpc("squad_week_board", { p_squad: m.squads.id })).data ?? [] })),
  );
});

route("POST", "/squads/:id/leave", async ({ user, params }) => {
  must(await db().from("squad_members").delete().eq("squad_id", params.id).eq("user_id", user.id).neq("role", "owner"), "squad.leave");
  return { ok: true };
});


// ---------------------------------------------------------------------
// Analytics from the app: events, feedback, client errors
// ---------------------------------------------------------------------
const CLIENT_EVENTS = ["app_open", "paywall_view", "invite_share", "screen_view"] as const;
route("POST", "/events", async ({ user, body }) => {
  const kind = oneOf(body.kind, CLIENT_EVENTS, "kind")!;
  const props = body.props && typeof body.props === "object" ? body.props as Record<string, unknown> : {};
  if (JSON.stringify(props).length > 1000) throw new HttpError(422, "props_too_big");
  if (kind === "app_open") {
    // One app_open per user per hour is enough for activity charts
    const recent = (await db().from("app_events").select("id", { count: "exact", head: true }).eq("user_id", user.id)
      .eq("kind", "app_open").gt("created_at", new Date(Date.now() - 3600_000).toISOString())).count ?? 0;
    if (recent > 0) return { ok: true };
  }
  await track(user, kind, props);
  return { ok: true };
});

const FEEDBACK_KINDS = ["idea", "bug", "inconvenience", "trainer", "praise", "other"] as const;
route("POST", "/feedback", async ({ user, body }) => {
  const kind = oneOf(body.kind ?? "other", FEEDBACK_KINDS, "kind")!;
  const text = String(body.text ?? "").trim().slice(0, 2000);
  const rating = num(body.rating, 1, 5, "rating", true) ?? null;
  if (!text && !rating) throw new HttpError(422, "empty_feedback");
  const row = must(await db().from("feedback").insert({
    user_id: user.id,
    partner_id: user.partner_id,
    kind,
    text: text || null,
    rating,
    screen: typeof body.screen === "string" ? body.screen.slice(0, 40) : null,
  }).select("id").single(), "feedback");
  await track(user, "feedback_sent", { kind, rating });
  return { ok: true, id: row.id };
});

route("POST", "/client-error", async ({ user, body }) => {
  await logError("app", String(body.message ?? "unknown").slice(0, 1000), {
    user_id: user.id,
    path: typeof body.path === "string" ? body.path.slice(0, 200) : undefined,
    props: { stack: String(body.stack ?? "").slice(0, 1500), ua: String(body.ua ?? "").slice(0, 200) },
  });
  return { ok: true };
});

// ---------------------------------------------------------------------
// Admin (is_admin users only)
// ---------------------------------------------------------------------
route("GET", "/admin/overview", async ({ query }) => {
  const days = num(query.get("days") ?? 7, 1, 365, "days")!;
  return must(await db().rpc("admin_overview", { p_days: days }), "overview");
}, true);

route("GET", "/admin/users", async ({ query }) => {
  const sb = db();
  const filter = query.get("filter") ?? "all";
  const q = (query.get("q") ?? "").trim().slice(0, 40);
  let req = sb.from("users").select(
    "id, tg_id, username, first_name, lang, created_at, last_seen_at, blocked_bot, first_source, first_channel, partner_id, partners!users_partner_fk(name, code), profiles(sex, birth_year, goal, level, place, onboarding_done_at)",
  ).order("last_seen_at", { ascending: false }).limit(100);
  if (q) req = /^\d+$/.test(q) ? req.eq("tg_id", Number(q)) : req.or(`first_name.ilike.%${q.replace(/[%,()]/g, "")}%,username.ilike.%${q.replace(/[%,()]/g, "")}%`);
  const days = num(query.get("days") ?? 7, 1, 365, "days")!;
  if (filter === "active") req = req.gt("last_seen_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  if (filter === "inactive") req = req.lt("last_seen_at", new Date(Date.now() - 14 * 86400_000).toISOString());
  if (filter === "blocked") req = req.eq("blocked_bot", true);
  if (filter === "new") req = req.gt("created_at", new Date(Date.now() - days * 86400_000).toISOString());
  if (query.get("partner")) req = req.eq("partner_id", query.get("partner")!);
  const users = must(await req, "admin.users") as Array<Record<string, unknown> & { id: string }>;
  const ids = users.map((u) => u.id);
  const subs = ids.length
    ? (await sb.from("subscriptions").select("user_id, status, current_period_end").in("user_id", ids)
      .in("status", ["trial", "active"]).gt("current_period_end", new Date().toISOString())).data ?? []
    : [];
  const prem = new Map(subs.map((s) => [s.user_id, s.status]));
  let rows = users.map((u) => ({ ...u, premium: prem.get(u.id) ?? null }));
  if (filter === "premium") rows = rows.filter((r) => r.premium);
  if (filter === "free") rows = rows.filter((r) => !r.premium);
  if (filter === "no_onboarding") rows = rows.filter((r) => !(r as { profiles?: { onboarding_done_at?: string } | null }).profiles?.onboarding_done_at);
  if (filter === "paid") {
    const paid = ids.length ? (await sb.from("payments").select("user_id").in("user_id", ids).eq("status", "paid")).data ?? [] : [];
    const set = new Set(paid.map((p) => p.user_id));
    rows = rows.filter((r) => set.has(r.id));
  }
  return { users: rows };
}, true);

route("GET", "/admin/users/:id", async ({ params }) => {
  const sb = db();
  const [u, subs, pays, events, fb, churn, wk] = await Promise.all([
    sb.from("users").select("*, profiles(*), partners!users_partner_fk(name, code)").eq("id", params.id).maybeSingle(),
    sb.from("subscriptions").select("*").eq("user_id", params.id).order("created_at", { ascending: false }).limit(10),
    sb.from("payments").select("*").eq("user_id", params.id).order("created_at", { ascending: false }).limit(10),
    sb.from("app_events").select("kind, props, created_at").eq("user_id", params.id).order("created_at", { ascending: false }).limit(30),
    sb.from("feedback").select("*").eq("user_id", params.id).order("created_at", { ascending: false }).limit(10),
    sb.from("churn_reasons").select("*").eq("user_id", params.id).order("created_at", { ascending: false }).limit(5),
    sb.from("workouts").select("id", { count: "exact", head: true }).eq("user_id", params.id).not("finished_at", "is", null),
  ]);
  if (!u.data) throw new HttpError(404, "user_not_found");
  return { user: u.data, subscriptions: subs.data, payments: pays.data, events: events.data, feedback: fb.data, churn: churn.data, workouts: wk.count ?? 0 };
}, true);

route("GET", "/admin/feedback", async ({ query }) => {
  const status = query.get("status");
  let req = db().from("feedback").select("*, users(first_name, username, tg_id)").order("created_at", { ascending: false }).limit(100);
  if (status && status !== "all") req = req.eq("status", status);
  return { items: must(await req, "admin.feedback") };
}, true);

route("PATCH", "/admin/feedback/:id", async ({ user, params, body }) => {
  const status = oneOf(body.status, ["new", "in_progress", "done", "rejected"] as const, "status", true);
  const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (status) upd.status = status;
  if (typeof body.admin_note === "string") upd.admin_note = body.admin_note.slice(0, 1000);
  must(await db().from("feedback").update(upd).eq("id", Number(params.id)), "feedback.update");
  await db().from("admin_audit").insert({ admin_id: user.id, action: "feedback_update", target: params.id, details: upd });
  return { ok: true };
}, true);

route("GET", "/admin/churn", async () => ({
  items: must(await db().from("churn_reasons").select("*, users(first_name, username, tg_id), partners!churn_reasons_partner_fk(name)").order("created_at", { ascending: false }).limit(100), "admin.churn"),
}), true);

route("GET", "/admin/errors", async () => ({
  items: must(await db().from("error_log").select("*").order("created_at", { ascending: false }).limit(100), "admin.errors"),
}), true);

const TIERS = ["gym_trainer", "blogger", "big_blogger", "vip"] as const;
const TIER_SHARE: Record<string, number> = { gym_trainer: 50, blogger: 60, big_blogger: 70, vip: 80 };
route("POST", "/admin/trainers", async ({ user, body }) => {
  const code = String(body.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  const name = String(body.name ?? "").trim().slice(0, 80);
  if (code.length < 3 || !name) throw new HttpError(422, "invalid_trainer");
  const tier = oneOf(body.tier ?? "gym_trainer", TIERS, "tier")!;
  const share = num(body.share_pct ?? TIER_SHARE[tier], 0, 100, "share_pct")!;
  const ins = await db().from("partners").insert({
    name,
    code,
    tier,
    share_pct: share,
    kind: oneOf(body.kind ?? "trainer", PARTNER_KINDS, "kind"),
    instagram: typeof body.instagram === "string" ? body.instagram.slice(0, 60) : null,
    commission_pct: share,
  }).select("*").single();
  if (ins.error?.code === "23505") throw new HttpError(409, "code_taken");
  const partner = must(ins, "trainer.insert");
  await db().from("admin_audit").insert({ admin_id: user.id, action: "trainer_create", target: code, details: { name, tier, share } });
  return { partner, links: trainerLinks(code) };
}, true);

const PARTNER_KINDS = ["trainer", "blogger", "gym", "shop", "other"] as const;

route("GET", "/admin/partners/:id", async ({ params, query }) => {
  const days = num(query.get("days") ?? 30, 1, 365, "days")!;
  const data = must(await db().rpc("admin_partner", { p_id: params.id, p_days: days }), "admin.partner") as { partner?: { code: string } };
  if (!data?.partner) throw new HttpError(404, "partner_not_found");
  return { ...data, links: trainerLinks(data.partner.code) };
}, true);

route("POST", "/admin/partners/:id/invite", async ({ user, params }) => {
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  must(await db().from("partners").update({ invite_token: token }).eq("id", params.id), "partner.invite");
  await db().from("admin_audit").insert({ admin_id: user.id, action: "partner_invite", target: params.id });
  return { url: `https://t.me/${botUsername()}?start=pc_${token}` };
}, true);

route("PATCH", "/admin/partners/:id", async ({ user, params, body }) => {
  const upd: Record<string, unknown> = {};
  if (body.share_pct !== undefined) upd.share_pct = upd.commission_pct = num(body.share_pct, 0, 100, "share_pct");
  if (body.is_active !== undefined) upd.is_active = Boolean(body.is_active);
  if (body.kind !== undefined) upd.kind = oneOf(body.kind, PARTNER_KINDS, "kind");
  if (body.tier !== undefined) upd.tier = oneOf(body.tier, TIERS, "tier");
  if (typeof body.name === "string" && body.name.trim()) upd.name = body.name.trim().slice(0, 80);
  if (typeof body.instagram === "string") upd.instagram = body.instagram.slice(0, 60);
  if (typeof body.phone === "string") upd.phone = body.phone.slice(0, 30);
  must(await db().from("partners").update(upd).eq("id", params.id), "partner.update");
  await db().from("admin_audit").insert({ admin_id: user.id, action: "partner_update", target: params.id, details: upd });
  return { ok: true };
}, true);

/** Owner writes to a user through the bot (to ask why they left, what to improve…). */
route("POST", "/admin/users/:id/message", async ({ user, params, body }) => {
  const text = String(body.text ?? "").trim().slice(0, 3500);
  if (!text) throw new HttpError(422, "empty_text");
  const target = (await db().from("users").select("id, tg_id, partner_id").eq("id", params.id).maybeSingle()).data;
  if (!target) throw new HttpError(404, "user_not_found");
  try {
    await tg("sendMessage", { chat_id: target.tg_id, text });
  } catch (e) {
    if (e instanceof TgApiError && e.code === 403) {
      await db().from("users").update({ blocked_bot: true }).eq("id", target.id);
      throw new HttpError(409, "blocked");
    }
    throw e;
  }
  await db().from("admin_audit").insert({ admin_id: user.id, action: "message_user", target: params.id, details: { text } });
  await track(target, "admin_message", { len: text.length });
  return { ok: true };
}, true);

function trainerLinks(code: string) {
  const bot = botUsername();
  return ["reels", "stories", "bio", "gym"].map((ch) => ({ channel: ch, url: `https://t.me/${bot}?start=tr_${code}_${ch}` }));
}

route("GET", "/admin/kpis", async () => {
  const sb = db();
  const [daily, partners, totals] = await Promise.all([
    sb.from("v_daily_kpis").select("*").order("day", { ascending: false }),
    sb.from("v_partner_earnings").select("*"),
    sb.from("users").select("id", { count: "exact", head: true }),
  ]);
  const active =
    (await sb.from("subscriptions").select("user_id").in("status", ["active", "trial"]).gt("current_period_end", new Date().toISOString()))
      .data ?? [];
  return { daily: daily.data, partners: partners.data, users_total: totals.count, premium_now: new Set(active.map((a) => a.user_id)).size };
}, true);

route("POST", "/admin/grant", async ({ user, body }) => {
  const sb = db();
  const tgId = num(body.tg_id, 1, 1e13, "tg_id")!;
  const days = num(body.days, 1, 366, "days")!;
  const target = (await sb.from("users").select("id").eq("tg_id", tgId).maybeSingle()).data;
  if (!target) throw new HttpError(404, "user_not_found");
  const until = (await sb.rpc("grant_premium", {
    p_user: target.id,
    p_plan: null,
    p_provider: "manual",
    p_days: days,
    p_ref: `admin:${user.id}:${Date.now()}`,
    p_period_end: null,
  })).data;
  await sb.from("admin_audit").insert({ admin_id: user.id, action: "grant_premium", target: String(tgId), details: { days } });
  return { premium_until: until };
}, true);

// ---------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    // Strip the function prefix: /functions/v1/api/... or /api/...
    const path = url.pathname.replace(/^.*?\/api(?=\/|$)/, "") || "/";
    // Browser login with the Telegram Login Widget → signed web session
    if (req.method === "POST" && path === "/web/login") {
      const tgUser = await verifyLoginWidget((await readJson(req)) as Record<string, unknown>, await botToken());
      if (!tgUser) throw new HttpError(401, "invalid_login");
      let u = (await db().from("users").select("id, is_admin, first_name").eq("tg_id", tgUser.id).maybeSingle()).data;
      // The web app (?mode=app) may create an account; the admin page only lets existing users in
      if (!u && url.searchParams.get("mode") === "app") {
        const created = (await upsertTgUser(tgUser, "src_web")).user;
        u = { id: created.id, is_admin: created.is_admin, first_name: created.first_name };
      }
      if (!u) throw new HttpError(403, "not_registered");
      await track({ id: u.id } as never, "web_login", { admin: !!u.is_admin });
      return json({ token: await signSession(tgUser.id, await botToken()), is_admin: !!u.is_admin, first_name: u.first_name });
    }

    const match = routes.find((r) => r.method === req.method && r.pattern.test(path));
    if (!match) throw new HttpError(404, "not_found");

    let user: UserRow;
    const webSession = req.headers.get("x-web-session");
    if (webSession) {
      const tgId = await verifySession(webSession, await botToken());
      if (!tgId) throw new HttpError(401, "session_expired");
      const row = (await db().from("users").select("*").eq("tg_id", tgId).maybeSingle()).data as UserRow | null;
      if (!row) throw new HttpError(401, "session_expired");
      user = row;
    } else {
      const initData = await verifyInitData(req.headers.get("x-telegram-init-data") ?? "", await botToken());
      if (!initData) throw new HttpError(401, "invalid_init_data");
      user = (await upsertTgUser(initData.user, initData.start_param)).user;
    }
    if (match.admin && !user.is_admin) throw new HttpError(403, "forbidden");

    const [until, tierRes] = await Promise.all([premiumUntil(user.id), db().rpc("user_tier", { p_user: user.id })]);
    const tier = Number(tierRes.data ?? 0);
    const m = match.pattern.exec(path)!;
    const params = Object.fromEntries(match.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const body = await readJson(req);
    const result = await match.handler({
      user,
      params,
      body,
      query: url.searchParams,
      premium: tier >= 1,
      tier,
      premiumUntil: until,
    });
    return json(result);
  } catch (e) {
    if (!(e instanceof HttpError) || e.status >= 500) {
      await logError("api", e, { path: `${req.method} ${new URL(req.url).pathname.replace(/^.*?\/api/, "")}` });
    }
    return errorResponse(e);
  }
});
