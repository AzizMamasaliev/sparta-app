// In-browser demo backend: same routes and shapes as supabase/functions/api, data in localStorage.
// Used only outside Telegram (or with ?mock=1); loaded as a separate chunk.
import content from "./content.json";
import { calcTargets, e1rm, portionMacros, workoutKcal } from "../shared/nutrition.ts";
import { ApiError } from "../api";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const MUSCLES: [string, string, string, string][] = [
  ["chest", "Koʻkrak", "Грудь", "upper"], ["back", "Orqa", "Спина", "upper"], ["shoulders", "Yelka", "Плечи", "upper"],
  ["biceps", "Biseps", "Бицепс", "upper"], ["triceps", "Triseps", "Трицепс", "upper"], ["forearms", "Bilak", "Предплечья", "upper"],
  ["traps", "Trapetsiya", "Трапеции", "upper"], ["abs", "Press", "Пресс", "core"], ["obliques", "Yon mushaklar", "Косые (бока)", "core"],
  ["glutes", "Dumba mushaklari", "Ягодицы", "lower"], ["quads", "Son old qismi", "Квадрицепсы", "lower"],
  ["hamstrings", "Son orqa qismi", "Бицепс бедра", "lower"], ["calves", "Boldir", "Икры", "lower"],
];
const EQUIP: [string, string, string][] = [
  ["none", "Jihozsiz", "Без инвентаря"], ["dumbbells", "Gantellar", "Гантели"], ["barbell", "Shtanga", "Штанга"],
  ["pullup_bar", "Turnik", "Турник"], ["dip_bars", "Brusya", "Брусья"], ["bench", "Skameyka", "Скамья"],
  ["cable", "Blok trenajyor", "Блочный тренажёр"], ["machine", "Trenajyor", "Тренажёр"], ["kettlebell", "Girya", "Гиря"],
  ["bands", "Rezina", "Резинки"], ["mat", "Gilamcha", "Коврик"],
];

const exercises = (content.exercises as Any[]).map((e) => ({
  id: "ex-" + e.s, slug: e.s, name_ru: e.ru, name_uz: e.uz, primary_muscle: e.p, secondary_muscles: e.sec, equipment: e.eq,
  place: e.pl, level: e.l, mechanics: e.m, unit: e.u, met: e.met, is_premium: e.pr, contraindications: e.c,
  steps_ru: e.sru, steps_uz: e.suz, mistakes_ru: e.mru, mistakes_uz: e.muz, sort: e.o, thumb_url: null, media_url: null,
}));
const exBySlug = Object.fromEntries(exercises.map((e) => [e.slug, e]));

// Programs: same progression rules as build_programs() in the DB.
const programs = (content.programs as Any[]).map((p) => ({
  id: "pr-" + p.s, slug: p.s, title_ru: p.ru, title_uz: p.uz, description_ru: p.dru, description_uz: p.duz, goal: p.g, level: p.l,
  place: p.pl, gender_focus: p.gf, weeks: p.w, days_per_week: p.dpw, minutes_per_day: p.mins, is_premium: p.pr, sort: p.o, cover_url: null,
}));
function programDays(slug: string) {
  const p = (content.programs as Any[]).find((x) => x.s === slug);
  const out: Any[] = [];
  const gym = p.pl === "gym";
  for (let w = 1; w <= p.w; w++) {
    p.days.forEach((d: Any, i: number) => {
      const items = d.ex.map((s: string, pos: number) => {
        const ex = exBySlug[s];
        let rmin: number | null = null, rmax: number | null = null, dur: number | null = null;
        if (ex.unit === "time") dur = Math.min(30 + 10 * Math.floor((w - 1) / 2), 60);
        else if (ex.mechanics === "cardio") dur = 40;
        else if (gym && ex.mechanics === "compound") [rmin, rmax] = p.g === "strength" ? [5, 8] : [8, 12];
        else if (ex.mechanics === "isolation") [rmin, rmax] = [12, 15];
        else [rmin, rmax] = w <= 2 ? [10, 15] : [12, 20];
        if (p.s === "street-workout" && ["pull-up", "chin-up", "dips"].includes(s)) [rmin, rmax] = [5, 10];
        let rest = gym ? 90 : d.k === "circuit" ? 45 : 60;
        if (p.g === "gain" && ex.mechanics === "compound") rest = 120;
        return {
          position: pos + 1, sets: w <= 2 ? 3 : 4, reps_min: rmin, reps_max: rmax, duration_sec: dur, rest_sec: rest,
          exercises: { id: ex.id, slug: ex.slug, name_uz: ex.name_uz, name_ru: ex.name_ru, thumb_url: null, primary_muscle: ex.primary_muscle, is_premium: ex.is_premium, unit: ex.unit },
        };
      });
      out.push({
        id: `pd-${slug}-${w}-${i + 1}`, week: w, day: i + 1, title_ru: d.ru, title_uz: d.uz, is_rest: false,
        focus: [...new Set(items.map((x: Any) => x.exercises.primary_muscle))], program_day_exercises: items,
      });
    });
  }
  return out;
}

const foods = (content.foods as Any[]).map((f) => ({
  id: f.id, slug: f.id, name_uz: f.uz, name_ru: f.ru, kcal_100g: f.kcal, protein_100g: f.p, fat_100g: f.f, carbs_100g: f.c, portions: f.portions, is_local: true,
}));

