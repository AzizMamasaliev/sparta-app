// Public website (browser, outside Telegram): what SPARTA is, tariffs, partners, entry points.
import { useState } from "react";
import { getLang, setLang } from "../i18n";
import { goWeb } from "../web";
import { Shield } from "../ui";

const BOT = "https://t.me/Spartafit_bot?start=src_site";
const PARTNER = "https://t.me/Spartafit_bot?start=partner";

const T = {
  ru: {
    nav: ["Возможности", "Тарифы", "Партнёрам", "Вопросы"],
    login: "Войти",
    kicker: "Личный тренер и диетолог · узбекский и русский",
    h1a: "Тренируйся как", h1b: "спартанец.", h1c: "Прямо в Telegram.",
    lead: "План тренировок под Вашу цель, техника каждого упражнения, питание с узбекскими блюдами и мотивация каждый день. Без установки — открывается в Telegram.",
    cta1: "Открыть в Telegram", cta2: "Войти на сайте",
    trust: ["1 минута — анкета", "42 упражнения с техникой", "Узбекская кухня в базе"],
    featT: "Всё, что делает тренер — в одном месте",
    feats: [
      ["🎯", "План под цель", "Похудение, масса, рельеф. Дома, во дворе или в зале — программа подстроится."],
      ["🧍", "Карта мышц", "Нажмите на мышцу — увидите, как её тренировать и чем заменить упражнение."],
      ["⏱", "Тренировка с таймером", "Подходы, повторы, отдых и рекорды. Приложение помнит Ваши прошлые веса."],
      ["🍲", "Питание без мучений", "Норма калорий и БЖУ, дневник еды, плов и лагман уже в базе."],
      ["📏", "Замеры и прогресс", "Вес, талия, рука, грудь — видно, где растёте и где ушло лишнее."],
      ["🔥", "Мотивация", "Серии дней, 24 награды, фраза дня и отряды с друзьями."],
    ],
    howT: "Как начать",
    how: [["Откройте бота", "@Spartafit_bot в Telegram или кнопка «Войти» здесь."], ["Ответьте на 7 вопросов", "Пол, возраст, рост, вес, цель, сколько дней и где тренируетесь."], ["Получите план", "Норма питания, программа и напоминания — сразу."]],
    priceT: "Тарифы", priceSub: "Начните бесплатно. 3 дня Премиума — в подарок.",
    month: "/мес",
    tiers: [
      ["Бесплатный", "0", ["Анкета и личный план", "13 базовых упражнений", "1 стартовая программа", "3 записи еды в день"]],
      ["Стандарт", "39 000", ["Все упражнения и программы", "Дневник питания без лимитов", "15 упражнений в избранном", "Отряды и челленджи"]],
      ["Премиум", "69 000", ["Всё из Стандарта", "«Записать как вчера»", "30 упражнений в избранном", "Эксклюзивные награды"]],
      ["VIP", "149 000", ["Всё из Премиума", "Личный тренер", "Программа и питание от тренера", "Связь с тренером"]],
    ],
    popular: "Популярный", yearly: "Годовая подписка — скидка 33%",
    partT: "Тренерам, блогерам и залам",
    partLead: "Ваша личная ссылка навсегда закрепляет за Вами каждого, кто по ней пришёл — и их друзей. Вы получаете долю с каждой оплаты и видите прогресс своих клиентов в кабинете.",
    partPts: [["50–80%", "доля с оплат Ваших клиентов"], ["0 сум", "вложений: сервер, разработка и поддержка — наши"], ["1 минута", "подключение через бота"]],
    partCta: "Стать партнёром",
    faqT: "Вопросы",
    faq: [
      ["Нужно ли что-то устанавливать?", "Нет. SPARTA работает внутри Telegram, а на компьютере — здесь, на сайте."],
      ["Подойдёт новичку?", "Да. В анкете Вы указываете уровень, и программа подстраивается: для новичков — короче и проще."],
      ["Как отменить подписку?", "В любой момент, в один шаг. Деньги за оставшиеся дни не сгорают — доступ работает до конца периода."],
      ["Мои данные в безопасности?", "Мы храним только то, что нужно для плана: анкету, тренировки и питание. Тренер-партнёр видит прогресс, но не Ваш Telegram."],
    ],
    finalT: "Первая тренировка — сегодня", finalSub: "Анкета займёт минуту. Дальше — план, который ведёт Вас каждый день.",
    foot: "SPARTA — личный тренер в Telegram",
  },
  uz: {
    nav: ["Imkoniyatlar", "Tariflar", "Hamkorlarga", "Savollar"],
    login: "Kirish",
    kicker: "Shaxsiy murabbiy va dietolog · oʻzbek va rus tilida",
    h1a: "Spartalikdek", h1b: "mashq qil.", h1c: "Toʻgʻridan-toʻgʻri Telegram’da.",
    lead: "Maqsadingizga mos mashgʻulot rejasi, har bir mashq texnikasi, oʻzbek taomlari bilan ovqatlanish va har kuni motivatsiya. Oʻrnatish shart emas — Telegram’da ochiladi.",
    cta1: "Telegram’da ochish", cta2: "Saytda kirish",
    trust: ["1 daqiqa — anketa", "Texnikasi bilan 42 mashq", "Oʻzbek taomlari bazada"],
    featT: "Murabbiy qiladigan hamma narsa — bir joyda",
    feats: [
      ["🎯", "Maqsadga mos reja", "Ozish, massa, relyef. Uyda, hovlida yoki zalda — dastur moslashadi."],
      ["🧍", "Mushaklar xaritasi", "Mushakni bosing — uni qanday mashq qilishni va mashqni nima bilan almashtirishni koʻrasiz."],
      ["⏱", "Taymerli mashgʻulot", "Yondashuvlar, takrorlar, dam olish va rekordlar. Oldingi vaznlaringiz eslab qolinadi."],
      ["🍲", "Oson ovqatlanish", "Kaloriya va OYU me’yori, ovqat kundaligi, palov va lagʻmon bazada."],
      ["📏", "Oʻlchovlar va natija", "Vazn, bel, qoʻl, koʻkrak — qayerda oʻsayotganingiz koʻrinadi."],
      ["🔥", "Motivatsiya", "Kunlik seriyalar, 24 mukofot, kun soʻzi va doʻstlar bilan otryadlar."],
    ],
    howT: "Qanday boshlash",
    how: [["Botni oching", "Telegram’da @Spartafit_bot yoki shu yerda «Kirish» tugmasi."], ["7 ta savolga javob bering", "Jins, yosh, boʻy, vazn, maqsad, necha kun va qayerda shugʻullanasiz."], ["Rejani oling", "Ovqatlanish me’yori, dastur va eslatmalar — darhol."]],
    priceT: "Tariflar", priceSub: "Bepul boshlang. 3 kunlik Premium — sovgʻa.",
    month: "/oy",
    tiers: [
      ["Bepul", "0", ["Anketa va shaxsiy reja", "13 ta asosiy mashq", "1 ta boshlangʻich dastur", "Kuniga 3 ta ovqat yozuvi"]],
      ["Standart", "39 000", ["Barcha mashqlar va dasturlar", "Cheklovsiz ovqat kundaligi", "15 ta sevimli mashq", "Otryadlar va challenjlar"]],
      ["Premium", "69 000", ["Standartdagi hammasi", "«Kechagidek yozish»", "30 ta sevimli mashq", "Eksklyuziv mukofotlar"]],
      ["VIP", "149 000", ["Premiumdagi hammasi", "Shaxsiy murabbiy", "Murabbiydan dastur va ovqat rejasi", "Murabbiy bilan aloqa"]],
    ],
    popular: "Mashhur", yearly: "Yillik obuna — 33% chegirma",
    partT: "Murabbiylar, blogerlar va zallar uchun",
    partLead: "Shaxsiy havolangiz u orqali kelgan har bir kishini — va ularning doʻstlarini — doimiy sizga biriktiradi. Har bir toʻlovdan ulush olasiz va kabinetda mijozlaringiz natijasini koʻrasiz.",
    partPts: [["50–80%", "mijozlaringiz toʻlovlaridan ulush"], ["0 soʻm", "sarmoya: server, dasturlash va yordam — bizdan"], ["1 daqiqa", "bot orqali ulanish"]],
    partCta: "Hamkor boʻlish",
    faqT: "Savollar",
    faq: [
      ["Biror narsa oʻrnatish kerakmi?", "Yoʻq. SPARTA Telegram ichida ishlaydi, kompyuterda esa — shu saytda."],
      ["Yangi boshlovchiga mosmi?", "Ha. Anketada darajangizni belgilaysiz va dastur moslashadi: yangilar uchun — qisqaroq va osonroq."],
      ["Obunani qanday bekor qilaman?", "Istalgan vaqtda, bir qadamda. Qolgan kunlar kuyib ketmaydi — davr oxirigacha ishlaydi."],
      ["Ma’lumotlarim xavfsizmi?", "Faqat reja uchun kerakli narsani saqlaymiz. Hamkor-murabbiy natijangizni koʻradi, lekin Telegram’ingizni emas."],
    ],
    finalT: "Birinchi mashgʻulot — bugun", finalSub: "Anketa bir daqiqa oladi. Keyin — har kuni sizni olib boradigan reja.",
    foot: "SPARTA — Telegram’dagi shaxsiy murabbiy",
  },
};

