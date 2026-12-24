// SPARTA Telegram bot webhook.
// Setup: open GET /functions/v1/bot?setup=1 once — it registers the webhook (secret derived
// from the bot token), commands and descriptions. Safe to call repeatedly.
import { db, type Lang, must, upsertTgUser, type UserRow } from "../_shared/db.ts";
import { fmtDate, t } from "../_shared/i18n.ts";
import { botToken, miniAppUrl, openAppButton, tg, TgApiError, webhookSecret } from "../_shared/telegram.ts";
import { calcTargets } from "../_shared/nutrition.ts";
import { isComplete, looksUzbek, parseProfile, type Parsed } from "../_shared/parse.ts";
import { logError, track } from "../_shared/track.ts";
import { adminChatIds, buildDigest, CHURN_LABELS, churnText, errorsText, feedbackText, sourcesText, statsText } from "../_shared/admin.ts";
import { activatePayment, createStarsInvoiceLink, getPlan, parsePayload, refundPayment } from "../_shared/billing.ts";

// deno-lint-ignore no-explicit-any
type Update = any;

async function send(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  try {
    await tg("sendMessage", { chat_id: chatId, text, ...extra });
  } catch (e) {
    if (e instanceof TgApiError && e.code === 403) {
      await db().from("users").update({ blocked_bot: true, blocked_at: new Date().toISOString() }).eq("tg_id", chatId).eq("blocked_bot", false);
    } else throw e;
  }
}

function isAdminId(tgId: number): boolean {
  return (Deno.env.get("ADMIN_TG_IDS") ?? "").split(",").map((s) => s.trim()).includes(String(tgId));
}

/** Main menu: Mini App button (when deployed) + about / plans / language. */
async function mainMenu(lang: Lang, startapp?: string) {
  const app = await openAppButton(t("open_app", lang), startapp);
  const rows: unknown[][] = app ? [...app.inline_keyboard] : [];
  rows.push([{ text: t("btn_about", lang), callback_data: "about" }, { text: t("btn_plans", lang), callback_data: "plans" }]);
  rows.push([{ text: t("btn_lang", lang), callback_data: "langmenu" }]);
  return { inline_keyboard: rows };
}

// ---------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------
async function onStart(msg: Update, param: string | undefined) {
  const { user, isNew } = await upsertTgUser(msg.from, param);
  if (!isNew) await track(user, "bot_start", { start: param ?? null });
  if (param === "partner") return onPartnerStart(msg, user); // "Стать партнёром" button on the website
  if (param?.startsWith("pc_")) {
    // One-time invite: link this Telegram account to a partner record (trainer cabinet)
    const p = (await db().from("partners").update({ user_id: user.id, invite_token: null, linked_at: new Date().toISOString() })
      .eq("invite_token", param.slice(3)).select("name").maybeSingle()).data;
    const ru = user.lang === "ru";
    await send(msg.chat.id, p
      ? (ru ? `✅ ${p.name}, Вы подключены как партнёр SPARTA.\nОткройте приложение → Профиль → «Кабинет партнёра»: там Ваши клиенты, статистика и доход.`
        : `✅ ${p.name}, siz SPARTA hamkori sifatida ulandingiz.\nIlovani oching → Profil → «Hamkor kabineti»: mijozlaringiz, statistika va daromad.`)
      : (ru ? "Ссылка уже использована или устарела. Попросите новую у команды SPARTA." : "Havola eskirgan. SPARTA jamoasidan yangisini soʻrang."),
      { reply_markup: await openAppButton(t("open_app", user.lang)) });
    return;
  }
  let startapp: string | undefined;
  if (param?.startsWith("sq_")) {
    // Join squad right away, then open the squad screen
    const squad = (await db().from("squads").select("id").eq("invite_code", param.slice(3)).maybeSingle()).data;
    if (squad) {
      await db().from("squad_members").upsert({ squad_id: squad.id, user_id: user.id }, { onConflict: "squad_id,user_id" });
      startapp = `squad_${squad.id}`;
    }
  }
  await send(msg.chat.id, t("welcome", user.lang, { name: msg.from.first_name ?? "" }), {
    reply_markup: await mainMenu(user.lang, startapp),
  });
}

async function onPremium(msg: Update, user: UserRow) {
  const plans = must(await db().from("subscription_plans").select("id").eq("is_active", true).order("sort"), "plans") as Array<
    { id: string }
  >;
  const rows = [];
  for (const p of plans) {
    const plan = await getPlan(p.id);
    const link = await createStarsInvoiceLink(user, plan.id);
    const title = user.lang === "ru" ? plan.title_ru : plan.title_uz;
    rows.push([{ text: `${title} — ⭐ ${plan.price_stars}`, url: link }]);
  }
  const site = Deno.env.get("PAY_SITE_URL");
  if (site) {
    rows.push([{
      text: user.lang === "ru" ? "Оплатить картой Uzcard / Humo" : "Uzcard / Humo karta bilan toʻlash",
      url: `${site}?u=${user.ref_code}`,
    }]);
  }
  await send(msg.chat.id, t("premium_intro", user.lang), { reply_markup: { inline_keyboard: rows } });
}