// ---------------- state ----------------
interface S {
  user: Any; profile: Any | null; stats: Any; up: Any | null; workouts: Any[]; sets: Any[]; prs: Record<string, Any>;
  food: Any[]; water: Any[]; metrics: Any[]; premiumUntil: string | null; trialUsed: boolean; achievements: Any[]; squads: Any[];
}
const KEY = "sp_mock_v1";
function fresh(): S {
  return {
    user: { id: "u-demo", tg_id: 1, first_name: "Aziz", lang: "uz", ref_code: "DEMO1", is_admin: false },
    profile: null, stats: { xp: 0, rank: "recruit", current_streak: 0, best_streak: 0, last_active_on: null, workouts_total: 0, volume_total_kg: 0 },
    up: null, workouts: [], sets: [], prs: {}, food: [], water: [], metrics: [], premiumUntil: null, trialUsed: false, achievements: [], squads: [],
  };
}
let st: S = (() => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return fresh();
})();
const persist = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch { /* ignore */ }
};
export function mockReset() {
  st = fresh();
  persist();
}

const today = (off = 0) => new Date(Date.now() + 5 * 36e5 + off * 864e5).toISOString().slice(0, 10);
const premium = () => !!st.premiumUntil && new Date(st.premiumUntil) > new Date();
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const rankOf = (xp: number) => (xp >= 20000 ? "legend" : xp >= 8000 ? "champion" : xp >= 3000 ? "veteran" : xp >= 800 ? "warrior" : "recruit");
const lock = (e: Any) => (!e.is_premium || premium() ? { ...e, locked: false } : { ...e, locked: true, steps_uz: [], steps_ru: [], mistakes_uz: [], mistakes_ru: [] });

function recommend(profile: Any) {
  const score = (p: Any) =>
    (p.goal === profile.goal ? 3 : 0) + (p.level === profile.level ? 2 : 0) + (p.place === profile.place || p.place === "any" ? 2 : 0) +
    (Math.abs(p.days_per_week - profile.days_per_week) <= 1 ? 1 : 0) +
    (p.gender_focus === "any" || p.gender_focus === profile.sex ? 1 : -2);
  return programs.map((p) => ({ ...p, score: score(p) })).sort((a, b) => b.score - a.score).slice(0, 3);
}

