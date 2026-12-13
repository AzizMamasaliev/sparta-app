// Free-text understanding for the bot: Uzbek (Latin and Cyrillic) and Russian.
// "Эркак, 27 йош, 182 см, 75 кг, озгина озиш, бошлангич, уйда" → profile fields.

const CYR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "ʼ",
  ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "oʻ", қ: "q", ғ: "gʻ", ҳ: "h",
};

/** Uzbek Cyrillic → Uzbek Latin (lowercase). Russian text stays readable for keyword matching. */
export function translit(s: string): string {
  return s.toLowerCase().replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c);
}

/** Normalises any apostrophe variant to ʻ and lowercases; also returns a Latin transliteration. */
export function norm(s: string) {
  const low = s.toLowerCase().replace(/[‘’'`ʼ]/g, "ʻ");
  return { low, lat: translit(low).replace(/[‘’'`ʼ]/g, "ʻ") };
}

/** Uzbek-specific letters or very common Uzbek words → the user writes in Uzbek. */
export function looksUzbek(s: string): boolean {
  if (/[ўқғҳ]/i.test(s)) return true;
  const { lat } = norm(s);
  return /\b(yosh|erkak|ayol|boʻy|vazn|ozish|ozgina|uyda|zalda|salom|assalomu|qanday|kerak|menga|boshlang|mashq|ovqat|nima|qilish)/.test(lat);
}

export type Parsed = {
  sex?: "male" | "female"; age?: number; height_cm?: number; weight_kg?: number;
  goal?: "lose" | "gain" | "tone" | "health" | "strength";
  level?: "beginner" | "intermediate" | "advanced";
  place?: "home" | "gym" | "outdoor";
  days_per_week?: number;
};

const has = (txt: string, re: RegExp) => re.test(txt);

export function parseProfile(text: string): Parsed {
  const L = norm(text).lat; // everything (Uzbek Latin/Cyrillic, Russian) is matched in Latin form
  const p: Parsed = {};
  const num = (re: RegExp) => {
    const m = L.match(re);
    return m ? Number(m[1].replace(",", ".")) : undefined;
  };

  if (has(L, /\b(erkak|mujchin|muj\b|paren|yigit|male)/)) p.sex = "male";
  else if (has(L, /\b(ayol|qiz\b|jenshin|jen\b|devushk|female)/)) p.sex = "female";

  p.age = num(/(\d{2})\s*-?\s*(?:yosh|yoshda|let|god|goda)\b/);
  p.height_cm = num(/(\d{3})\s*(?:sm|cm)\b/) ?? num(/(?:boʻy|boy|rost)\D{0,5}(\d{3})/);
  p.weight_kg = num(/(\d{2,3}(?:[.,]\d)?)\s*(?:kg|kilo)/) ?? num(/(?:vazn|ves)\D{0,5}(\d{2,3}(?:[.,]\d)?)/);

  // Bare numbers ("27, 182, 75") → age / height / weight by plausible ranges
  const used = new Set([p.age, p.height_cm, p.weight_kg]);
  for (const m of L.matchAll(/(?<![\d.,])(\d{2,3}(?:[.,]\d)?)(?![\d])/g)) {
    const n = Number(m[1].replace(",", "."));
    if (used.has(n)) continue;
    if (p.height_cm === undefined && n >= 140 && n <= 220) p.height_cm = n;
    else if (p.age === undefined && n >= 12 && n <= 80) p.age = n;
    else if (p.weight_kg === undefined && n >= 35 && n <= 200) p.weight_kg = n;
    else continue;
    used.add(n);
  }

  if (has(L, /(ozish|ozg|ozay|yogʻ|yog[ʻ]?lar|erit|poxud|sbros|jir\b|jira|sushk|lose)/)) p.goal = "lose";
  else if (has(L, /(massa|semir|nabra|nabor|gain)/)) p.goal = "gain";
  else if (has(L, /(kuch|\bsil[aeuy]|strength)/)) p.goal = "strength";
  else if (has(L, /(qomat|tonus|tarang|relef|podtyan|figur)/)) p.goal = "tone";
  else if (has(L, /(sogʻlom|soglom|salomat|zdorov|health)/)) p.goal = "health";

  if (has(L, /(boshlang|yangi bosh|novich|nachina|beginner)/)) p.level = "beginner";
  else if (has(L, /(oʻrta|orta\b|sredn|intermediate)/)) p.level = "intermediate";
  else if (has(L, /(tajriba|opit|prodvin|advanced)/)) p.level = "advanced";

  if (has(L, /(\buyda\b|\buy\b|\bdom\b|\bdoma\b|\bhome\b)/)) p.place = "home";
  else if (has(L, /(\bzal|gym|fitnes)/)) p.place = "gym";
  else if (has(L, /(hovli|turnik|\bdvor|ulits|ploshad|outdoor)/)) p.place = "outdoor";

  const d = num(/\b([1-7])\s*(?:kun|marta|raz|dn|den)/);
  if (d) p.days_per_week = d;
  return p;
}

/** Enough to calculate a plan. */
export const isComplete = (p: Parsed) => !!(p.sex && p.age && p.height_cm && p.weight_kg);