export default function Landing() {
  const [lang, setL] = useState<"ru" | "uz">(getLang() === "uz" ? "uz" : "ru");
  const d = T[lang];
  const switchLang = (l: "ru" | "uz") => (setL(l), setLang(l));
  const ids = ["features", "pricing", "partners", "faq"];
  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-brand" href="#top" onClick={(e) => (e.preventDefault(), scrollTo({ top: 0, behavior: "smooth" }))}><Shield size={30} /> SPARTA</a>
        <nav>{d.nav.map((n, i) => <a key={n} href={"#" + ids[i]} onClick={(e) => (e.preventDefault(), document.getElementById(ids[i])?.scrollIntoView({ behavior: "smooth" }))}>{n}</a>)}</nav>
        <div className="lp-lang">
          <button className={lang === "uz" ? "on" : ""} onClick={() => switchLang("uz")}>UZ</button>
          <button className={lang === "ru" ? "on" : ""} onClick={() => switchLang("ru")}>RU</button>
        </div>
        <button className="lp-btn ghost sm" onClick={() => goWeb("#app")}>{d.login}</button>
      </header>

      <section className="lp-hero">
        <div className="lp-glow" />
        <div className="lp-hero-text">
          <p className="lp-kicker">{d.kicker}</p>
          <h1>{d.h1a} <span>{d.h1b}</span><br />{d.h1c}</h1>
          <p className="lp-lead">{d.lead}</p>
          <div className="lp-ctas">
            <a className="lp-btn" href={BOT} target="_blank" rel="noreferrer">✈ {d.cta1}</a>
            <button className="lp-btn ghost" onClick={() => goWeb("#app")}>{d.cta2}</button>
          </div>
          <div className="lp-trust">{d.trust.map((x) => <span key={x}>✓ {x}</span>)}</div>
        </div>
        <div className="lp-phone" aria-hidden="true">
          <div className="lp-screen">
            <div className="lp-row"><b>{lang === "ru" ? "Привет, Азиз" : "Salom, Aziz"}</b><span className="lp-chip">🔥 12</span></div>
            <div className="lp-card gold"><small>{lang === "ru" ? "ФРАЗА ДНЯ" : "KUN SOʻZI"}</small><p>{lang === "ru" ? "Диван тебя любит, но результат ждёт тебя 💪" : "Divan seni sevadi, lekin natija seni kutyapti 💪"}</p></div>
            <div className="lp-card"><small>{lang === "ru" ? "ТРЕНИРОВКА НА СЕГОДНЯ" : "BUGUNGI MASHGʻULOT"}</small><b>{lang === "ru" ? "Всё тело — А" : "Butun tana — A"}</b><div className="lp-bar"><i style={{ width: "62%" }} /></div></div>
            <div className="lp-grid">
              <div className="lp-card"><small>kcal</small><b>1 840</b></div>
              <div className="lp-card"><small>{lang === "ru" ? "белок" : "oqsil"}</small><b>118 g</b></div>
              <div className="lp-card"><small>{lang === "ru" ? "вода" : "suv"}</small><b>1,6 L</b></div>
            </div>
            <div className="lp-start">{lang === "ru" ? "▶ Начать тренировку" : "▶ Mashgʻulotni boshlash"}</div>
          </div>
        </div>
      </section>

      <section id="features" className="lp-sec">
        <h2>{d.featT}</h2>
        <div className="lp-feats">{d.feats.map(([i, h, p]) => <div key={h} className="lp-feat"><span>{i}</span><h3>{h}</h3><p>{p}</p></div>)}</div>
      </section>

      <section className="lp-sec">
        <h2>{d.howT}</h2>
        <div className="lp-how">{d.how.map(([h, p], i) => <div key={h}><em>{i + 1}</em><h3>{h}</h3><p>{p}</p></div>)}</div>
      </section>

      <section id="pricing" className="lp-sec">
        <h2>{d.priceT}</h2>
        <p className="lp-sub">{d.priceSub}</p>
        <div className="lp-tiers">
          {d.tiers.map(([n, p, f], i) => (
            <div key={n as string} className={"lp-tier" + (i === 2 ? " hl" : "")}>
              {i === 2 && <span className="lp-badge">{d.popular}</span>}
              <h3>{n}</h3>
              <p className="lp-price">{p}<small> {lang === "ru" ? "сум" : "soʻm"}{d.month}</small></p>
              <ul>{(f as string[]).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
        <p className="lp-sub" style={{ margin: "20px 0 0" }}>{d.yearly}</p>
      </section>

      <section id="partners" className="lp-sec lp-partner">
        <div>
          <h2>{d.partT}</h2>
          <p className="lp-lead">{d.partLead}</p>
          <a className="lp-btn" href={PARTNER} target="_blank" rel="noreferrer">🤝 {d.partCta}</a>
        </div>
        <div className="lp-pts">{d.partPts.map(([b, s]) => <div key={s}><b>{b}</b><span>{s}</span></div>)}</div>
      </section>

      <section id="faq" className="lp-sec lp-faq">
        <h2>{d.faqT}</h2>
        {d.faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </section>

      <section className="lp-final">
        <h2>{d.finalT}</h2>
        <p>{d.finalSub}</p>
        <div className="lp-ctas center">
          <a className="lp-btn" href={BOT} target="_blank" rel="noreferrer">✈ {d.cta1}</a>
          <button className="lp-btn ghost" onClick={() => goWeb("#app")}>{d.cta2}</button>
        </div>
      </section>

      <footer className="lp-foot"><Shield size={22} /> {d.foot} · @Spartafit_bot · © 2026</footer>
    </div>
  );
}