function saveProfile(body: Any) {
  const cur = st.profile ?? {};
  const m = { ...cur, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
  m.equipment ??= ["none"];
  m.health_flags ??= [];
  const year = new Date().getFullYear();
  const tg = calcTargets({ sex: m.sex, age: year - m.birth_year, height_cm: +m.height_cm, weight_kg: +m.weight_kg, days_per_week: +m.days_per_week, goal: m.goal, health_flags: m.health_flags });
  st.profile = { ...m, bmi: tg.bmi, bmr: tg.bmr, tdee: tg.tdee, kcal_target: tg.kcal_target, protein_g: tg.protein_g, fat_g: tg.fat_g, carbs_g: tg.carbs_g, water_ml: tg.water_ml, onboarding_done_at: cur.onboarding_done_at ?? new Date().toISOString() };
  const i = st.metrics.findIndex((x) => x.measured_on === today());
  const row = { ...(st.metrics[i] ?? {}), measured_on: today(), weight_kg: +m.weight_kg };
  if (i >= 0) st.metrics[i] = row;
  else st.metrics.push(row);
  return { profile: st.profile, targets: tg };
}

function recovery() {
  const since = Date.now() - 7 * 864e5;
  const last: Record<string, number> = {};
  const cnt: Record<string, number> = {};
  for (const s of st.sets) {
    const w = st.workouts.find((x) => x.id === s.workout_id);
    if (!w?.finished_at || new Date(w.finished_at).getTime() < since) continue;
    const ex = exercises.find((e) => e.id === s.exercise_id);
    if (!ex) continue;
    const t = new Date(w.finished_at).getTime();
    for (const [m, k] of [[ex.primary_muscle, 1], ...ex.secondary_muscles.map((x: string) => [x, 0.5])] as [string, number][]) {
      last[m] = Math.max(last[m] ?? 0, t);
      cnt[m] = (cnt[m] ?? 0) + k;
    }
  }
  return MUSCLES.map(([m]) => {
    const h = last[m] ? (Date.now() - last[m]) / 36e5 : null;
    const full = ["quads", "hamstrings", "glutes", "back", "chest"].includes(m) ? 72 : 48;
    return { muscle: m, readiness: h === null ? 100 : Math.min(100, Math.round((h / full) * 100)), sets_7d: Math.round(cnt[m] ?? 0), hours_since: h };
  });
}

function nutritionDay(date: string) {
  const logs = st.food.filter((f) => f.logged_on === date).map((f) => ({ ...f, foods: foods.find((x) => x.id === f.food_id) }));
  const p = st.profile;
  return {
    date, logs,
    water_ml: st.water.filter((w) => w.logged_on === date).reduce((a, w) => a + w.ml, 0),
    targets: p ? { kcal_target: p.kcal_target, protein_g: p.protein_g, fat_g: p.fat_g, carbs_g: p.carbs_g, water_ml: p.water_ml } : null,
  };
}

type H = (a: { body: Any; params: Record<string, string>; query: URLSearchParams }) => Any;
const R: [string, RegExp, string[], H][] = [];
function route(method: string, path: string, h: H) {
  const keys: string[] = [];
  R.push([method, new RegExp("^" + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "$"), keys, h]);
}

route("GET", "/me", () => ({
  user: { ...st.user, is_admin: new URLSearchParams(location.search).has("admin") },
  partner: new URLSearchParams(location.search).has("partner") ? { id: "t1", name: "Алишер Каримов", code: "ALISHER" } : null, profile: st.profile, stats: st.stats, premium: premium(), tier: new URLSearchParams(location.search).has("vip") ? 3 : premium() ? 2 : 0, premium_until: st.premiumUntil,
  active_program: st.up ? { ...st.up, programs: programs.find((p) => p.id === st.up.program_id) } : null,
}));
route("POST", "/lang", ({ body }) => ((st.user.lang = body.lang), { ok: true }));
route("POST", "/onboarding", ({ body }) => {
  const r = saveProfile(body);
  return { ...r, recommended: recommend(st.profile) };
});
route("PATCH", "/profile", ({ body }) => saveProfile(body));
route("GET", "/catalog", () => {
  const by: Record<string, number> = {};
  exercises.forEach((e) => (by[e.primary_muscle] = (by[e.primary_muscle] ?? 0) + 1));
  return {
    muscles: MUSCLES.map(([id, uz, ru, region], i) => ({ id, name_uz: uz, name_ru: ru, region, sort: i + 1, exercises_count: by[id] ?? 0 })),
    equipment: EQUIP.map(([id, uz, ru], i) => ({ id, name_uz: uz, name_ru: ru, sort: i + 1 })),
  };
});
route("GET", "/exercises", ({ query }) => {
  const m = query.get("muscle");
  const place = query.get("place");
  const flags: string[] = st.profile?.health_flags ?? [];
  const eq: string[] = st.profile?.equipment ?? ["none"];
  return exercises
    .filter((e) => !m || e.primary_muscle === m || e.secondary_muscles.includes(m))
    .filter((e) => !place || place === "any" || e.place === place || e.place === "any")
    .sort((a, b) => a.sort - b.sort)
    .map((e) => ({ ...lock(e), caution: e.contraindications.some((c: string) => flags.includes(c)), available: e.equipment.every((x: string) => x === "none" || x === "mat" || eq.includes(x)) }))
    .filter((e) => query.get("my_equipment") !== "1" || e.available);
});
route("GET", "/exercises/:slug", ({ params }) => {
  const ex = exBySlug[params.slug];
  if (!ex) throw new ApiError(404, "exercise_not_found");
  const flags: string[] = st.profile?.health_flags ?? [];
  const pr = st.prs[ex.id];
  return {
    favorite: favs.has(ex.id), exercise: lock(ex), caution: ex.contraindications.some((c: string) => flags.includes(c)),
    alternatives: exercises.filter((e) => e.primary_muscle === ex.primary_muscle && e.id !== ex.id).slice(0, 6),
    personal_record: pr ?? null,
    recent_sets: st.sets.filter((s) => s.exercise_id === ex.id).slice(-5).reverse(),
  };
});
route("GET", "/programs", () => {
  const rec = st.profile ? recommend(st.profile).map((p) => p.id) : [];
  return programs.map((p) => ({ ...p, locked: p.is_premium && !premium(), recommended: rec.includes(p.id) }));
});
route("GET", "/programs/:slug", ({ params }) => {
  const p = programs.find((x) => x.slug === params.slug);
  if (!p) throw new ApiError(404, "program_not_found");
  const locked = p.is_premium && !premium();
  const days = programDays(p.slug);
  return { program: { ...p, locked }, days: locked ? days.filter((d) => d.week === 1) : days };
});
route("POST", "/programs/:slug/start", ({ params }) => {
  const p = programs.find((x) => x.slug === params.slug)!;
  if (p.is_premium && !premium()) throw new ApiError(402, "premium_required");
  st.up = { id: uid(), program_id: p.id, current_week: 1, current_day: 1, status: "active", started_at: new Date().toISOString() };
  return st.up;
});
route("GET", "/today", () => {
  const day = today();
  let next = null;
  if (st.up) {
    const p = programs.find((x) => x.id === st.up.program_id)!;
    next = programDays(p.slug).find((d) => d.week === st.up.current_week && d.day === st.up.current_day) ?? null;
  }
  const nd = nutritionDay(day);
  const eaten = nd.logs.reduce((a: Any, r: Any) => ({ kcal: a.kcal + r.kcal, protein_g: a.protein_g + r.protein_g, fat_g: a.fat_g + r.fat_g, carbs_g: a.carbs_g + r.carbs_g }), { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 });
  return {
    date: day, program: st.up, next_day: next,
    trained_today: st.workouts.some((w) => w.finished_at && w.started_at.slice(0, 10) === new Date().toISOString().slice(0, 10)),
    recovery: recovery(), stats: st.stats, nutrition: { targets: nd.targets, eaten, water_ml: nd.water_ml },
  };
});
route("GET", "/recovery", () => recovery());
route("POST", "/workouts", ({ body }) => {
  const open = st.workouts.find((w) => !w.finished_at && Date.now() - new Date(w.started_at).getTime() < 6 * 36e5);
  if (open) return open;
  const w = { id: uid(), program_day_id: body.program_day_id ?? null, title: body.title ?? null, started_at: new Date().toISOString(), finished_at: null };
  st.workouts.push(w);
  return w;
});
route("POST", "/workouts/:id/sets", ({ params, body }) => {
  const row = { id: uid(), workout_id: params.id, exercise_id: body.exercise_id, set_no: body.set_no, weight_kg: body.weight_kg ?? null, reps: body.reps ?? null, duration_sec: body.duration_sec ?? null, done: true, created_at: new Date().toISOString() };
  st.sets = st.sets.filter((s) => !(s.workout_id === params.id && s.exercise_id === body.exercise_id && s.set_no === body.set_no));
  st.sets.push(row);
  return row;
});
route("POST", "/workouts/:id/finish", ({ params, body }) => {
  const w = st.workouts.find((x) => x.id === params.id);
  if (!w) throw new ApiError(404, "workout_not_found");
  const sets = st.sets.filter((s) => s.workout_id === w.id);
  if (!sets.length) throw new ApiError(422, "no_sets");
  const duration = Math.max(60, Math.min(4 * 3600, Math.round((Date.now() - new Date(w.started_at).getTime()) / 1000)));
  const volume = sets.reduce((a, s) => a + (s.weight_kg ?? 0) * (s.reps ?? 0), 0);
  const exs = sets.map((s) => exercises.find((e) => e.id === s.exercise_id)!).filter(Boolean);
  const muscles = [...new Set(exs.map((e) => e.primary_muscle))];
  const met = exs.reduce((a, e) => a + e.met, 0) / exs.length;
  const kcal = workoutKcal(met, +(st.profile?.weight_kg ?? 70), duration);
  const prs: string[] = [];
  for (const s of sets) {
    const e = e1rm(s.weight_kg ?? 0, s.reps ?? 0);
    if (e > (st.prs[s.exercise_id]?.best_e1rm ?? 0)) {
      st.prs[s.exercise_id] = { best_weight: s.weight_kg, best_reps: s.reps, best_e1rm: e, achieved_at: new Date().toISOString(), exercise_id: s.exercise_id };
      if (!prs.includes(s.exercise_id)) prs.push(s.exercise_id);
    }
  }
  Object.assign(w, { finished_at: new Date().toISOString(), duration_sec: duration, total_volume_kg: volume, kcal, muscles_worked: muscles, rating: body.rating ?? null });
  const s = st.stats;
  let streak = s.current_streak;
  if (s.last_active_on !== today()) streak = s.last_active_on && s.last_active_on >= today(-3) ? streak + 1 : 1;
  const xp = 100 + Math.min(60, Math.round(duration / 60)) + prs.length * 50;
  const earned: string[] = [];
  const give = (id: string, c: boolean) => {
    if (c && !st.achievements.some((a) => a.id === id)) {
      st.achievements.push({ id, earned_at: new Date().toISOString() });
      earned.push(id);
    }
  };
  give("first_workout", s.workouts_total === 0);
  give("first_pr", prs.length > 0);
  give("streak_7", streak >= 7);
  Object.assign(s, { current_streak: streak, best_streak: Math.max(streak, s.best_streak), last_active_on: today(), workouts_total: s.workouts_total + 1, volume_total_kg: s.volume_total_kg + volume, xp: s.xp + xp });
  s.rank = rankOf(s.xp);
  if (w.program_day_id && st.up) {
    const p = programs.find((x) => x.id === st.up.program_id)!;
    const [, , wk, dy] = String(w.program_day_id).match(/^pd-(.+)-(\d+)-(\d+)$/) ?? [];
    if (+wk === st.up.current_week && +dy === st.up.current_day) {
      let d = st.up.current_day + 1, wn = st.up.current_week;
      if (d > p.days_per_week) (d = 1), (wn += 1);
      if (wn > p.weeks) st.up = null;
      else Object.assign(st.up, { current_week: wn, current_day: d });
    }
  }
  return { workout_id: w.id, duration_sec: duration, volume_kg: Math.round(volume), kcal, muscles, prs, xp, total_xp: s.xp, streak, achievements: earned };
});
route("GET", "/workouts", () => st.workouts.filter((w) => w.finished_at).slice(-20).reverse());
route("GET", "/foods/search", ({ query }) => {
  const q = (query.get("q") ?? "").toLowerCase().trim();
  if (q.length < 2) return [];
  return foods.filter((f) => f.name_uz.toLowerCase().includes(q) || f.name_ru.toLowerCase().includes(q));
});
route("POST", "/food-logs", ({ body }) => {
  if (!premium() && st.food.filter((f) => f.logged_on === today()).length >= 3) throw new ApiError(402, "free_limit");
  const food = foods.find((f) => f.id === body.food_id)!;
  const portion = food.portions.find((p: Any) => p.key === body.portion_key) ?? food.portions[0];
  const grams = body.grams ?? portion.g * (body.qty ?? 1);
  const row = { id: uid(), food_id: food.id, meal: body.meal, grams, logged_on: today(), created_at: new Date().toISOString(), ...portionMacros(food, grams) };
  st.food.push(row);
  return row;
});
route("DELETE", "/food-logs/:id", ({ params }) => ((st.food = st.food.filter((f) => f.id !== params.id)), { ok: true }));
route("GET", "/nutrition/day", ({ query }) => nutritionDay(query.get("date") ?? today()));
route("POST", "/water", ({ body }) => (st.water.push({ ml: body.ml, logged_on: today() }), { ok: true }));
route("POST", "/metrics", ({ body }) => {
  const i = st.metrics.findIndex((x) => x.measured_on === today());
  const row = { ...(st.metrics[i] ?? {}), measured_on: today(), ...Object.fromEntries(Object.entries(body).filter(([, v]) => v != null && v !== "")) };
  if (i >= 0) st.metrics[i] = row;
  else st.metrics.push(row);
  if (body.weight_kg) saveProfile({ weight_kg: body.weight_kg });
  return row;
});
route("GET", "/progress", () => ({
  metrics: [...st.metrics].sort((a, b) => a.measured_on.localeCompare(b.measured_on)),
  workouts: st.workouts.filter((w) => w.finished_at),
  records: Object.values(st.prs).map((p: Any) => ({ ...p, exercises: exercises.find((e) => e.id === p.exercise_id) })),
  achievements: st.achievements.map((a) => ({ earned_at: a.earned_at, achievements: { id: a.id } })),
}));
route("GET", "/billing/plans", () => ({
  plans: [
    { id: "standard_month", tier: 1, period_days: 30, price_uzs: 39000, price_stars: 160 },
    { id: "standard_year", tier: 1, period_days: 365, price_uzs: 312000, price_stars: 1280 },
    { id: "premium_month", tier: 2, period_days: 30, price_uzs: 69000, price_stars: 280 },
    { id: "premium_year", tier: 2, period_days: 365, price_uzs: 552000, price_stars: 2250 },
    { id: "individual_month", tier: 3, period_days: 30, price_uzs: 149000, price_stars: 600 },
  ],
  premium: premium(), tier: premium() ? 2 : 0, premium_until: st.premiumUntil, trial_available: !st.trialUsed,
}));
route("POST", "/billing/trial", () => {
  if (st.trialUsed) throw new ApiError(409, "trial_already_used");
  st.trialUsed = true;
  st.premiumUntil = new Date(Date.now() + 3 * 864e5).toISOString();
  return { premium_until: st.premiumUntil };
});
route("POST", "/billing/stars-invoice", ({ body }) => {
  // Demo: no real payment, grant immediately.
  st.premiumUntil = new Date(Date.now() + (body.plan_id === "premium_year" ? 365 : 30) * 864e5).toISOString();
  return { link: "mock://paid" };
});
route("POST", "/promo/redeem", () => {
  throw new ApiError(404, "promo_invalid");
});
route("GET", "/squads/mine", () => st.squads);
route("POST", "/squads", ({ body }) => {
  const sq = { id: uid(), name: body.name, invite_code: uid().slice(0, 8), board: [{ user_id: st.user.id, first_name: st.user.first_name, xp: 0 }] };
  st.squads.push(sq);
  return { squad: sq, invite_link: `https://t.me/Spartafit_bot?start=sq_${sq.invite_code}` };
});
route("PATCH", "/ext/name", ({ body }) => (st.profile && (st.profile.display_name = body.display_name), { ok: true }));
route("POST", "/settings/notify", () => ({ ok: true }));

// ---------- analytics & owner admin panel (demo data) ----------
const fb: Any[] = [
  { id: 3, kind: "inconvenience", rating: 4, text: "Не нашёл, где поменять время напоминания", status: "new", created_at: new Date(Date.now() - 3600e3).toISOString(), users: { first_name: "Бахадыр", username: "bahadir" }, screen: "profile" },
  { id: 2, kind: "idea", rating: 5, text: "Добавьте программу для бега и растяжку после тренировки", status: "new", created_at: new Date(Date.now() - 86400e3).toISOString(), users: { first_name: "Нилуфар" }, screen: "profile" },
  { id: 1, kind: "bug", rating: 3, text: "Таймер отдыха иногда не вибрирует", status: "in_progress", created_at: new Date(Date.now() - 3 * 86400e3).toISOString(), users: { first_name: "Sardor" }, screen: "player" },
];
route("POST", "/events", () => ({ ok: true }));
const favs = new Set<string>();
route("GET", "/motivation/today", () => ({ quote: { id: 1, kind: "kick", text_uz: "Divan seni sevadi, lekin natija seni kutyapti. Tur! 🛋➡️💪", text_ru: "Диван тебя любит, но результат ждёт тебя. Вставай! 🛋➡️💪" } }));
route("PATCH", "/motivation", () => ({ ok: true }));
route("GET", "/rewards", () => {
  const A: [string, string, string, string, string, number, string, number][] = [
    ["streak_3", "Uchqun", "Искра", "fire", "streak", 3, "streak", 50], ["streak_7", "7 kun safda", "7 дней в строю", "fire", "streak", 7, "streak", 150],
    ["streak_30", "Sparta 30", "Спарта 30", "shield", "streak", 30, "streak", 600], ["first_workout", "Birinchi qadam", "Первый шаг", "helmet", "workouts", 1, "train", 50],
    ["workouts_10", "Jangchi", "Воин", "helmet", "workouts", 10, "train", 150], ["volume_10t", "10 tonna", "10 тонн", "weight", "volume", 10000, "train", 300],
    ["food_week", "Toʻgʻri ovqat", "Чистая неделя", "bowl", "food_days", 7, "food", 150], ["invite_1", "Birinchi safdosh", "Первый соратник", "spears", "invites", 1, "friends", 100],
    ["paid_1", "Tarafdor", "Сторонник", "star", "paid_months", 1, "loyal", 200],
  ];
  const m: Record<string, number> = { streak: st.stats.current_streak ?? 0, workouts: st.stats.workouts_total ?? 0, volume: Number(st.stats.volume_total_kg ?? 0), food_days: 0, invites: 0, paid_months: premium() ? 1 : 0 };
  return { tier: premium() ? 2 : 0, fresh: [], metrics: m, items: A.map(([id, uz, ru, icon, metric, goal, grp, xp]) => ({ id, title_uz: uz, title_ru: ru, desc_uz: uz, desc_ru: ru, icon, metric, goal, grp, xp,
    value: Math.min(m[metric] ?? 0, goal), earned_at: (m[metric] ?? 0) >= goal ? new Date().toISOString() : null, locked_tier: false })) };
});
route("GET", "/favorites", () => ({ items: [...favs].map((id) => exercises.find((x) => x.id === id)).filter(Boolean).map((e) => lock(e)), limit: premium() ? 30 : 5 }));
route("POST", "/favorites/toggle", ({ body }) => (favs.has(body.exercise_id) ? favs.delete(body.exercise_id) : favs.add(body.exercise_id), { favorite: favs.has(body.exercise_id) }));
route("GET", "/last-sets", () => ({ last: {} }));
route("GET", "/food-logs/recent", () => ({ items: [] }));
route("POST", "/food-logs/copy-yesterday", () => ({ copied: 0 }));
route("POST", "/client-error", () => ({ ok: true }));
route("POST", "/feedback", ({ body }) => (fb.unshift({ id: fb.length + 1, ...body, status: "new", created_at: new Date().toISOString(), users: { first_name: st.user.first_name } }), { ok: true }));
route("GET", "/admin/overview", ({ query }) => {
  const days = Number(query.get("days") ?? 7), k = Math.max(1, days / 7);
  const daily = Array.from({ length: Math.min(days, 60) }, (_, i) => {
    const d = new Date(Date.now() - (Math.min(days, 60) - 1 - i) * 86400e3);
    return { day: d.toISOString().slice(0, 10), new: 8 + ((i * 7) % 11), active: 40 + ((i * 13) % 25), paid: i % 3 };
  });
  return {
    days,
    totals: { users: 1248, onboarded: 1012, premium_now: 186, paid_ever: 241, active_1d: 214, active_7d: 538, active_30d: 811, inactive_14d: 397, blocked_bot: 64, avg_age: 26.4, male: 712, female: 300, lang_uz: 803, lang_ru: 445 },
    goals: { lose: 431, tone: 262, gain: 188, strength: 81, health: 50 },
    ages: { "<18": 54, "18-24": 368, "25-34": 412, "35-44": 139, "45+": 39 },
    period: { new_users: Math.round(84 * k), onboarded: Math.round(67 * k), workouts: Math.round(912 * k), trainers: Math.round(301 * k), food_logs: Math.round(1430 * k), paywall_views: Math.round(122 * k), trials: Math.round(31 * k), payments: Math.round(19 * k), revenue_stars: Math.round(3800 * k), revenue_uzs: 0, churned: Math.round(7 * k), feedback: Math.round(5 * k), errors: Math.round(2 * k) },
    daily,
    funnel: { started: Math.round(84 * k), onboarded: Math.round(67 * k), first_workout: Math.round(41 * k), paywall: Math.round(29 * k), paid: Math.round(9 * k) },
    sources: [
      { source: "ALISHER", channel: "reels", users: Math.round(31 * k), onboarded: Math.round(27 * k), active_7d: Math.round(22 * k), paid: Math.round(5 * k) },
      { source: "organic", channel: "—", users: Math.round(24 * k), onboarded: Math.round(17 * k), active_7d: Math.round(11 * k), paid: Math.round(2 * k) },
      { source: "MADINA", channel: "stories", users: Math.round(17 * k), onboarded: Math.round(13 * k), active_7d: Math.round(9 * k), paid: Math.round(2 * k) },
      { source: "referral", channel: "friend", users: Math.round(8 * k), onboarded: Math.round(7 * k), active_7d: Math.round(6 * k), paid: Math.round(1 * k) },
      { source: "own", channel: "gym", users: Math.round(4 * k), onboarded: Math.round(3 * k), active_7d: Math.round(2 * k), paid: 0 },
    ],
    trainers: [
      { id: "t1", kind: "blogger", is_active: true, name: "Алишер Каримов", code: "ALISHER", share_pct: 70, users: 412, active_7d: 233, premium_now: 71, revenue_stars: 14200, revenue_uzs: 0, churned: 9 },
      { id: "t2", kind: "trainer", is_active: true, name: "Мадина Юсупова", code: "MADINA", share_pct: 60, users: 268, active_7d: 120, premium_now: 38, revenue_stars: 7600, revenue_uzs: 0, churned: 6 },
      { id: "t3", kind: "gym", is_active: true, name: "Зал Lemonfit", code: "LEMONFIT", share_pct: 50, users: 57, active_7d: 19, premium_now: 4, revenue_stars: 800, revenue_uzs: 0, churned: 2 },
    ],
    feedback: { new: fb.filter((f) => f.status === "new").length, in_progress: 1 },
    churn: { price: 4, no_time: 3, payment_access: 1, other: 1 },
  };
});
route("GET", "/admin/users", ({ query }) => {
  const names = [["Бахадыр", "bahadir", "lose", 1996, "ALISHER", "trial"], ["Нилуфар", null, "tone", 2001, "MADINA", "active"], ["Sardor", "sardor_fit", "gain", 1999, null, null], ["Aziz", "aziz", "lose", 1999, "ALISHER", null], ["Камола", null, "health", 1990, null, null]];
  const filter = query.get("filter");
  return { users: names.map(([n, u, g, y, src, pr], i) => ({
    id: "mu" + i, tg_id: 100 + i, first_name: n, username: u, lang: i % 2 ? "ru" : "uz", created_at: new Date(Date.now() - (i + 2) * 5 * 86400e3).toISOString(),
    last_seen_at: new Date(Date.now() - i * i * 3 * 86400e3 - 3600e3).toISOString(), blocked_bot: false, first_source: src, first_channel: src ? "reels" : null,
    partners: src ? { name: src === "ALISHER" ? "Алишер Каримов" : "Мадина Юсупова", code: src } : null,
    profiles: { goal: g, birth_year: y, onboarding_done_at: i === 4 ? null : "x" }, premium: pr,
  })).filter((r) => filter === "premium" ? r.premium : filter === "free" ? !r.premium : true) };
});
route("GET", "/admin/users/:id", () => ({
  user: { id: "mu0", tg_id: 100, first_name: "Бахадыр", username: "bahadir", lang: "ru", created_at: new Date(Date.now() - 10 * 86400e3).toISOString(), last_seen_at: new Date().toISOString(), first_source: "ALISHER", first_channel: "reels", partners: { name: "Алишер Каримов", code: "ALISHER" }, profiles: { sex: "male", birth_year: 1996, goal: "lose", weight_kg: 88, height_cm: 178, days_per_week: 3 } },
  subscriptions: [{ id: "s1", status: "trial", provider: "promo", current_period_end: new Date(Date.now() + 2 * 86400e3).toISOString() }],
  payments: [], workouts: 6, churn: [], feedback: [fb[0]],
  events: ["paywall_view", "workout_done", "food_log", "workout_start", "app_open", "onboarding_done", "signup"].map((kind, i) => ({ kind, created_at: new Date(Date.now() - i * 7200e3).toISOString() })),
}));
route("GET", "/admin/feedback", ({ query }) => ({ items: fb.filter((f) => !query.get("status") || query.get("status") === "all" || f.status === query.get("status")) }));
route("PATCH", "/admin/feedback/:id", ({ params, body }) => (fb.forEach((f) => String(f.id) === params.id && (f.status = body.status)), { ok: true }));
route("GET", "/admin/churn", () => ({ items: [
  { id: 1, reason: "price", comment: "Пока дорого, вернусь после зарплаты", was_trial: true, created_at: new Date(Date.now() - 86400e3).toISOString(), users: { first_name: "Jasur" } },
  { id: 2, reason: "no_time", comment: null, was_trial: false, created_at: new Date(Date.now() - 2 * 86400e3).toISOString(), users: { first_name: "Камола" }, partners: { name: "Мадина Юсупова" } },
  { id: 3, reason: "payment_access", comment: "Не получилось оплатить звёздами", was_trial: true, created_at: new Date(Date.now() - 4 * 86400e3).toISOString(), users: { first_name: "Otabek" } },
] }));
route("GET", "/admin/errors", () => ({ items: [] }));
route("POST", "/admin/trainers", ({ body }) => ({ partner: body, links: ["reels", "stories", "bio", "gym"].map((ch) => ({ channel: ch, url: `https://t.me/Spartafit_bot?start=tr_${String(body.code).toUpperCase()}_${ch}` })) }));
route("GET", "/admin/partners/:id", () => ({
  partner: { id: "t1", name: "Алишер Каримов", code: "ALISHER", kind: "blogger", tier: "big_blogger", share_pct: 70, is_active: true, instagram: "@alisher_fit", created_at: new Date(Date.now() - 40 * 86400e3).toISOString() },
  totals: { users: 412, onboarded: 371, active_7d: 233, inactive_14d: 96, blocked: 12, premium_now: 71, paid_ever: 88, new_period: 143, workouts_period: 2210 },
  money: { stars: 14200, uzs: 0, stars_period: 5200, uzs_period: 0, trainer_share_stars: 9940, trainer_share_uzs: 0, payments: 96 },
  plans: { premium_month: 81, premium_year: 15 },
  channels: [{ channel: "reels", users: 301, active_7d: 180, paid: 66 }, { channel: "stories", users: 87, active_7d: 41, paid: 17 }, { channel: "bio", users: 24, active_7d: 12, paid: 5 }],
  churn: { price: 4, no_time: 3, trainer: 1 },
  feedback: [{ id: 9, kind: "trainer", rating: 5, text: "Алишер — лучший, программы огонь", status: "new", created_at: new Date().toISOString() }],
  daily: Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.now() - (29 - i) * 86400e3).toISOString().slice(0, 10), new: 2 + ((i * 5) % 9) })),
  links: ["reels", "stories", "bio", "gym"].map((ch) => ({ channel: ch, url: `https://t.me/Spartafit_bot?start=tr_ALISHER_${ch}` })),
}));
route("PATCH", "/admin/partners/:id", () => ({ ok: true }));
route("POST", "/admin/partners/:id/invite", () => ({ url: "https://t.me/Spartafit_bot?start=pc_demo" }));
route("GET", "/partner/overview", (a) => R.find((r) => r[0] === "GET" && r[1].test("/admin/partners/t1"))![3]({ ...a, params: { id: "t1" } }));
route("GET", "/partner/clients", () => ({ clients: ["Бахадыр", "Нилуфар", "Sardor", "Jasur", "Камола"].map((n, i) => ({
  id: "c" + i, first_name: n, created_at: new Date(Date.now() - (i + 3) * 86400e3).toISOString(), last_seen_at: new Date(Date.now() - i * i * 2 * 86400e3).toISOString(),
  channel: i % 2 ? "stories" : "reels", goal: ["lose", "tone", "gain", "lose", "health"][i], onboarded: i !== 4, premium: i < 2 ? "active" : null, workouts_30d: 12 - i * 3 > 0 ? 12 - i * 3 : 0,
})) }));
route("POST", "/admin/users/:id/message", () => ({ ok: true }));
route("POST", "/admin/grant", () => ({ premium_until: new Date(Date.now() + 30 * 86400e3).toISOString() }));

