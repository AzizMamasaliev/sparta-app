// Partner cabinet: a trainer / blogger / gym sees only their own clients, channels and income.
import { useState } from "react";
import { CoachTab } from "./Coach";
import { useQuery } from "../api";
import { toast } from "../store";
import { haptic } from "../tg";
import { useLang } from "../i18n";
import { ErrorBox, Loading, Section, TopBar } from "../ui";

type Any = any;
const nf = (n: unknown) => Number(n ?? 0).toLocaleString("ru-RU");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

const D = {
  title: ["Hamkor kabineti", "Кабинет партнёра"],
  clients: ["Mijozlar", "Люди"],
  overview: ["Umumiy", "Обзор"],
  money: ["Daromad", "Доход"],
  links: ["Havolalar", "Ссылки"],
  brought: ["Jami olib kelgan", "Привели всего"],
  newp: ["Yangi", "Новые"],
  active: ["Faol 7 kun", "Активны 7 дн."],
  premium: ["Premium hozir", "Premium сейчас"],
  paid: ["Toʻlagan", "Платили"],
  inactive: ["14+ kun kirmagan", "Не заходят 14+ дн."],
  workouts: ["Mashgʻulotlar", "Тренировок"],
  revenue: ["Mijozlaringiz tushumi", "Выручка Ваших клиентов"],
  share: ["Sizning ulushingiz", "Ваша доля"],
  channels: ["Qaysi havola yaxshi ishlaydi", "Какая ссылка работает лучше"],
  churn: ["Nega ketishmoqda", "Почему уходят"],
  feedback: ["Mijozlar fikri", "Отзывы клиентов"],
  copy: ["Havola nusxalandi", "Ссылка скопирована"],
  linksHint: ["Bitta havolani profilingizga qoʻying — u doimiy. Mijozlar uni doʻstlariga ham yuborishi mumkin.", "Поставьте ссылку в шапку профиля один раз — она постоянная. Клиенты могут пересылать её друзьям, они тоже станут Вашими."],
  all: ["Hammasi", "Все"],
  onlyActive: ["Faol", "Активные"],
  gone: ["Yoʻqolgan", "Пропали"],
  noOnb: ["Anketasiz", "Без анкеты"],
  seen: ["Oxirgi marta", "Был"],
  w30: ["30 kunda mashgʻulot", "тренировок за 30 дн."],
  empty: ["Hozircha mijoz yoʻq. Havolangizni Reels va profilga qoʻying.", "Пока нет клиентов. Поставьте ссылку в Reels и в шапку профиля."],
} as const;

const GOAL: Record<string, [string, string]> = { lose: ["Ozish", "Похудеть"], gain: ["Massa", "Масса"], tone: ["Relyef", "Рельеф"], health: ["Salomatlik", "Здоровье"], strength: ["Kuch", "Сила"] };
const CHURN: Record<string, [string, string]> = {
  bug: ["Xatolik", "Ошибка"], payment_access: ["Toʻlov / kirish", "Оплата / доступ"], trainer: ["Murabbiy / dastur", "Тренер / программа"], price: ["Qimmat", "Дорого"],
  no_result: ["Natija yoʻq", "Нет результата"], no_time: ["Vaqt yoʻq", "Нет времени"], other_app: ["Boshqa ilova", "Другое приложение"], other: ["Boshqa", "Другое"],
};

function Kpi({ v, l, hint }: { v: unknown; l: string; hint?: string }) {
  return <div className="kpi"><b>{typeof v === "number" ? nf(v) : String(v ?? "—")}</b><span>{l}{hint && <><br /><i className="dim">{hint}</i></>}</span></div>;
}

