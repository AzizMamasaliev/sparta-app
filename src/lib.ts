import type { PlayerItem } from "./store";

const LOADED = ["barbell", "dumbbells", "cable", "machine", "kettlebell"];
/** True when the exercise needs no external weight (equipment: none, pull-up bar, dip bars, bench, mat, bands). */
export const isBodyweight = (equipment?: string[] | null) => !(equipment ?? []).some((e) => LOADED.includes(e));
import type { Key } from "./i18n";

/** Program day (API shape) → items for the workout player. */
export function dayToItems(day: any): PlayerItem[] {
  return [...(day?.program_day_exercises ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((x) => ({
      exercise_id: x.exercises.id,
      slug: x.exercises.slug,
      name_uz: x.exercises.name_uz,
      name_ru: x.exercises.name_ru,
      primary_muscle: x.exercises.primary_muscle,
      unit: x.duration_sec ? "time" : "reps",
      sets: x.sets,
      reps_min: x.reps_min,
      reps_max: x.reps_max,
      duration_sec: x.duration_sec,
      rest_sec: x.rest_sec,
      bodyweight: isBodyweight(x.exercises.equipment),
    }));
}

/** Favorite exercises → a quick workout: 3 sets each. */
export function favToItems(list: any[]): PlayerItem[] {
  return list.filter((e) => !e.locked).map((e) => ({
    exercise_id: e.id, slug: e.slug, name_uz: e.name_uz, name_ru: e.name_ru, primary_muscle: e.primary_muscle, unit: e.unit,
    sets: 3, reps_min: e.unit === "time" ? null : 10, reps_max: e.unit === "time" ? null : 12, duration_sec: e.unit === "time" ? 30 : null, rest_sec: 60, bodyweight: isBodyweight(e.equipment),
  }));
}

export function dose(x: { sets: number; reps_min: number | null; reps_max: number | null; duration_sec: number | null }, t: (k: Key) => string) {
  const per = x.duration_sec ? `${x.duration_sec} ${t("sec")}` : x.reps_min === x.reps_max ? `${x.reps_min}` : `${x.reps_min}–${x.reps_max}`;
  return `${x.sets} × ${per}`;
}

export const RANKS = ["recruit", "warrior", "veteran", "champion", "legend"] as const;
export const RANK_XP = [0, 800, 3000, 8000, 20000];
export function rankInfo(xp: number) {
  let i = 0;
  while (i < 4 && xp >= RANK_XP[i + 1]) i++;
  const next = RANK_XP[i + 1] ?? RANK_XP[4];
  return { idx: i, key: `rank_${i}` as Key, from: RANK_XP[i], next, pct: i === 4 ? 1 : (xp - RANK_XP[i]) / (next - RANK_XP[i]) };
}

export const MUSCLE_EMOJI: Record<string, string> = {
  chest: "🛡", back: "🦅", shoulders: "⛰", biceps: "💪", triceps: "🔱", forearms: "✊", traps: "🔺",
  abs: "🧱", obliques: "🌀", glutes: "🍑", quads: "🦵", hamstrings: "🏹", calves: "⚡",
};

/** Name shown in the app: user-chosen display name, else Telegram first name. */
export const displayName = (me: any) => me?.profile?.display_name || me?.user?.first_name || "";