// --- Trainers & VIP (demo)
const now = () => new Date().toISOString();
const coachMsgs: Any[] = [
  { id: 1, sender: "coach", text: "Здравствуйте! Я Алишер, Ваш тренер. Какая у Вас цель и сколько дней в неделю готовы заниматься?", created_at: new Date(Date.now() - 864e5).toISOString(), read_at: now() },
  { id: 2, sender: "client", text: "Хочу сбросить 6 кг к лету, могу 3 раза в неделю", created_at: new Date(Date.now() - 8e7).toISOString(), read_at: now() },
  { id: 3, sender: "coach", text: "Отлично. Добавил программу на 3 дня и план питания — загляните во вкладку «План».", created_at: new Date(Date.now() - 36e5).toISOString(), read_at: null },
];
const coachPlans: Any[] = [
  { id: "p1", kind: "program", title: "Похудение — неделя 1", body: { days: [{ title: "День 1 · Ноги", items: [{ exercise_id: "x", sets: 3, reps: 12, rest_sec: 60 }, { exercise_id: "x", sets: 3, reps: 15, rest_sec: 45 }] }, { title: "День 2 · Верх", items: [{ exercise_id: "x", sets: 4, reps: 10, rest_sec: 60 }] }] }, created_at: now() },
  { id: "p2", kind: "diet", title: "План питания", body: { kcal: 1850, protein_g: 140, fat_g: 60, carbs_g: 180, notes: "Завтрак: овсянка 60 г + 2 яйца\nОбед: рис 100 г + курица 150 г + овощи\nУжин: творог 200 г" }, created_at: now() },
  { id: "p3", kind: "task", title: "Задание", body: { text: "8 000 шагов каждый день" }, due_on: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), done_at: null, created_at: now() },
];
const COACH = { id: "t1", name: "Алишер Каримов", city: "Ташкент", specialization: ["Похудение", "Сила"], bio: "8 лет в фитнесе, КМС по пауэрлифтингу." };
route("GET", "/coach", () => ({ vip: true, coach: COACH, unread: 1, plans: coachPlans }));
route("GET", "/coach/messages", () => ({ items: coachMsgs }));
route("POST", "/coach/messages", ({ body }: Any) => { const m = { id: Date.now(), sender: "client", text: body.text, created_at: now(), read_at: null }; coachMsgs.push(m); return m; });
route("POST", "/coach/plans/:id/done", ({ params }: Any) => { const p = coachPlans.find((x) => x.id === params.id); if (p) p.done_at = p.done_at ? null : now(); return { ok: true }; });
route("GET", "/partner/coach-profile", () => ({ ...COACH, kind: "trainer", accepts_vip: true, vip_capacity: 15, load: 2 }));
route("PATCH", "/partner/coach-profile", () => ({ ok: true }));
route("GET", "/partner/vip", () => ({ capacity: 15, items: [
  { client_id: "c0", name: "Бахадыр", profile: { goal: "lose", weight_kg: 92 }, stats: { current_streak: 5, workouts_total: 14 }, unread: 2 },
  { client_id: "c1", name: "Нилуфар", profile: { goal: "tone", weight_kg: 61 }, stats: { current_streak: 2, workouts_total: 6 }, unread: 0 },
] }));
route("GET", "/partner/vip/:cid", () => ({ name: "Бахадыр", profile: { sex: "male", birth_year: 1994, height_cm: 180, weight_kg: 92, target_weight_kg: 84, goal: "lose", level: "beginner", days_per_week: 3, place: "gym", kcal_target: 2100, protein_g: 150, fat_g: 70, carbs_g: 210, health_flags: [] },
  stats: { current_streak: 5, workouts_total: 14, last_active_on: now().slice(0, 10) }, workouts: [{ id: "w1", title: "Ноги", finished_at: now(), duration_sec: 3100 }],
  metrics: [{ measured_on: now().slice(0, 10), weight_kg: 92, waist_cm: 98 }], plans: coachPlans, food_week: [{ day: now().slice(0, 10), kcal: 2240 }], messages: coachMsgs }));