async function onLang(msg: Update, lang: Lang) {
  await send(msg.chat.id, t("choose_lang", lang), {
    reply_markup: {
      inline_keyboard: [[{ text: "🇺🇿 Oʻzbekcha", callback_data: "lang:uz" }, { text: "🇷🇺 Русский", callback_data: "lang:ru" }]],
    },
  });
}

/** In a group: /link <squad_invite_code> — bot will post weekly squad results here. */
async function onLinkGroup(msg: Update, code: string | undefined, user: UserRow) {
  const squad = code ? (await db().from("squads").select("*").eq("invite_code", code.replace(/^sq_/, "")).maybeSingle()).data : null;
  if (!squad) return send(msg.chat.id, t("squad_not_found", user.lang));
  if (squad.owner_id !== user.id) return send(msg.chat.id, t("not_allowed", user.lang));
  await db().from("squads").update({ tg_chat_id: msg.chat.id }).eq("id", squad.id);
  await send(msg.chat.id, t("squad_linked", user.lang, { squad: squad.name }));
}

const ADMIN_HELP = "Команды владельца:\n/stats [дней] — общая статистика (по умолчанию 7)\n/today — утренняя сводка\n/sources [дней] — источники и тренеры\n/feedback — новые отзывы\n/done <номер> — отметить отзыв обработанным\n/cancels — почему уходят\n/errors — последние ошибки\n/trainer КОД Имя [доля%] — добавить тренера и получить его ссылки\n/grant <tg_id> <дней> — выдать Premium\n/refund <tg_id> <charge_id> — возврат Stars";

