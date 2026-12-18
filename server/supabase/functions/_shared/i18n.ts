// Bot & notification texts. The Mini App has its own locale files (app/src/locales).
import type { Lang } from "./db.ts";

type Dict = Record<string, { uz: string; ru: string }>;

const T: Dict = {
  welcome: {
    uz:
      "Assalomu alaykum, {name}! 🛡\nMen — SPARTA, Telegramdagi shaxsiy murabbiyingiz.\n\nMen kimman\nBir botda murabbiy va dietolog: har bir mushakni qanday mashq qilishni koʻrsataman, dastur tuzaman va ovqatlanishni hisoblayman — oʻzbek va rus tillarida.\n\nNimada yordam beraman\n🏋️ Uy, turnikli hovli va zal uchun dasturlar — maqsad va darajangizga mos\n💪 Har bir mashq texnikasi: bosqichlar va koʻp uchraydigan xatolar\n🍽 Kaloriya va BJU me’yori, osh, somsa, lagʻmon bilan ovqat kundaligi\n📈 Natija: vazn, oʻlchamlar, rekordlar, mushaklar tiklanish xaritasi\n👥 Doʻstlar bilan otryad va haftalik liga\n\nQanday natija kutiladi\nHaftada 3 ta mashgʻulot va toʻgʻri ovqatlanishda odatda:\n• 2 haftada — odat va toʻgʻri texnika\n• 4–6 haftada — kuch va chidamlilik oshadi, ozish maqsadida −2…4 kg\n• 12 haftada — qomatdagi oʻzgarishlar koʻzga tashlanadi\n(natija har kimda individual)\n\nBepul: anketa, kaloriya hisobi, boshlangʻich dastur, asosiy mashqlar.\nPremium: barcha dasturlar, cheksiz ovqat kundaligi, yopiq challenjlar — /premium\n\n✍️ Rejani hoziroq olish uchun shu yerga yozing:\nErkak, 27 yosh, 182 sm, 75 kg, ozish, uyda",
    ru:
      "Здравствуйте, {name}! 🛡\nЯ — SPARTA, Ваш личный тренер в Telegram.\n\nКто я\nТренер и диетолог в одном боте: покажу, как тренировать каждую мышцу, составлю программу и посчитаю питание — на узбекском и русском.\n\nЧем помогу\n🏋️ Программы для дома, двора с турником и зала — под Вашу цель и уровень\n💪 Техника каждого упражнения: шаги и частые ошибки\n🍽 Норма калорий и БЖУ, дневник питания с пловом, самсой, лагманом\n📈 Прогресс: вес, замеры, рекорды, карта восстановления мышц\n👥 Отряды с друзьями и недельные лиги\n\nКакой результат ждать\nПри 3 тренировках в неделю и правильном питании обычно:\n• через 2 недели — привычка и понятная техника\n• через 4–6 недель — Вы сильнее и выносливее, −2…4 кг при цели «похудеть»\n• через 12 недель — заметные изменения фигуры\n(результат у каждого индивидуален)\n\nБесплатно: анкета, расчёт калорий, стартовая программа, базовые упражнения.\nPremium: все программы, дневник питания без ограничений, закрытые челленджи — /premium\n\n✍️ Чтобы получить план прямо сейчас, напишите сюда:\nМужчина, 27 лет, 182 см, 75 кг, похудеть, дома",
  },
  about: {
    uz:
      "SPARTA qanday ishlaydi 🛡\n\n1️⃣ Anketa (1 daqiqa): jins, yosh, boʻy, vazn, maqsad, daraja, qayerda shugʻullanasiz.\n2️⃣ Shaxsiy reja: kaloriya, BJU, suv me’yori va sizga mos dastur.\n3️⃣ Mashgʻulot: ilova har bir yondashuvni boshqaradi — ogʻirlik, takrorlar, dam olish taymeri.\n4️⃣ Ovqat: osh, somsa, lagʻmonni «tarelka», «dona» bilan qoʻshasiz — kaloriyalar oʻzi hisoblanadi.\n5️⃣ Natija: har yakshanba haftalik hisobot, rekordlar va unvonlar — Yangi askar → Jangchi → Veteran → Chempion → Afsona.\n\nXavfsizlik: tizza, bel, bosim boʻyicha anketa — xavfli mashqlar belgilanadi, kaloriya xavfsiz me’yordan pastga tushmaydi.",
    ru:
      "Как работает SPARTA 🛡\n\n1️⃣ Анкета (1 минута): пол, возраст, рост, вес, цель, уровень, где тренируетесь.\n2️⃣ Личный план: норма калорий, БЖУ, воды и подходящая программа.\n3️⃣ Тренировка: приложение ведёт каждый подход — вес, повторы, таймер отдыха.\n4️⃣ Питание: добавляете плов, самсу, лагман «тарелкой» или «штукой» — калории считаются сами.\n5️⃣ Результат: каждое воскресенье отчёт за неделю, рекорды и звания — Новобранец → Воин → Ветеран → Чемпион → Легенда.\n\nБезопасность: анкета здоровья (колени, спина, давление) — опасные упражнения помечаются, калории не опускаются ниже безопасной нормы.",
  },
  open_app: {
    uz: "🛡 SPARTA’ni ochish",
    ru: "🛡 Открыть SPARTA",
  },
  btn_about: {
    uz: "ℹ️ SPARTA nima qila oladi",
    ru: "ℹ️ Что умеет SPARTA",
  },
  btn_plans: {
    uz: "⭐ Bepul va Premium",
    ru: "⭐ Free и Premium",
  },
  btn_lang: {
    uz: "🌐 Til / Язык",
    ru: "🌐 Язык / Til",
  },
  start_workout: {
    uz: "Mashgʻulotni boshlash",
    ru: "Начать тренировку",
  },
  choose_lang: {
    uz: "Tilni tanlang:",
    ru: "Выберите язык:",
  },
  lang_set: {
    uz: "Til oʻzgartirildi: Oʻzbekcha ✅",
    ru: "Язык изменён: Русский ✅",
  },
  help: {
    uz:
      "Buyruqlar:\n/start — bosh menyu\n/about — SPARTA qanday ishlaydi\n/premium — tariflar\n/partner — hamkor boʻlish (murabbiy, bloger, zal)\n/motivation — ertalabki motivatsiyani yoqish\n/lang — tilni oʻzgartirish\n/help — yordam\n\nSavol yoki taklif boʻlsa — shu yerga yozing, albatta javob beramiz.",
    ru:
      "Команды:\n/start — главное меню\n/about — как работает SPARTA\n/premium — чем Free отличается от Premium, тарифы\n/partner — стать партнёром (тренер, блогер, зал)\n/motivation — включить утреннюю мотивацию\n/lang — сменить язык\n/help — помощь\n\nЕсть вопрос или идея — напишите сюда, мы обязательно ответим.",
  },
  plan_ready: {
    uz: "Tayyor, {name}! Akkauntingiz va shaxsiy rejangiz yaratildi 🛡\n\n👤 {sex}, {age} yosh, {height} sm, {weight} kg\n🎯 Maqsad: {goal}\n\n🔥 Kaloriya: {kcal} kkal/kun\n🥩 Oqsil {p} g · 🧈 Yogʻ {f} g · 🍚 Uglevod {c} g\n💧 Suv: {water} L\n📏 TMI: {bmi}\n\n🏋️ Sizga mos dastur: «{program}»\n{note}\nIlovada: har kungi mashgʻulot, texnika, taymer va natijalar. Boshlang 👇",
    ru: "Готово, {name}! Ваш аккаунт и личный план созданы 🛡\n\n👤 {sex}, {age} лет, {height} см, {weight} кг\n🎯 Цель: {goal}\n\n🔥 Калории: {kcal} ккал/день\n🥩 Белки {p} г · 🧈 Жиры {f} г · 🍚 Углеводы {c} г\n💧 Вода: {water} л\n📏 ИМТ: {bmi}\n\n🏋️ Подходящая программа: «{program}»\n{note}\nВ приложении: тренировка на каждый день, техника, таймер и прогресс. Начинайте 👇",
  },
  plan_missing: {
    uz: "Tushundim: {got}\nRejani hisoblash uchun yana yozing: {missing}\n\nNamuna: Erkak, 27 yosh, 182 sm, 75 kg, ozish, boshlangʻich, uyda",
    ru: "Понял: {got}\nДля расчёта плана допишите: {missing}\n\nПример: Мужчина, 27 лет, 182 см, 75 кг, похудеть, новичок, дома",
  },
  form_hint: {
    uz: "Rejani shu yerda ham olishingiz mumkin — bitta xabarda yozing (lotin yoki kirill):\n\nErkak, 27 yosh, 182 sm, 75 kg, ozish, boshlangʻich, uyda\nЭркак, 27 ёш, 182 см, 75 кг, озиш, бошланғич, уйда\n\nYoki ilovada 1 daqiqalik anketani toʻldiring 👇",
    ru: "План можно получить прямо здесь — напишите одним сообщением:\n\nМужчина, 27 лет, 182 см, 75 кг, похудеть, новичок, дома\n\nИли заполните анкету на 1 минуту в приложении 👇",
  },
  premium_intro: {
    uz:
      "SPARTA tariflari ⭐\n\n🆓 Bepul: anketa, kaloriya va suv hisobi, har bir mushak uchun asosiy mashq, 1 boshlangʻich dastur, kuniga 3 ta ovqat yozuvi, 5 ta sevimli mashq\n\n🥈 Standart — oyiga 39 000 soʻm (160 ⭐):\nbarcha mashqlar va dasturlar, cheklovsiz ovqat kundaligi, 15 ta sevimli, otryadlar va challenjlar\n\n🥇 Premium — oyiga 69 000 soʻm (280 ⭐):\nStandartdagi hammasi + «kechagidek yozish», 30 ta sevimli, eksklyuziv mukofotlar\n\n👑 VIP — oyiga 149 000 soʻm (600 ⭐):\nPremiumdagi hammasi + shaxsiy murabbiy sizni olib boradi\n\nIlovada avval 3 kun bepul sinab koʻring.\nTarifni tanlang:",
    ru:
      "Тарифы SPARTA ⭐\n\n🆓 Бесплатно: анкета, расчёт калорий и воды, базовое упражнение на каждую мышцу, 1 стартовая программа, 3 записи еды в день, 5 упражнений в избранном\n\n🥈 Стандарт — 39 000 сум в месяц (160 ⭐):\nвсе упражнения и программы, дневник питания без лимитов, 15 в избранном, отряды и челленджи\n\n🥇 Премиум — 69 000 сум в месяц (280 ⭐):\nвсё из Стандарта + «записать как вчера», 30 в избранном, эксклюзивные награды\n\n👑 VIP — 149 000 сум в месяц (600 ⭐):\nвсё из Премиума + личное ведение тренером\n\nВ приложении можно сначала попробовать 3 дня бесплатно.\nВыберите тариф:",
  },

  paid_ok: {
    uz: "Toʻlov qabul qilindi ✅\nPremium {until} gacha faol. Spartaga xush kelibsiz, jangchi!",
    ru: "Оплата получена ✅\nPremium активен до {until}. Добро пожаловать в Спарту, воин!",
  },
  refunded: { uz: "Toʻlov qaytarildi. Premium oʻchirildi.", ru: "Платёж возвращён. Premium отключён." },
  reminder_workout: {
    uz: "{name}, bugun mashgʻulot kuni 💪\n{title} — {minutes} daqiqa. Seriyangiz: {streak} 🔥",
    ru: "{name}, сегодня день тренировки 💪\n{title} — {minutes} мин. Ваша серия: {streak} 🔥",
  },
  reminder_beginner: {
    uz: "Boshlanishiga 15 daqiqa ham yetarli — asosiysi, odatni yoʻqotmaslik 🙂",
    ru: "Для начала хватит и 15 минут — главное не терять привычку 🙂",
  },
  measure_reminder: {
    uz: "📏 Oʻlchov vaqti! Vazn, bel, koʻkrak, qoʻl — 2 daqiqa. Natijangizni koʻrish uchun eng yaxshi usul.",
    ru: "📏 Пора сделать замеры! Вес, талия, грудь, рука — 2 минуты. Лучший способ увидеть свой прогресс.",
  },
  reminder_streak_risk: {
    uz: "Seriyangiz ({streak} 🔥) ertaga yonib ketadi. Bugun 15 daqiqalik mashq yetarli!",
    ru: "Ваша серия ({streak} 🔥) сгорит завтра. Сегодня хватит и 15-минутной тренировки!",
  },
  trial_ending: {
    uz: "Premium sinov muddati ertaga tugaydi. Natijalaringizni saqlash uchun obunani davom ettiring.",
    ru: "Пробный Premium заканчивается завтра. Продлите подписку, чтобы не терять прогресс.",
  },
  weekly_report: {
    uz:
      "Haftalik hisobot 🛡\nMashgʻulotlar: {workouts}\nKoʻtarilgan vazn: {volume} kg\nXP: +{xp}\nVazn: {weight}\n\nKeyingi hafta — yangi rekordlar!",
    ru: "Итоги недели 🛡\nТренировок: {workouts}\nПоднято: {volume} кг\nXP: +{xp}\nВес: {weight}\n\nСледующая неделя — новые рекорды!",
  },
  squad_board: {
    uz: "🏆 Otryad «{squad}» — hafta yakuni\n\n{rows}\n\nGʻolib: {winner}! Yangi hafta boshlandi.",
    ru: "🏆 Отряд «{squad}» — итоги недели\n\n{rows}\n\nПобедитель: {winner}! Новая неделя началась.",
  },
  squad_linked: { uz: "Otryad «{squad}» shu guruhga ulandi ✅", ru: "Отряд «{squad}» привязан к этой группе ✅" },
  squad_not_found: { uz: "Otryad topilmadi. Kodni tekshiring.", ru: "Отряд не найден. Проверьте код." },
  not_allowed: { uz: "Ruxsat yoʻq.", ru: "Нет доступа." },
  churn_q: {
    uz: "{name}, SPARTA Premium obunangiz tugadi. Bitta savol: nima sababdan davom ettirmadingiz? Javobingiz ilovani yaxshilashga yordam beradi 🙏",
    ru: "{name}, Ваша подписка SPARTA Premium закончилась. Один вопрос: почему Вы не продлили? Ваш ответ поможет нам стать лучше 🙏",
  },
  churn_q_trial: {
    uz: "{name}, bepul sinov muddati tugadi. Nima sababdan Premium olmadingiz? Javobingiz biz uchun juda muhim 🙏",
    ru: "{name}, бесплатный пробный период закончился. Что помешало оформить Premium? Ваш ответ очень важен для нас 🙏",
  },
  inactive_q: {
    uz: "{name}, sizni 2 haftadan beri SPARTA’da koʻrmadik 🙂 Nima xalaqit berdi? Bir tugmani bosing — bu ilovani yaxshilashga yordam beradi 🙏",
    ru: "{name}, Вас не было в SPARTA уже 2 недели 🙂 Что помешало? Нажмите одну кнопку — это поможет нам стать лучше 🙏",
  },
  churn_thanks: { uz: "Rahmat! Albatta inobatga olamiz 💪", ru: "Спасибо! Обязательно учтём 💪" },
  churn_ask_comment: {
    uz: "Rahmat! Iltimos, bir-ikki soʻz bilan yozing — nima yoqmadi yoki nima yetishmadi?",
    ru: "Спасибо! Напишите, пожалуйста, в паре слов — что не понравилось или чего не хватило?",
  },
  payment_error: { uz: "Toʻlovni tekshirib boʻlmadi. Qayta urinib koʻring.", ru: "Не удалось проверить платёж. Попробуйте ещё раз." },
};

export function t(key: keyof typeof T | string, lang: Lang, vars: Record<string, string | number> = {}): string {
  const entry = T[key];
  let s = entry ? entry[lang] ?? entry.uz : key;
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function fmtDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return d.toLocaleDateString(lang === "ru" ? "ru-RU" : "uz-UZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Tashkent",
  });
}