export default function PartnerCabinet() {
  const L = useLang() === "ru" ? 1 : 0;
  const tr = (k: keyof typeof D) => D[k][L];
  const [tab, setTab] = useState<"overview" | "clients" | "links" | "vip">("overview");
  const [days, setDays] = useState(30);
  const { data, error, refetch } = useQuery<Any>(`/partner/overview?days=${days}`, 60_000);
  return (
    <div className="screen">
      <TopBar title={data?.partner?.name ?? tr("title")} />
      <div className="seg">
        {(["overview", "clients", "vip", "links"] as const).map((id) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => (haptic.select(), setTab(id))}>{id === "vip" ? "VIP" : tr(id)}</button>
        ))}
      </div>
      {error && <div className="mt16"><ErrorBox onRetry={refetch} /></div>}
      {!data && !error && <div className="mt16"><Loading /></div>}
      {data && tab === "overview" && <Overview data={data} days={days} setDays={setDays} tr={tr} L={L} />}
      {tab === "clients" && <Clients tr={tr} L={L} />}
      {tab === "vip" && <CoachTab />}
      {data && tab === "links" && (
        <Section title={tr("links")}>
          <p className="small muted mb8">{tr("linksHint")}</p>
          <div className="col">
            {(data.links ?? []).map((l: Any) => (
              <button key={l.channel} className="list-item" onClick={() => (navigator.clipboard?.writeText(l.url), haptic.ok(), toast(tr("copy")))}>
                <span className="grow"><b>{l.channel}</b><span className="xs muted" style={{ display: "block", wordBreak: "break-all" }}>{l.url}</span></span>
              </button>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function Overview({ data, days, setDays, tr, L }: Any) {
  const t = data.totals, m = data.money;
  return (
    <>
      <div className="chips mt12">
        {[7, 30, 90, 365].map((d) => <button key={d} className={"chip" + (days === d ? " on" : "")} onClick={() => setDays(d)}>{d === 365 ? (L ? "Год" : "Yil") : `${d} ${L ? "дн." : "kun"}`}</button>)}
      </div>
      <Section title={tr("clients")}>
        <div className="grid3">
          <Kpi v={t.users} l={tr("brought")} />
          <Kpi v={t.new_period} l={tr("newp")} />
          <Kpi v={t.active_7d} l={tr("active")} hint={pct(t.active_7d, t.users)} />
          <Kpi v={t.premium_now} l={tr("premium")} hint={pct(t.premium_now, t.users)} />
          <Kpi v={t.paid_ever} l={tr("paid")} />
          <Kpi v={t.inactive_14d} l={tr("inactive")} />
        </div>
      </Section>
      <Section title={tr("money")}>
        <div className="grid2">
          <Kpi v={`⭐ ${nf(m.stars)}`} l={`${tr("revenue")}${m.uzs ? ` · ${nf(m.uzs)} сум` : ""}`} />
          <Kpi v={`⭐ ${nf(m.trainer_share_stars)}`} l={`${tr("share")} (${data.partner.share_pct}%)${m.trainer_share_uzs ? ` · ${nf(m.trainer_share_uzs)} сум` : ""}`} />
        </div>
      </Section>
      {(data.channels ?? []).length > 0 && (
        <Section title={tr("channels")}>
          {data.channels.map((c: Any) => (
            <div key={c.channel} className="small row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
              <span>{c.channel === "—" ? "—" : c.channel}</span><span className="dim">{c.users} · {tr("active")}: {c.active_7d} · {tr("paid")}: {c.paid}</span>
            </div>
          ))}
        </Section>
      )}
      {Object.keys(data.churn ?? {}).length > 0 && (
        <Section title={tr("churn")}>
          {Object.entries(data.churn).map(([k, v]) => (
            <div key={k} className="small row between" style={{ padding: "6px 0" }}><span>{CHURN[k]?.[L] ?? k}</span><b>{String(v)}</b></div>
          ))}
        </Section>
      )}
      {(data.feedback ?? []).length > 0 && (
        <Section title={tr("feedback")}>
          {data.feedback.map((f: Any) => <div key={f.id} className="card tight mb8">{f.rating ? "★".repeat(f.rating) : ""}<p className="small mt4">{f.text}</p></div>)}
        </Section>
      )}
    </>
  );
}

function Clients({ tr, L }: Any) {
  const [filter, setFilter] = useState("all");
  const { data, error, refetch } = useQuery<Any>(`/partner/clients?filter=${filter}`, 60_000);
  const F: [string, string][] = [["all", tr("all")], ["active", tr("onlyActive")], ["inactive", tr("gone")], ["premium", "Premium"], ["no_onboarding", tr("noOnb")]];
  const ago = (iso: string) => {
    const d = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
    return d <= 0 ? (L ? "сегодня" : "bugun") : `${d} ${L ? "дн. назад" : "kun oldin"}`;
  };
  return (
    <>
      <div className="chips mt12">{F.map(([id, l]) => <button key={id} className={"chip" + (filter === id ? " on" : "")} onClick={() => setFilter(id)}>{l}</button>)}</div>
      {error && <div className="mt16"><ErrorBox onRetry={refetch} /></div>}
      {!data && !error && <div className="mt16"><Loading h={56} n={5} /></div>}
      {data && data.clients.length === 0 && <p className="small muted mt16">{tr("empty")}</p>}
      <div className="col mt12">
        {(data?.clients ?? []).map((c: Any) => (
          <div key={c.id} className="card tight">
            <div className="row between"><b>{c.first_name ?? "—"}</b>{c.premium && <span className="xs gold">Premium</span>}</div>
            <div className="xs muted mt4">
              {[c.goal && GOAL[c.goal]?.[L], `${c.workouts_30d} ${tr("w30")}`, c.channel, !c.onboarded && tr("noOnb")].filter(Boolean).join(" · ")}
            </div>
            <div className="xs dim">{tr("seen")}: {ago(c.last_seen_at)}</div>
          </div>
        ))}
      </div>
    </>
  );
}