async function onAdmin(msg: Update, cmd: string, args: string[], user: UserRow) {
  if (!isAdminId(msg.from.id) && !user.is_admin) return;
  const sb = db();
  const days = Math.min(365, Math.max(1, Number(args[0]) || 7));
  if (cmd === "/admin") return send(msg.chat.id, ADMIN_HELP);
  if (cmd === "/stats") return send(msg.chat.id, await statsText(days));
  if (cmd === "/today") return send(msg.chat.id, await buildDigest());
  if (cmd === "/sources") return send(msg.chat.id, await sourcesText(Number(args[0]) || 30));
  if (cmd === "/feedback") return send(msg.chat.id, await feedbackText());
  if (cmd === "/cancels") return send(msg.chat.id, await churnText());
  if (cmd === "/errors") return send(msg.chat.id, await errorsText());
  if (cmd === "/done" && args[0]) {
    await sb.from("feedback").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", Number(args[0]));
    await sb.from("admin_audit").insert({ admin_id: user.id, action: "feedback_done", target: args[0] });
    return send(msg.chat.id, `Отзыв #${args[0]} отмечен как обработанный ✅`);
  }
  if (cmd === "/trainer") {
    const code = (args[0] ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
    const last = args[args.length - 1] ?? "";
    const shareGiven = args.length > 2 && /^\d{1,3}%?$/.test(last);
    const share = shareGiven ? Math.min(100, Number(last.replace("%", ""))) : 50;
    const name = args.slice(1, shareGiven ? -1 : undefined).join(" ").slice(0, 80);
    if (code.length < 3 || !name) return send(msg.chat.id, "Формат: /trainer КОД Имя [доля%]\nНапример: /trainer ALISHER Алишер Каримов 60");
    const ins = await sb.from("partners").insert({ name, code, share_pct: share, commission_pct: share, kind: "trainer" }).select("id").single();
    if (ins.error) return send(msg.chat.id, ins.error.code === "23505" ? "Такой код уже занят" : "Ошибка: " + ins.error.message);
    await sb.from("admin_audit").insert({ admin_id: user.id, action: "trainer_create", target: code, details: { name, share } });
    const bot = Deno.env.get("BOT_USERNAME") ?? "Spartafit_bot";
    const links = ["reels", "stories", "bio", "gym"].map((ch) => `${ch}: https://t.me/${bot}?start=tr_${code}_${ch}`).join("\n");
    return send(msg.chat.id, `✅ Тренер ${name} (${code}), доля ${share}%\n\nСсылки с учётом источника:\n${links}`);
  }
  if (cmd === "/grant" && args.length === 2) {
    const target = (await sb.from("users").select("id").eq("tg_id", Number(args[0])).maybeSingle()).data;
    if (!target) return send(msg.chat.id, "user not found");
    const until = (await sb.rpc("grant_premium", {
      p_user: target.id,
      p_plan: null,
      p_provider: "manual",
      p_days: Number(args[1]),
      p_ref: `admin:${msg.from.id}:${Date.now()}`,
      p_period_end: null,
    })).data;
    await sb.from("admin_audit").insert({
      admin_id: user.id,
      action: "grant_premium",
      target: args[0],
      details: { days: Number(args[1]) },
    });
    return send(msg.chat.id, `ok, premium until ${until}`);
  }
  if (cmd === "/refund" && args.length === 2) {
    await tg("refundStarPayment", { user_id: Number(args[0]), telegram_payment_charge_id: args[1] });
    await refundPayment(args[1]);
    await sb.from("admin_audit").insert({ admin_id: user.id, action: "refund", target: args[0], details: { charge: args[1] } });
    return send(msg.chat.id, "refunded");
  }
}

// ---------------------------------------------------------------------
// Payments (Telegram Stars)
// ---------------------------------------------------------------------
async function onPreCheckout(q: Update) {
  const p = parsePayload(q.invoice_payload ?? "");
  let ok = false;
  if (p && q.currency === "XTR") {
    try {
      const plan = await getPlan(p.planId);
      const user = (await db().from("users").select("tg_id").eq("id", p.userId).maybeSingle()).data;
      ok = plan.price_stars === q.total_amount && user?.tg_id === q.from.id;
    } catch {
      ok = false;
    }
  }
  if (!ok) {
    await track(p ? { id: p.userId } : null, "payment_fail", { stage: "pre_checkout", amount: q.total_amount, currency: q.currency });
    await logError("bot", "pre_checkout rejected", { code: "pre_checkout", props: { payload: q.invoice_payload, amount: q.total_amount } });
  }
  await tg(
    "answerPreCheckoutQuery",
    ok
      ? { pre_checkout_query_id: q.id, ok: true }
      : { pre_checkout_query_id: q.id, ok: false, error_message: "Payment check failed / Toʻlov tekshiruvi oʻtmadi" },
  );
}

async function onSuccessfulPayment(msg: Update) {
  const sp = msg.successful_payment;
  const p = parsePayload(sp.invoice_payload ?? "");
  if (!p) return;
  const periodEnd = sp.subscription_expiration_date ? new Date(sp.subscription_expiration_date * 1000).toISOString() : null;
  const until = await activatePayment({
    userId: p.userId,
    planId: p.planId,
    provider: "stars",
    amount: sp.total_amount,
    currency: "XTR",
    txId: sp.telegram_payment_charge_id,
    periodEnd,
    payload: { is_recurring: !!sp.is_recurring, is_first_recurring: !!sp.is_first_recurring },
  });
  if (!until) return; // duplicate delivery
  const user = (await db().from("users").select("lang").eq("id", p.userId).single()).data!;
  await send(msg.chat.id, t("paid_ok", user.lang as Lang, { until: fmtDate(until, user.lang as Lang) }), {
    reply_markup: await openAppButton(t("open_app", user.lang as Lang)),
  });
}

async function onRefunded(msg: Update) {
  const userId = await refundPayment(msg.refunded_payment.telegram_payment_charge_id);
  if (!userId) return;
  const user = (await db().from("users").select("lang").eq("id", userId).single()).data!;
  await send(msg.chat.id, t("refunded", user.lang as Lang));
}

// ---------------------------------------------------------------------
// Churn survey answers (buttons sent by cron when a subscription ends)
// ---------------------------------------------------------------------
async function onChurnAnswer(q: Update) {
  const [, reason, ref] = String(q.data).split(":");
  const inactive = ref === "inactive";
  const subId = inactive ? null : ref;
  await tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
  if (!CHURN_LABELS[reason]) return;
  const { user } = await upsertTgUser(q.from);
  const sb = db();
  const already = (await sb.from("churn_reasons").select("id", { count: "exact", head: true }).eq("user_id", user.id)
    .gt("created_at", new Date(Date.now() - 86400_000).toISOString())).count ?? 0;
  if (already === 0) {
    const sub = subId ? (await sb.from("subscriptions").select("id, provider").eq("id", subId).eq("user_id", user.id).maybeSingle()).data : null;
    await sb.from("churn_reasons").insert({
      user_id: user.id,
      partner_id: user.partner_id,
      subscription_id: sub?.id ?? null,
      was_trial: sub?.provider === "promo",
      context: inactive ? "inactive" : sub?.provider === "promo" ? "trial" : "subscription",
      reason,
    });
    await track(user, "churn_answer", { reason });
  }
  await tg("editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } })
    .catch(() => {});
  // Ask for a few words on every answer: the comment is the most valuable part
  await send(q.message.chat.id, t("churn_ask_comment", user.lang));
}

/** If the user was just asked "why did you leave?", their next text is the answer. */
async function saveChurnComment(user: UserRow, text: string): Promise<boolean> {
  const sb = db();
  const last = (await sb.from("churn_reasons").select("id, comment").eq("user_id", user.id)
    .gt("created_at", new Date(Date.now() - 24 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
  if (!last || last.comment) return false;
  await sb.from("churn_reasons").update({ comment: text.slice(0, 2000) }).eq("id", last.id);
  return true;
}

// ---------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// Questionnaire in free text (Uzbek Latin / Cyrillic, Russian) → account + plan
// ---------------------------------------------------------------------
const GOAL_TXT: Record<string, [string, string]> = {
  lose: ["Ozish", "Похудеть"], gain: ["Massa olish", "Набрать массу"], tone: ["Qomatni chiroyli qilish", "Подтянуть тело"],
  strength: ["Kuchliroq boʻlish", "Стать сильнее"], health: ["Sogʻlom boʻlish", "Здоровье и энергия"],
};
const NOTE_TXT: Record<string, [string, string]> = {
  "note.underweight_no_deficit": ["⚠️ Vazn kam — kaloriya kamaytirilmaydi.", "⚠️ Вес ниже нормы — дефицит калорий не применяем."],
  "note.minor_soft_limits": ["ℹ️ 18 yoshgacha — yumshoq meʼyorlar.", "ℹ️ До 18 лет — мягкие нормы."],
  "note.kcal_floor_applied": ["ℹ️ Kaloriya xavfsiz minimumdan past emas.", "ℹ️ Калории не ниже безопасного минимума."],
};

async function onFreeText(msg: Update, user: UserRow) {
  const text: string = msg.text;
  if (await saveChurnComment(user, text)) return send(msg.chat.id, t("churn_thanks", user.lang));
  const lang: Lang = /[а-яё]/i.test(text) && !looksUzbek(text) ? "ru" : looksUzbek(text) ? "uz" : user.lang;
  if (lang !== user.lang) await db().from("users").update({ lang }).eq("id", user.id);
  const p = parseProfile(text);
  const i = lang === "uz" ? 0 : 1;
  const filled = Object.keys(p).length;

  if (!isComplete(p)) {
    if (filled === 0) return send(msg.chat.id, t("form_hint", lang), { reply_markup: await mainMenu(lang) });
    const labels: [keyof Parsed, string, string][] = [["sex", "jins (erkak/ayol)", "пол"], ["age", "yosh", "возраст"], ["height_cm", "boʻy (sm)", "рост (см)"], ["weight_kg", "vazn (kg)", "вес (кг)"]];
    const missing = labels.filter(([k]) => !p[k]).map((l) => l[i + 1]).join(", ");
    const got = [p.sex && (p.sex === "male" ? ["erkak", "мужчина"][i] : ["ayol", "женщина"][i]), p.age && `${p.age}`, p.height_cm && `${p.height_cm} ${["sm", "см"][i]}`,
      p.weight_kg && `${p.weight_kg} ${["kg", "кг"][i]}`, p.goal && GOAL_TXT[p.goal][i]].filter(Boolean).join(", ");
    return send(msg.chat.id, t("plan_missing", lang, { got: got || "—", missing }));
  }

  const sb = db();
  const cur = (await sb.from("profiles").select("*").eq("user_id", user.id).maybeSingle()).data ?? {};
  const year = new Date().getFullYear();
  const prof = {
    sex: p.sex!, birth_year: year - p.age!, height_cm: p.height_cm!, weight_kg: p.weight_kg!,
    goal: p.goal ?? cur.goal ?? "health", level: p.level ?? cur.level ?? "beginner", place: p.place ?? cur.place ?? "home",
    days_per_week: p.days_per_week ?? cur.days_per_week ?? 3,
  };
  const tg = calcTargets({ sex: prof.sex, age: p.age!, height_cm: prof.height_cm, weight_kg: prof.weight_kg, days_per_week: prof.days_per_week, goal: prof.goal, health_flags: cur.health_flags ?? [] });
  must(await sb.from("profiles").upsert({
    user_id: user.id, ...prof, equipment: cur.equipment ?? (prof.place === "outdoor" ? ["none", "pullup_bar", "dip_bars"] : ["none"]),
    health_flags: cur.health_flags ?? [], bmi: tg.bmi, bmr: tg.bmr, tdee: tg.tdee, kcal_target: tg.kcal_target, protein_g: tg.protein_g,
    fat_g: tg.fat_g, carbs_g: tg.carbs_g, water_ml: tg.water_ml, onboarding_done_at: cur.onboarding_done_at ?? new Date().toISOString(),
  }), "profile.text");
  await sb.from("body_metrics").upsert({ user_id: user.id, measured_on: new Date(Date.now() + 18e6).toISOString().slice(0, 10), weight_kg: prof.weight_kg }, { onConflict: "user_id,measured_on" });

  // Best program: free one for beginners at home, otherwise the best match
  const programs = (await sb.from("programs").select("slug, title_uz, title_ru, goal, level, place, gender_focus, is_premium").eq("is_published", true)).data ?? [];
  const score = (x: any) => (x.goal === prof.goal ? 3 : 0) + (x.level === prof.level ? 2 : 0) + (x.place === prof.place ? 2 : 0) +
    (x.gender_focus === "any" || x.gender_focus === prof.sex ? 1 : -3);
  const best = programs.sort((a: any, b: any) => score(b) - score(a))[0];
  const note = tg.notes.map((n) => NOTE_TXT[n]?.[i]).filter(Boolean).join("\n");

  await send(msg.chat.id, t("plan_ready", lang, {
    name: msg.from.first_name ?? "", sex: prof.sex === "male" ? ["Erkak", "Мужчина"][i] : ["Ayol", "Женщина"][i], age: p.age!,
    height: prof.height_cm, weight: prof.weight_kg, goal: GOAL_TXT[prof.goal][i], kcal: tg.kcal_target, p: tg.protein_g, f: tg.fat_g,
    c: tg.carbs_g, water: (tg.water_ml / 1000).toFixed(1), bmi: tg.bmi, program: best ? (lang === "uz" ? best.title_uz : best.title_ru) : "—",
    note: note ? note + "\n" : "",
  }), { reply_markup: await mainMenu(lang, best ? `program_${best.slug}` : undefined) });
}

// ---------------------------------------------------------------------
// Partner self-registration: /partner → kind → personal link + cabinet
// ---------------------------------------------------------------------
const PKINDS: Record<string, [string, string, string, number]> = {
  trainer: ["🏋️ Murabbiy", "🏋️ Тренер", "gym_trainer", 50],
  blogger: ["📱 Bloger", "📱 Блогер", "blogger", 60],
  gym: ["🏢 Sport zal", "🏢 Спортзал", "gym_trainer", 50],
  shop: ["🛍 Doʻkon", "🛍 Магазин", "gym_trainer", 50],
};

async function onPartnerStart(msg: Update, user: UserRow) {
  const ru = user.lang === "ru";
  const own = (await db().from("partners").select("code").eq("user_id", user.id).maybeSingle()).data;
  if (own) return sendPartnerLinks(msg.chat.id, own.code, ru);
  const keys = Object.keys(PKINDS);
  return send(msg.chat.id, ru
    ? "🤝 Партнёрская программа SPARTA\n\nВы получаете личную ссылку. Все, кто придёт по ней (и их друзья), навсегда закрепляются за Вами, а Вы получаете долю с их оплат и видите их прогресс в своём кабинете.\n\nКто Вы?"
    : "🤝 SPARTA hamkorlik dasturi\n\nSiz shaxsiy havola olasiz. U orqali kelganlar (va ularning doʻstlari) doimiy sizga biriktiriladi, siz ularning toʻlovlaridan ulush olasiz va kabinetingizda natijalarini koʻrasiz.\n\nSiz kimsiz?", {
    reply_markup: { inline_keyboard: [keys.slice(0, 2), keys.slice(2)].map((row) => row.map((k) => ({ text: PKINDS[k][ru ? 1 : 0], callback_data: `pkind:${k}` }))) },
  });
}

async function onPartnerKind(q: Update) {
  await tg("answerCallbackQuery", { callback_query_id: q.id });
  const { user } = await upsertTgUser(q.from);
  const ru = user.lang === "ru";
  const sb = db();
  const own = (await sb.from("partners").select("code").eq("user_id", user.id).maybeSingle()).data;
  if (own) return sendPartnerLinks(q.message.chat.id, own.code, ru);
  const kind = q.data.slice(6);
  const k = PKINDS[kind];
  if (!k) return;
  const base = (user.username ?? user.first_name ?? "SP").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "SP";
  let code = base.length >= 3 ? base : base + "FIT";
  let partner = null;
  for (let i = 0; i < 5 && !partner; i++) {
    const ins = await sb.from("partners").insert({
      name: [user.first_name, (user as UserRow & { last_name?: string | null }).last_name].filter(Boolean).join(" ") || user.username || code,
      code, kind, tier: k[2], share_pct: k[3], commission_pct: k[3], user_id: user.id, linked_at: new Date().toISOString(),
      instagram: null, self_registered: true,
    }).select("id, code").single();
    if (!ins.error) partner = ins.data;
    else if (ins.error.code === "23505") code = base.slice(0, 8) + Math.floor(10 + Math.random() * 89);
    else throw new Error("partner.self: " + ins.error.message);
  }
  if (!partner) return send(q.message.chat.id, t("error", user.lang));
  await track(user, "partner_self_signup", { kind, code: partner.code });
  const who = [user.first_name, user.username ? "@" + user.username : null].filter(Boolean).join(" ");
  for (const chat of await adminChatIds()) {
    await tg("sendMessage", { chat_id: chat, text: `🤝 Новый партнёр зарегистрировался сам: ${who} — ${k[1]}, код ${partner.code}, доля ${k[3]}%.\nИзменить долю или отключить — в админке → Партнёры.` }).catch(() => {});
  }
  await sendPartnerLinks(q.message.chat.id, partner.code, ru);
  return send(q.message.chat.id, ru
    ? "Последний шаг: напишите Ваш Instagram и город, например:\n/ig @sparta_coach Ташкент"
    : "Oxirgi qadam: Instagram va shahringizni yozing, masalan:\n/ig @sparta_coach Toshkent");
}

async function sendPartnerLinks(chatId: number, code: string, ru: boolean) {
  const bot = (await tg("getMe", {}) as { username: string }).username;
  const link = (ch: string) => `https://t.me/${bot}?start=tr_${code}_${ch}`;
  const text = ru
    ? `✅ Вы партнёр SPARTA. Ваш код: ${code}\n\n🔗 Ссылка для био Instagram:\n${link("bio")}\n\n🎬 Для Reels: ${link("reels")}\n📸 Для Stories: ${link("stories")}\n🏋️ Для зала (QR, листовка): ${link("gym")}\n\nРазные ссылки нужны, чтобы Вы видели, откуда приходит больше людей. Все люди по любой из них — Ваши.\n\n📊 Ваш кабинет: откройте приложение → Профиль → «Кабинет партнёра».`
    : `✅ Siz SPARTA hamkorisiz. Kodingiz: ${code}\n\n🔗 Instagram bio uchun havola:\n${link("bio")}\n\n🎬 Reels uchun: ${link("reels")}\n📸 Stories uchun: ${link("stories")}\n🏋️ Zal uchun (QR, varaqa): ${link("gym")}\n\nTurli havolalar qayerdan koʻproq odam kelayotganini koʻrish uchun. Har biri orqali kelganlar — sizniki.\n\n📊 Kabinetingiz: ilova → Profil → «Hamkor kabineti».`;
  return send(chatId, text, { disable_web_page_preview: true, reply_markup: await openAppButton(ru ? "📊 Открыть кабинет" : "📊 Kabinetni ochish") });
}

async function onPartnerInfo(msg: Update, args: string[], user: UserRow) {
  const ru = user.lang === "ru";
  const ig = args.find((a) => a.startsWith("@"))?.slice(0, 60) ?? null;
  const city = args.filter((a) => !a.startsWith("@")).join(" ").slice(0, 60) || null;
  const r = await db().from("partners").update({ instagram: ig, city }).eq("user_id", user.id).select("id").maybeSingle();
  if (!r.data) return send(msg.chat.id, ru ? "Сначала зарегистрируйтесь: /partner" : "Avval roʻyxatdan oʻting: /partner");
  return send(msg.chat.id, ru ? "Готово, сохранил ✅" : "Tayyor, saqladim ✅");
}

// Owner: next N ready partner messages on demand (/next 5)
async function sendOutreachBatch(chat: number, n: number) {
  const sb = db();
  const rows = ((await sb.from("outreach_queue").select("*").eq("status", "new").order("id").limit(n)).data ?? []) as Record<string, any>[];
  if (!rows.length) return send(chat, "Очередь пуста — все сообщения уже выданы ✅");
  const left = ((await sb.from("outreach_queue").select("id", { count: "exact", head: true }).eq("status", "new")).count ?? 0) - rows.length;
  await send(chat, `📨 Ещё ${rows.length} сообщений. После них в очереди останется: ${left}.`);
  for (const r of rows) {
    const head = `👤 ${r.name} · ${r.kind === "gym" ? "зал" : r.kind === "blogger" ? "блогер" : "тренер"}${r.city ? " · " + r.city : ""}\n📍 ${r.contact ?? "—"}${String(r.contact ?? "").startsWith("@") ? `\nhttps://instagram.com/${String(r.contact).slice(1)}` : ""}`;
    await tg("sendMessage", { chat_id: chat, text: head, disable_web_page_preview: true });
    await tg("sendMessage", { chat_id: chat, text: r.message, reply_markup: { inline_keyboard: [[{ text: "✅ Отправил", callback_data: `out:done:${r.id}` }, { text: "⏭ Пропустить", callback_data: `out:skip:${r.id}` }],
      [{ text: "💬 Ответил", callback_data: `out:replied:${r.id}` }, { text: "🤝 Подключился", callback_data: `out:joined:${r.id}` }]] } });
    await sb.from("outreach_queue").update({ status: "sent_to_owner", sent_on: new Date().toISOString().slice(0, 10), updated_at: new Date().toISOString() }).eq("id", r.id);
  }
}

// Owner outreach buttons under the daily partner messages
async function onOutreach(q: Update) {
  const [, st, id] = String(q.data).split(":");
  const map: Record<string, string> = { done: "done", skip: "skipped", replied: "replied", joined: "joined" };
  const label: Record<string, string> = { done: "✅ Отмечено: отправлено", skip: "⏭ Пропущено", replied: "💬 Отмечено: ответил", joined: "🤝 Отмечено: подключился" };
  const admins = await adminChatIds();
  if (!admins.includes(q.from.id) || !map[st]) return tg("answerCallbackQuery", { callback_query_id: q.id });
  await db().from("outreach_queue").update({ status: map[st], updated_at: new Date().toISOString() }).eq("id", Number(id));
  await tg("answerCallbackQuery", { callback_query_id: q.id, text: label[st] });
  const kb = st === "done" || st === "replied"
    ? { inline_keyboard: [[{ text: "💬 Ответил", callback_data: `out:replied:${id}` }, { text: "🤝 Подключился", callback_data: `out:joined:${id}` }]] }
    : { inline_keyboard: [] };
  await tg("editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: kb }).catch(() => {});
}

async function handle(u: Update) {
  if (u.pre_checkout_query) return onPreCheckout(u.pre_checkout_query);

  if (u.my_chat_member && u.my_chat_member.chat.type === "private") {
    const blocked = u.my_chat_member.new_chat_member.status === "kicked";
    const upd = await db().from("users").update({ blocked_bot: blocked, ...(blocked ? { blocked_at: new Date().toISOString() } : {}) })
      .eq("tg_id", u.my_chat_member.from.id).select("id, partner_id").maybeSingle();
    if (upd.data) await track(upd.data, blocked ? "bot_blocked" : "bot_unblocked");
    return;
  }

  if (u.callback_query) {
    const q = u.callback_query;
    if (q.data === "about" || q.data === "plans" || q.data === "langmenu") {
      await tg("answerCallbackQuery", { callback_query_id: q.id });
      const { user } = await upsertTgUser(q.from);
      const fake = { chat: q.message.chat, from: q.from };
      if (q.data === "about") return send(q.message.chat.id, t("about", user.lang), { reply_markup: await mainMenu(user.lang) });
      if (q.data === "plans") return onPremium(fake, user);
      return onLang(fake, user.lang);
    }
    if (typeof q.data === "string" && q.data.startsWith("churn:")) return onChurnAnswer(q);
    if (typeof q.data === "string" && q.data.startsWith("motiv:")) {
      const on = q.data === "motiv:on";
      const r = await db().from("users").update({ motivation: on }).eq("tg_id", q.from.id).select("lang").maybeSingle();
      const ru = r.data?.lang === "ru";
      await tg("answerCallbackQuery", {
        callback_query_id: q.id,
        text: on ? (ru ? "Мотивация включена 💪" : "Motivatsiya yoqildi 💪") : (ru ? "Больше не пришлю. Включить: /motivation" : "Boshqa yubormayman. Yoqish: /motivation"),
      });
      return;
    }
    if (typeof q.data === "string" && q.data.startsWith("out:")) return onOutreach(q);
    if (typeof q.data === "string" && q.data.startsWith("pkind:")) return onPartnerKind(q);
    if (typeof q.data === "string" && q.data.startsWith("lang:")) {
      const lang = q.data.slice(5) === "ru" ? "ru" : "uz";
      await db().from("users").update({ lang }).eq("tg_id", q.from.id);
      await tg("answerCallbackQuery", { callback_query_id: q.id });
      await send(q.message.chat.id, t("lang_set", lang), { reply_markup: await mainMenu(lang) });
    }
    return;
  }

  const msg = u.message;
  if (!msg?.from || msg.from.is_bot) return;
  if (msg.successful_payment) return onSuccessfulPayment(msg);
  if (msg.refunded_payment) return onRefunded(msg);
  if (typeof msg.text !== "string") return;

  const [rawCmd, ...args] = msg.text.trim().split(/\s+/);
  const cmd = rawCmd.split("@")[0].toLowerCase();

  if (msg.chat.type !== "private") {
    if (cmd === "/link") {
      const { user } = await upsertTgUser(msg.from);
      await onLinkGroup(msg, args[0], user);
    }
    return; // bot is silent in groups otherwise
  }

  if (cmd === "/start") return onStart(msg, args[0]);
  const { user } = await upsertTgUser(msg.from);
  switch (cmd) {
    case "/premium":
      return onPremium(msg, user);
    case "/about":
      return send(msg.chat.id, t("about", user.lang), { reply_markup: await mainMenu(user.lang) });
    case "/lang":
      return onLang(msg, user.lang);
    case "/partner":
      return onPartnerStart(msg, user);
    case "/next": {
      if (!(await adminChatIds()).includes(msg.chat.id)) return;
      return sendOutreachBatch(msg.chat.id, Math.min(10, Math.max(1, Number(args[0]) || 5)));
    }
    case "/ig":
      return onPartnerInfo(msg, args, user);
    case "/motivation": {
      await db().from("users").update({ motivation: true }).eq("id", user.id);
      return send(msg.chat.id, user.lang === "ru" ? "Мотивация включена — каждое утро в 8:00 💪" : "Motivatsiya yoqildi — har kuni ertalab 8:00 da 💪");
    }
    case "/help":
      return send(msg.chat.id, t("help", user.lang));
    case "/admin":
    case "/stats":
    case "/today":
    case "/sources":
    case "/feedback":
    case "/done":
    case "/cancels":
    case "/errors":
    case "/trainer":
    case "/grant":
    case "/refund":
      return onAdmin(msg, cmd, args, user);
    default:
      // Any other text: forward to support chat (if configured) and show the app button
      if (Deno.env.get("SUPPORT_CHAT_ID")) {
        await tg("forwardMessage", { chat_id: Deno.env.get("SUPPORT_CHAT_ID"), from_chat_id: msg.chat.id, message_id: msg.message_id })
          .catch(() => {});
      }
      return onFreeText(msg, user);
  }
}

async function setup() {
  const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/bot`;
  const out: Record<string, unknown> = {};
  out.webhook = await tg("setWebhook", {
    url,
    secret_token: await webhookSecret(),
    allowed_updates: ["message", "callback_query", "pre_checkout_query", "my_chat_member"],
  });
  const cmds = {
    uz: [["start", "Bosh menyu"], ["about", "SPARTA qanday ishlaydi"], ["premium", "Tariflar"], ["partner", "Hamkor boʻlish (murabbiy, bloger, zal)"], ["motivation", "Ertalabki motivatsiyani yoqish"], [
      "lang",
      "Tilni oʻzgartirish",
    ], ["help", "Yordam"]],
    ru: [["start", "Главное меню"], ["about", "Как работает SPARTA"], ["premium", "Тарифы"], ["partner", "Стать партнёром (тренер, блогер, зал)"], ["motivation", "Включить утреннюю мотивацию"], ["lang", "Сменить язык"], [
      "help",
      "Помощь",
    ]],
  };
  out.commands_uz = await tg("setMyCommands", { commands: cmds.uz.map(([command, description]) => ({ command, description })) });
  out.commands_ru = await tg("setMyCommands", {
    commands: cmds.ru.map(([command, description]) => ({ command, description })),
    language_code: "ru",
  });
  await tg("setMyDescription", {
    description:
      "SPARTA — Telegramdagi shaxsiy murabbiy va dietolog.\n\n🏋️ Uy, hovli va zal uchun dasturlar\n💪 Har bir mushak uchun mashqlar va texnika\n🍽 Osh, somsa, lagʻmon bilan kaloriya hisoblagich\n📈 Rekordlar, vazn, haftalik hisobot\n👥 Doʻstlar bilan otryad va liga\n\nOʻzbek va rus tillarida. Boshlash bepul — «Start» ni bosing.",
  });
  await tg("setMyDescription", {
    description:
      "SPARTA — личный тренер и диетолог в Telegram.\n\n🏋️ Программы для дома, двора и зала\n💪 Упражнения и техника для каждой мышцы\n🍽 Калькулятор калорий с пловом, самсой, лагманом\n📈 Рекорды, вес, отчёт каждую неделю\n👥 Отряды и лиги с друзьями\n\nНа узбекском и русском. Начать бесплатно — нажмите «Старт».",
    language_code: "ru",
  });
  await tg("setMyShortDescription", {
    short_description: "Shaxsiy murabbiy: mashqlar, dasturlar, ovqatlanish. Oʻzbek va rus tillarida. Bepul boshlang.",
  });
  await tg("setMyShortDescription", {
    short_description: "Личный тренер: тренировки, программы, питание. На узбекском и русском. Начните бесплатно.",
    language_code: "ru",
  });
  const app = await miniAppUrl();
  if (app) out.menu = await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "SPARTA", web_app: { url: app } } });
  out.info = await tg("getWebhookInfo", {});
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "GET") {
    if (new URL(req.url).searchParams.get("setup") !== "1") return new Response("ok");
    try {
      return new Response(JSON.stringify(await setup(), null, 2), { headers: { "content-type": "application/json" } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { "content-type": "application/json" } });
    }
  }
  if (req.method !== "POST") return new Response("ok");
  if (!(await botToken())) return new Response("not configured", { status: 503 });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== await webhookSecret()) {
    return new Response("forbidden", { status: 403 });
  }
  const update = await req.json().catch(() => null);
  if (!update) return new Response("bad request", { status: 400 });
  try {
    await handle(update);
  } catch (e) {
    // Payment updates must not be lost: return 500 so Telegram retries them.
    console.error("bot error", e);
    await logError("bot", e, { code: update.message?.text?.split(" ")[0] ?? Object.keys(update).find((k) => k !== "update_id") ?? null });
    if (update.message?.successful_payment || update.pre_checkout_query) return new Response("retry", { status: 500 });
  }
  return new Response("ok");
});