route("POST", "/partner/vip/:cid/messages", ({ body }: Any) => ({ id: Date.now(), sender: "coach", text: body.text, created_at: now(), read_at: null }));
route("POST", "/partner/vip/:cid/plans", () => ({ ok: true }));
route("GET", "/admin/coaches", () => ({ items: [{ ...COACH, accepts_vip: true, vip_capacity: 15, is_active: true, linked: true, load: 2 }] }));
route("GET", "/admin/users/:id/coach", () => ({ coach: { id: "t1", name: COACH.name, source: "own", since: now() } }));
route("POST", "/admin/users/:id/coach", () => ({ ok: true }));
route("GET", "/admin/vip", () => ({
  assignments: [
    { id: "a1", client_id: "c0", client: "Бахадыр", coach: COACH.name, source: "own", since: new Date(Date.now() - 9 * 864e5).toISOString(), unread: 0, oldest: null, last: new Date(Date.now() - 2 * 36e5).toISOString(), total: 34, plans: 3 },
    { id: "a2", client_id: "c1", client: "Нилуфар", coach: COACH.name, source: "chosen", since: new Date(Date.now() - 3 * 864e5).toISOString(), unread: 2, oldest: new Date(Date.now() - 14 * 36e5).toISOString(), last: new Date(Date.now() - 14 * 36e5).toISOString(), total: 8, plans: 1 },
  ],
  no_coach: [{ id: "c3", name: "Jasur" }],
}));
route("GET", "/admin/backups", () => ({ items: [0, 1, 2].map((i) => { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); return { name: d + ".json.gz", size: 48200 - i * 900, created_at: d }; }) }));
route("POST", "/admin/backups/run", () => ({ file: "x", rows: 412, bytes: 48000 }));
route("POST", "/partner/coach-photo", () => ({ photo_url: null }));

export async function mockApi(method: string, path: string, body: unknown) {
  await new Promise((r) => setTimeout(r, 120));
  const url = new URL(path, "http://x");
  for (const [m, re, keys, h] of R) {
    if (m !== method) continue;
    const match = re.exec(url.pathname);
    if (!match) continue;
    const params = Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(match[i + 1])]));
    const res = h({ body: body ?? {}, params, query: url.searchParams });
    if (method !== "GET") persist();
    return JSON.parse(JSON.stringify(res));
  }
  throw new ApiError(404, "not_found");
}
