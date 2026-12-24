// Owner admin panel (Russian only). Visible to users with is_admin = true.
import { useState } from "react";
import { api, invalidate, useQuery } from "../api";
import { go, toast } from "../store";
import { haptic, openTgLink } from "../tg";
import { ErrorBox, Icon, Loading, Section, Sheet, TopBar } from "../ui";

type Any = any;
const nf = (n: unknown) => Number(n ?? 0).toLocaleString("ru-RU");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const ago = (iso?: string) => {
  if (!iso) return "—";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${m} мин назад`;
  if (m < 1440) return `${Math.round(m / 60)} ч назад`;
  return `${Math.round(m / 1440)} дн. назад`;
};
const dt = (iso?: string) => (iso ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

const GOALS: Record<string, string> = { lose: "Похудеть", gain: "Масса", tone: "Рельеф", health: "Здоровье", strength: "Сила" };
const CHURN: Record<string, string> = {
  bug: "Ошибка / баг", payment_access: "Оплата или доступ", trainer: "Не устроил тренер", price: "Дорого",
  no_result: "Нет результата", no_time: "Нет времени", other_app: "Другое приложение", other: "Другое",
};
const FB_KIND: Record<string, string> = { idea: "💡 Идея", bug: "🐞 Ошибка", inconvenience: "😕 Неудобно", trainer: "🏋️ Тренер", praise: "❤️ Похвала", other: "💬 Другое" };
const FB_STATUS: Record<string, string> = { new: "Новые", in_progress: "В работе", done: "Готово", rejected: "Отклонено" };
const EVENT: Record<string, string> = {
  signup: "Регистрация", bot_start: "Открыл бота", onboarding_done: "Прошёл анкету", app_open: "Открыл приложение",
  workout_start: "Начал тренировку", workout_done: "Завершил тренировку", food_log: "Запись еды", program_start: "Начал программу",
  paywall_view: "Открыл экран Premium", checkout_open: "Перешёл к оплате", trial_start: "Пробный период", payment_success: "Оплатил",
  payment_fail: "Ошибка оплаты", sub_expired: "Подписка закончилась", churn_answer: "Ответил, почему ушёл", feedback_sent: "Оставил отзыв",
  free_limit_hit: "Упёрся в лимит Free", invite_share: "Пригласил друга",
};
const TIERS: [string, string, number][] = [["gym_trainer", "Тренер из зала", 50], ["blogger", "Фитнес-блогер", 60], ["big_blogger", "Крупный блогер", 70], ["vip", "VIP", 80]];

type TabId = "overview" | "users" | "partners" | "vip" | "sources" | "feedback" | "churn" | "errors" | "system";
const TABS: [TabId, string][] = [["overview", "Обзор"], ["users", "Люди"], ["partners", "Партнёры"], ["vip", "VIP"], ["sources", "Источники"], ["feedback", "Отзывы"], ["churn", "Отказы"], ["errors", "Ошибки"], ["system", "Система"]];

// Remember the tab and filters while the owner opens a user / partner card and comes back
const st = { tab: "overview" as TabId, days: 7, filter: "all" };

export default function Admin() {
  const [tab, setTabRaw] = useState<TabId>(st.tab);
  const [days, setDaysRaw] = useState(st.days);
  const [filter, setFilterRaw] = useState(st.filter);
  const setTab = (v: TabId) => setTabRaw((st.tab = v));
  const setDays = (v: number) => setDaysRaw((st.days = v));
  const setFilter = (v: string) => setFilterRaw((st.filter = v));
  const openUsers = (f: string) => (haptic.select(), setFilter(f), setTab("users"));
  return (
    <div className="screen">
      <TopBar title="Админ-панель" />
      <div className="chips mt8">
        {TABS.map(([id, label]) => (
          <button key={id} className={"chip" + (tab === id ? " on" : "")} onClick={() => (haptic.select(), setTab(id))}>{label}</button>
        ))}
      </div>
      {(tab === "overview" || tab === "sources" || tab === "partners") && (
        <div className="seg mt12">
          {[1, 7, 30, 90].map((d) => (
            <button key={d} className={days === d ? "on" : ""} onClick={() => (haptic.select(), setDays(d))}>{d === 1 ? "Сутки" : `${d} дн.`}</button>
          ))}
        </div>
      )}
      {tab === "overview" && <Overview days={days} openUsers={openUsers} />}
      {tab === "users" && <Users filter={filter} setFilter={setFilter} days={days} />}
      {tab === "partners" && <Partners days={days} />}
      {tab === "sources" && <Sources days={days} />}
      {tab === "feedback" && <Feedback />}
      {tab === "churn" && <Churn />}
      {tab === "errors" && <Errors />}
      {tab === "vip" && <VipBoard />}
      {tab === "system" && <SystemTab />}
    </div>
  );
}

function useOverview(days: number) {
  return useQuery<Any>(`/admin/overview?days=${days}`, 60_000);
}

function Kpi({ v, l, hint, onClick }: { v: unknown; l: string; hint?: string; onClick?: () => void }) {
  const body = <><b>{typeof v === "number" ? nf(v) : String(v ?? "—")}</b><span>{l}{hint && <><br /><i className="dim">{hint}</i></>}{onClick && <span className="gold"> ›</span>}</span></>;
  return onClick ? <button className="kpi" style={{ textAlign: "left" }} onClick={onClick}>{body}</button> : <div className="kpi">{body}</div>;
}

function Bars({ rows }: { rows: [string, number, string?][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="col" style={{ gap: 8 }}>
      {rows.map(([label, v, extra]) => (
        <div key={label}>
          <div className="row between small"><span>{label}</span><b>{nf(v)}{extra ? <span className="dim"> · {extra}</span> : null}</b></div>
          <div className="progress mt4"><i style={{ width: `${(v / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function Overview({ days, openUsers }: { days: number; openUsers: (f: string) => void }) {
  const { data: o, error, refetch } = useOverview(days);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!o) return <div className="mt16"><Loading /></div>;
  const t = o.totals, p = o.period, f = o.funnel;
  const daily: Any[] = o.daily ?? [];
  const maxD = Math.max(1, ...daily.map((d) => Math.max(d.new, d.active)));
  return (
    <>
      <Section title="Пользователи сейчас">
        <div className="grid3">
          <Kpi v={t.users} l="Всего" onClick={() => openUsers("all")} />
          <Kpi v={t.active_7d} l="Активны 7 дн." hint={pct(t.active_7d, t.users)} onClick={() => openUsers("active")} />
          <Kpi v={t.inactive_14d} l="Неактивны 14+ дн." onClick={() => openUsers("inactive")} />
          <Kpi v={t.premium_now} l="Premium сейчас" onClick={() => openUsers("premium")} />
          <Kpi v={t.paid_ever} l="Платили" onClick={() => openUsers("paid")} />
          <Kpi v={t.blocked_bot} l="Заблокировали бота" onClick={() => openUsers("blocked")} />
        </div>
      </Section>

      <Section title={days === 1 ? "За сутки" : `За ${days} дн.`}>
        <div className="grid3">
          <Kpi v={p.new_users} l="Новые" onClick={() => openUsers("new")} />
          <Kpi v={p.onboarded} l="Анкета" />
          <Kpi v={p.workouts} l="Тренировок" />
          <Kpi v={p.food_logs} l="Записей еды" />
          <Kpi v={p.paywall_views} l="Экран Premium" />
          <Kpi v={p.trials} l="Пробных" />
          <Kpi v={p.payments} l="Оплат" />
          <Kpi v={`⭐ ${nf(p.revenue_stars)}`} l={`${nf(p.revenue_uzs)} сум`} />
          <Kpi v={p.churned} l="Ушли" />
        </div>
      </Section>

      {daily.length > 1 && (
        <Section title="По дням: новые и активные">
          <div className="card">
            <div className="row" style={{ alignItems: "flex-end", gap: 3, height: 110 }}>
              {daily.map((d) => (
                <div key={d.day} className="grow" title={`${d.day}: новые ${d.new}, активные ${d.active}`} style={{ display: "flex", gap: 1, alignItems: "flex-end", height: "100%" }}>
                  <i style={{ flex: 1, height: `${(d.active / maxD) * 100}%`, minHeight: d.active ? 3 : 0, background: "var(--s3)", borderRadius: 3 }} />
                  <i style={{ flex: 1, height: `${(d.new / maxD) * 100}%`, minHeight: d.new ? 3 : 0, background: "var(--gold)", borderRadius: 3 }} />
                </div>
              ))}
            </div>
            <div className="row between xs dim mt8"><span>{daily[0].day.slice(5)}</span><span><b className="gold">■</b> новые · <b>■</b> активные</span><span>{daily[daily.length - 1].day.slice(5)}</span></div>
          </div>
        </Section>
      )}

      <Section title="Воронка новых пользователей">
        <div className="card">
          <Bars rows={[
            ["Запустили бота", f.started],
            ["Прошли анкету", f.onboarded, pct(f.onboarded, f.started)],
            ["Первая тренировка", f.first_workout, pct(f.first_workout, f.started)],
            ["Открыли Premium", f.paywall, pct(f.paywall, f.started)],
            ["Оплатили", f.paid, pct(f.paid, f.started)],
          ]} />
        </div>
      </Section>

      <Section title="Аудитория">
        <div className="grid3">
          <Kpi v={t.avg_age ?? "—"} l="Средний возраст" />
          <Kpi v={`${nf(t.male)} / ${nf(t.female)}`} l="Муж / жен" />
          <Kpi v={`${nf(t.lang_uz)} / ${nf(t.lang_ru)}`} l="uz / ru" />
        </div>
        <div className="card mt12">
          <div className="caps mb8">Возраст</div>
          <Bars rows={["<18", "18-24", "25-34", "35-44", "45+"].map((k) => [k, o.ages?.[k] ?? 0] as [string, number])} />
        </div>
        <div className="card mt12">
          <div className="caps mb8">Цели</div>
          <Bars rows={Object.entries(o.goals ?? {}).sort((a: Any, b: Any) => b[1] - a[1]).map(([k, v]) => [GOALS[k] ?? k, v as number])} />
        </div>
      </Section>
    </>
  );
}

const FILTERS: [string, string][] = [
  ["all", "Все"], ["new", "Новые"], ["active", "Активные"], ["inactive", "Неактивные 14+ дн."], ["premium", "Premium"], ["paid", "Платили"],
  ["free", "Free"], ["no_onboarding", "Без анкеты"], ["blocked", "Заблокировали бота"],
];
const FILTER_HINT: Record<string, string> = {
  blocked: "Бот им писать не может. Связаться можно напрямую, если у человека есть @username.",
  inactive: "Не заходили 14+ дней. Спросите через бота, что помешало, — это лучший источник улучшений.",
  paid: "Платили хотя бы раз. Спросите, что нравится и что улучшить.",
  no_onboarding: "Открыли бота, но не прошли анкету — потеряны на первом шаге.",
};

function Users({ filter, setFilter, days }: { filter: string; setFilter: (f: string) => void; days: number }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const { data, error, refetch } = useQuery<Any>(`/admin/users?filter=${filter}&days=${days}&q=${encodeURIComponent(query)}`, 30_000);
  const year = new Date().getFullYear();
  return (
    <>
      <div className="row gap8 mt12">
        <input className="input grow" value={q} placeholder="Имя, @username или Telegram ID" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && setQuery(q.trim())} />
        <button className="btn dark sm" onClick={() => setQuery(q.trim())}><Icon name="search" size={18} /></button>
      </div>
      <div className="chips mt12">
        {FILTERS.map(([id, l]) => <button key={id} className={"chip" + (filter === id ? " on" : "")} onClick={() => setFilter(id)}>{l}</button>)}
      </div>
      {FILTER_HINT[filter] && <p className="xs muted mt8">{FILTER_HINT[filter]}</p>}
      {error && <div className="mt16"><ErrorBox onRetry={refetch} /></div>}
      {!data && !error && <div className="mt16"><Loading h={64} n={5} /></div>}
      {data && (
        <div className="col mt12">
          <p className="xs dim">Найдено: {data.users.length}{data.users.length === 100 ? " (показаны первые 100)" : ""}</p>
          {data.users.map((u: Any) => {
            const pr = u.profiles;
            const age = pr?.birth_year ? year - pr.birth_year : null;
            return (
              <button key={u.id} className="list-item" onClick={() => go({ name: "adminUser", id: u.id })}>
                <div className="grow">
                  <div className="row gap8"><b className="ellipsis">{u.first_name ?? "—"}</b>{u.username && <span className="xs dim">@{u.username}</span>}
                    {u.premium && <span className="chip on" style={{ height: 22, padding: "0 8px", fontSize: 11 }}>{u.premium === "trial" ? "Пробный" : "Premium"}</span>}
                  </div>
                  <div className="xs muted mt4">
                    {[age && `${age} лет`, pr?.goal && GOALS[pr.goal], u.partners?.name ? `тренер: ${u.partners.name}` : u.first_source ? `источник: ${u.first_source}` : "органика",
                      pr?.onboarding_done_at ? null : "без анкеты"].filter(Boolean).join(" · ")}
                  </div>
                  <div className="xs dim">Был: {ago(u.last_seen_at)} · с {new Date(u.created_at).toLocaleDateString("ru-RU")}{u.blocked_bot ? " · заблокировал бота" : ""}</div>
                </div>
                <Icon name="chevron" size={18} className="dim" />
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

const TEMPLATES: [string, string][] = [
  ["Почему ушли", "Здравствуйте! Это команда SPARTA. Вы давно не заходили — подскажите, пожалуйста, что помешало? Может, было неудобно, что-то не работало или не подошёл тренер? Ваш ответ очень поможет нам стать лучше 🙏"],
  ["Что улучшить", "Здравствуйте! Это команда SPARTA. Спасибо, что тренируетесь с нами 💪 Подскажите, что Вам нравится в приложении и что стоит улучшить?"],
  ["Почему не Premium", "Здравствуйте! Это команда SPARTA. Подскажите, пожалуйста, что помешало оформить Premium: цена, способ оплаты или чего-то не хватило?"],
];

function MessageSheet({ open, onClose, user }: { open: boolean; onClose: () => void; user: Any }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api("POST", `/admin/users/${user.id}/message`, { text });
      haptic.ok();
      toast("Сообщение отправлено от имени бота");
      setText("");
      onClose();
    } catch (e: Any) {
      toast(e?.code === "blocked" ? "Пользователь заблокировал бота — сообщение не дошло" : "Не получилось отправить");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h2>Сообщение от бота</h2>
      <p className="small muted mt8">Придёт пользователю от @Spartafit_bot. Ответ попадёт в поддержку.</p>
      <div className="chips mt12" style={{ flexWrap: "wrap" }}>
        {TEMPLATES.map(([l, tx]) => <button key={l} className="chip" onClick={() => setText(tx)}>{l}</button>)}
      </div>
      <textarea className="input mt12" maxLength={3500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Текст сообщения" />
      <button className="btn gold mt12" disabled={busy || !text.trim()} onClick={send}>Отправить</button>
    </Sheet>
  );
}

export function AdminUser({ id }: { id: string }) {
  const { data, error, refetch } = useQuery<Any>(`/admin/users/${id}`, 30_000);
  const [days, setDays] = useState(30);
  const [msg, setMsg] = useState(false);
  const u = data?.user, p = u?.profiles;
  async function grant() {
    try {
      await api("POST", "/admin/grant", { tg_id: u.tg_id, days });
      haptic.ok();
      toast(`Premium на ${days} дн. выдан`);
      invalidate("/admin");
    } catch {
      toast("Не получилось выдать Premium");
    }
  }
  return (
    <div className="screen">
      <TopBar title={u?.first_name ?? "Пользователь"} />
      {error && <ErrorBox onRetry={refetch} />}
      {!data && !error && <Loading />}
      {u && (
        <>
          <div className="card">
            <div className="row between"><b>{u.first_name} {u.last_name ?? ""}</b>{u.username && <button className="small gold" onClick={() => openTgLink(`https://t.me/${u.username}`)}>@{u.username}</button>}</div>
            <div className="xs muted mt4">Telegram ID: {u.tg_id} · язык: {u.lang} · с {new Date(u.created_at).toLocaleDateString("ru-RU")}</div>
            <div className="xs muted">Был: {ago(u.last_seen_at)} · тренировок: {data.workouts}</div>
            <div className="xs muted">Источник: {u.partners?.name ? `${u.partners.name} (${u.partners.code})` : u.first_source ?? "органика"}{u.first_channel ? ` / ${u.first_channel}` : ""}</div>
            {u.blocked_bot && <div className="xs mt4" style={{ color: "var(--red, #e5484d)" }}>⛔ Заблокировал бота{u.blocked_at ? ` ${dt(u.blocked_at)}` : ""}</div>}
          </div>
          <AdminCoach userId={id} />
          <Section title="Связаться">
            <div className="row gap8">
              {u.username
                ? <button className="btn gold sm grow" onClick={() => openTgLink(`https://t.me/${u.username}`)}>Написать @{u.username}</button>
                : <span className="xs muted grow">Нет @username — написать напрямую нельзя</span>}
              {!u.blocked_bot && <button className="btn dark sm grow" onClick={() => setMsg(true)}>Через бота</button>}
            </div>
            <p className="xs dim mt8">
              {u.blocked_bot ? "Бот этому человеку писать не может." : "Через бота можно спросить, что не понравилось или что улучшить. Шаблоны есть внутри."}
            </p>
          </Section>
          <MessageSheet open={msg} onClose={() => setMsg(false)} user={u} />
          {p && (
            <Section title="Анкета">
              <div className="grid3">
                <Kpi v={p.birth_year ? new Date().getFullYear() - p.birth_year : "—"} l="Возраст" />
                <Kpi v={p.sex === "male" ? "Муж" : p.sex === "female" ? "Жен" : "—"} l="Пол" />
                <Kpi v={GOALS[p.goal] ?? "—"} l="Цель" />
                <Kpi v={p.weight_kg ?? "—"} l="Вес, кг" />
                <Kpi v={p.height_cm ?? "—"} l="Рост, см" />
                <Kpi v={p.days_per_week ?? "—"} l="Дн/нед" />
              </div>
            </Section>
          )}
          <Section title="Подписка">
            {(data.subscriptions ?? []).length === 0 && <p className="small muted">Подписок не было</p>}
            {(data.subscriptions ?? []).map((s: Any) => (
              <div key={s.id} className="small row between"><span>{s.status} · {s.provider}</span><span className="dim">до {dt(s.current_period_end)}</span></div>
            ))}
            {(data.payments ?? []).map((p: Any) => (
              <div key={p.id} className="small row between"><span>💳 {p.amount} {p.currency} · {p.status}</span><span className="dim">{dt(p.paid_at ?? p.created_at)}</span></div>
            ))}
            <div className="row gap8 mt12">
              <select className="input" style={{ width: 110 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[3, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} дн.</option>)}
              </select>
              <button className="btn gold sm grow" onClick={grant}>Выдать Premium</button>
            </div>
          </Section>
          {(data.churn ?? []).length > 0 && (
            <Section title="Почему ушёл">
              {data.churn.map((c: Any) => <div key={c.id} className="card tight mb8"><b>{CHURN[c.reason] ?? c.reason}</b>{c.comment && <p className="small mt4">«{c.comment}»</p>}</div>)}
            </Section>
          )}
          {(data.feedback ?? []).length > 0 && (
            <Section title="Отзывы">
              {data.feedback.map((f: Any) => <div key={f.id} className="card tight mb8"><b>{FB_KIND[f.kind]}</b>{f.rating ? ` · ${"★".repeat(f.rating)}` : ""}<p className="small mt4">{f.text}</p></div>)}
            </Section>
          )}
          <Section title="Последние действия">
            {(data.events ?? []).length === 0 && <p className="small muted">Пока нет событий</p>}
            {(data.events ?? []).map((e: Any, i: number) => (
              <div key={i} className="small row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                <span>{EVENT[e.kind] ?? e.kind}</span><span className="dim">{dt(e.created_at)}</span>
              </div>
            ))}
          </Section>
        </>
      )}
    </div>
  );
}

function Sources({ days }: { days: number }) {
  const { data: o, error, refetch } = useOverview(days);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!o) return <div className="mt16"><Loading /></div>;
  const src: Any[] = o.sources ?? [];
  return (
    <>
      <Section title={`Откуда пришли (${days === 1 ? "сутки" : days + " дн."})`}>
        {src.length === 0 && <p className="small muted">Новых пользователей за период нет</p>}
        <div className="col">
          {src.map((s) => (
            <div key={s.source + s.channel} className="card tight">
              <div className="row between"><b>{s.source === "organic" ? "Без метки (органика)" : s.source === "own" ? "Наш канал" : s.source === "referral" ? "Приглашение друга" : s.source}{s.channel !== "—" ? ` · ${s.channel}` : ""}</b><b className="gold">{nf(s.users)}</b></div>
              <div className="xs muted mt4">анкета {nf(s.onboarded)} ({pct(s.onboarded, s.users)}) · активны {nf(s.active_7d)} · оплатили {nf(s.paid)} ({pct(s.paid, s.users)})</div>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function AddTrainer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [insta, setInsta] = useState("");
  const [tier, setTier] = useState("gym_trainer");
  const [kind, setKind] = useState("trainer");
  const [links, setLinks] = useState<Any[] | null>(null);
  const share = TIERS.find((x) => x[0] === tier)![2];
  async function save() {
    try {
      const r = await api<Any>("POST", "/admin/trainers", { name, code, instagram: insta, tier, share_pct: share, kind });
      haptic.ok();
      setLinks(r.links);
      invalidate("/admin");
    } catch (e: Any) {
      toast(e?.code === "code_taken" ? "Такой код уже занят" : "Проверьте имя и код (от 3 латинских букв)");
    }
  }
  const close = () => (setLinks(null), setName(""), setCode(""), setInsta(""), onClose());
  return (
    <Sheet open={open} onClose={close}>
      {!links ? (
        <>
          <h2>Новый партнёр</h2>
          <input className="input mt16" value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя или название: Алишер Каримов, зал Lemonfit" />
          <input className="input mt8" style={{ textTransform: "uppercase" }} value={code} onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} placeholder="Код латиницей, например ALISHER" />
          <input className="input mt8" value={insta} onChange={(e) => setInsta(e.target.value)} placeholder="Instagram, например @alisher_fit" />
          <div className="chips mt12">
            {KINDS.slice(1).map(([id, l]) => <button key={id} className={"chip" + (kind === id ? " on" : "")} onClick={() => setKind(id)}>{l}</button>)}
          </div>
          <div className="chips mt8">
            {TIERS.map(([id, l, s]) => <button key={id} className={"chip" + (tier === id ? " on" : "")} onClick={() => setTier(id)}>{l} · {s}%</button>)}
          </div>
          <p className="xs dim mt8">Доля тренера: {share}% от чистой выручки. Можно изменить позже.</p>
          <button className="btn gold mt16" disabled={!name.trim() || code.length < 3} onClick={save}>Создать и получить ссылки</button>
        </>
      ) : (
        <>
          <h2>Готово ✅</h2>
          <p className="small muted mt8">Отправьте тренеру ссылки. По ним видно, откуда пришёл каждый клиент.</p>
          <div className="col mt12">
            {links.map((l) => (
              <button key={l.channel} className="list-item" onClick={() => (navigator.clipboard?.writeText(l.url), haptic.ok(), toast("Ссылка скопирована"))}>
                <span className="grow"><b>{l.channel}</b><span className="xs muted" style={{ display: "block", wordBreak: "break-all" }}>{l.url}</span></span>
                <Icon name="plus" size={16} className="dim" />
              </button>
            ))}
          </div>
          <button className="btn dark mt16" onClick={close}>Закрыть</button>
        </>
      )}
    </Sheet>
  );
}

function Feedback() {
  const [status, setStatus] = useState("new");
  const { data, error, refetch } = useQuery<Any>(`/admin/feedback?status=${status}`, 20_000);
  async function set(id: number, s: string) {
    await api("PATCH", `/admin/feedback/${id}`, { status: s }).catch(() => toast("Не сохранилось"));
    haptic.ok();
    invalidate("/admin/feedback");
  }
  return (
    <>
      <div className="chips mt12">
        {[...Object.entries(FB_STATUS), ["all", "Все"]].map(([id, l]) => <button key={id} className={"chip" + (status === id ? " on" : "")} onClick={() => setStatus(id)}>{l}</button>)}
      </div>
      {error && <div className="mt16"><ErrorBox onRetry={refetch} /></div>}
      {!data && !error && <div className="mt16"><Loading h={90} /></div>}
      {data && data.items.length === 0 && <p className="small muted mt16 center">Здесь пусто</p>}
      <div className="col mt12">
        {(data?.items ?? []).map((f: Any) => (
          <div key={f.id} className="card tight">
            <div className="row between"><b>{FB_KIND[f.kind] ?? f.kind}{f.rating ? ` · ${"★".repeat(f.rating)}` : ""}</b><span className="xs dim">#{f.id} · {dt(f.created_at)}</span></div>
            {f.text && <p className="small mt8" style={{ whiteSpace: "pre-wrap" }}>{f.text}</p>}
            <div className="xs muted mt8">{f.users?.first_name ?? "—"}{f.users?.username ? ` @${f.users.username}` : ""}{f.screen ? ` · экран: ${f.screen}` : ""} · {FB_STATUS[f.status]}</div>
            <div className="row gap8 mt8">
              {f.status !== "in_progress" && <button className="btn dark sm" onClick={() => set(f.id, "in_progress")}>В работу</button>}
              {f.status !== "done" && <button className="btn gold sm" onClick={() => set(f.id, "done")}>Готово</button>}
              {f.status !== "rejected" && <button className="btn ghost sm" onClick={() => set(f.id, "rejected")}>Отклонить</button>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Churn() {
  const { data, error, refetch } = useQuery<Any>("/admin/churn", 30_000);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!data) return <div className="mt16"><Loading /></div>;
  const agg: Record<string, number> = {};
  for (const c of data.items) agg[c.reason] = (agg[c.reason] ?? 0) + 1;
  return (
    <>
      <Section title="Почему уходят">
        {data.items.length === 0 ? <p className="small muted">Ответов пока нет. Бот спрашивает каждого, у кого закончилась подписка или пробный период.</p> : (
          <div className="card"><Bars rows={Object.entries(agg).sort((a, b) => b[1] - a[1]).map(([k, v]) => [CHURN[k] ?? k, v, pct(v, data.items.length)])} /></div>
        )}
      </Section>
      <div className="col mt12">
        {data.items.map((c: Any) => (
          <div key={c.id} className="card tight">
            <div className="row between"><b>{CHURN[c.reason] ?? c.reason}</b><span className="xs dim">{dt(c.created_at)}</span></div>
            {c.comment && <p className="small mt4">«{c.comment}»</p>}
            <div className="xs muted mt4">{c.users?.first_name ?? "—"}{c.users?.username ? ` @${c.users.username}` : ""}{c.context === "inactive" ? " · перестал заходить" : c.was_trial ? " · после пробного" : " · после подписки"}{c.partners?.name ? ` · тренер ${c.partners.name}` : ""}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function Errors() {
  const { data, error, refetch } = useQuery<Any>("/admin/errors", 30_000);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!data) return <div className="mt16"><Loading /></div>;
  if (data.items.length === 0) return <p className="small muted mt16 center">✅ Ошибок нет</p>;
  return (
    <div className="col mt12">
      {data.items.map((e: Any) => (
        <div key={e.id} className="card tight">
          <div className="row between"><b className="small">[{e.source}] {e.path ?? e.code ?? ""}</b><span className="xs dim">{dt(e.created_at)}</span></div>
          <p className="xs muted mt4" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{(e.message ?? "").slice(0, 400)}</p>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
// Partners: trainers, bloggers, gyms, shops
// ---------------------------------------------------------------------
const KINDS: [string, string][] = [["all", "Все"], ["trainer", "Тренеры"], ["blogger", "Блогеры"], ["gym", "Залы"], ["shop", "Магазины"], ["other", "Другие"]];
const KIND1: Record<string, string> = { trainer: "Тренер", blogger: "Блогер", gym: "Спортзал", shop: "Магазин", other: "Партнёр" };
const SORTS: [string, string][] = [["revenue", "По выручке"], ["active", "По активным"], ["users", "По людям"], ["conv", "По конверсии"], ["churn", "По уходам"]];

/** Simple rules: where a partner needs our help. */
function advice(x: Any): string[] {
  const out: string[] = [];
  const conv = x.users ? x.premium_now / x.users : 0;
  if (x.users === 0) out.push("Пока никого не привёл — помочь с первым постом и ссылкой в шапке профиля.");
  else {
    if (x.users >= 20 && conv < 0.05) out.push("Людей много, платят мало — помочь с оффером: бонус от тренера, личный разбор для Premium.");
    if (x.active_7d / x.users < 0.3) out.push("Мало активных — предложить челлендж или регулярные сторис с тренировками из SPARTA.");
    if (x.churned >= 3 && x.churned > x.premium_now / 2) out.push("Часто уходят — посмотреть причины ухода и отзывы о тренере.");
    if (conv >= 0.15) out.push("Сильная конверсия — разобрать, что он делает, и показать другим тренерам.");
  }
  return out;
}

function Partners({ days }: { days: number }) {
  const { data: o, error, refetch } = useOverview(days);
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("revenue");
  const [add, setAdd] = useState(false);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!o) return <div className="mt16"><Loading /></div>;
  const all: Any[] = o.trainers ?? [];
  const key = (x: Any) => sort === "revenue" ? x.revenue_stars + x.revenue_uzs / 200 : sort === "active" ? x.active_7d : sort === "users" ? x.users
    : sort === "conv" ? (x.users ? x.premium_now / x.users : 0) : x.churned;
  const list = all.filter((x) => kind === "all" || x.kind === kind).sort((a, b) => key(b) - key(a));
  const sum = (f: (x: Any) => number) => list.reduce((s, x) => s + f(x), 0);
  return (
    <>
      <div className="chips mt12">
        {KINDS.map(([id, l]) => <button key={id} className={"chip" + (kind === id ? " on" : "")} onClick={() => setKind(id)}>{l}</button>)}
      </div>
      <div className="grid3 mt12">
        <Kpi v={list.length} l="Партнёров" />
        <Kpi v={sum((x) => x.users)} l="Привели людей" />
        <Kpi v={sum((x) => x.premium_now)} l="Premium сейчас" />
      </div>
      <div className="row between mt16">
        <select className="input" style={{ width: 170, height: 40 }} value={sort} onChange={(e) => setSort(e.target.value)}>
          {SORTS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <button className="btn gold sm" onClick={() => setAdd(true)}>+ Добавить партнёра</button>
      </div>
      {list.length === 0 && <p className="small muted mt16">Партнёров пока нет. Добавьте первого — получите его ссылки с учётом источника.</p>}
      <div className="col mt12">
        {list.map((x, i) => {
          const tips = advice(x);
          return (
            <button key={x.id} className="card tight" style={{ textAlign: "left" }} onClick={() => go({ name: "adminPartner", id: x.id })}>
              <div className="row between">
                <b>{i + 1}. {x.name} <span className="xs dim">{KIND1[x.kind] ?? x.kind} · {x.code}{x.is_active ? "" : " · отключён"}</span></b>
                <span className="small gold">{x.share_pct}% ›</span>
              </div>
              <div className="xs muted mt4">
                привёл {nf(x.users)} · активны {nf(x.active_7d)} · Premium {nf(x.premium_now)} ({pct(x.premium_now, x.users)}) · ушли {nf(x.churned)} · ⭐ {nf(x.revenue_stars)}{x.revenue_uzs ? ` · ${nf(x.revenue_uzs)} сум` : ""}
              </div>
              {tips[0] && <div className="xs mt8" style={{ color: "var(--gold)" }}>💡 {tips[0]}</div>}
            </button>
          );
        })}
      </div>
      <AddTrainer open={add} onClose={() => setAdd(false)} />
    </>
  );
}

const PLAN: Record<string, string> = { premium_month: "Месяц", premium_year: "Год", premium_3m: "3 месяца" };

export function AdminPartner({ id }: { id: string }) {
  const [days, setDays] = useState(30);
  const { data, error, refetch } = useQuery<Any>(`/admin/partners/${id}?days=${days}`, 60_000);
  const p = data?.partner, t = data?.totals, m = data?.money;
  async function patch(body: Any, msg: string) {
    try {
      await api("PATCH", `/admin/partners/${id}`, body);
      haptic.ok();
      toast(msg);
      invalidate("/admin");
    } catch {
      toast("Не сохранилось");
    }
  }
  const daily: Any[] = data?.daily ?? [];
  const maxD = Math.max(1, ...daily.map((d) => d.new));
  return (
    <div className="screen">
      <TopBar title={p?.name ?? "Партнёр"} />
      {error && <ErrorBox onRetry={refetch} />}
      {!data && !error && <Loading />}
      {p && (
        <>
          <div className="card">
            <div className="row between"><b>{p.name}</b><span className="small gold">{p.share_pct}% партнёру</span></div>
            <div className="xs muted mt4">{KIND1[p.kind] ?? p.kind} · код {p.code}{p.instagram ? ` · ${p.instagram}` : ""}{p.phone ? ` · ${p.phone}` : ""} · с {new Date(p.created_at).toLocaleDateString("ru-RU")}</div>
            {!p.is_active && <div className="xs mt4" style={{ color: "var(--red, #e5484d)" }}>Отключён: новые люди по его ссылкам не привязываются</div>}
          </div>
          <div className="seg mt12">
            {[7, 30, 90, 365].map((d) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d === 365 ? "Год" : `${d} дн.`}</button>)}
          </div>
          <Section title="Люди">
            <div className="grid3">
              <Kpi v={t.users} l="Привёл всего" onClick={() => go({ name: "adminUsersOf", id, title: p.name })} />
              <Kpi v={t.new_period} l={`Новых за ${days} дн.`} />
              <Kpi v={t.active_7d} l="Активны 7 дн." hint={pct(t.active_7d, t.users)} />
              <Kpi v={t.premium_now} l="Premium сейчас" hint={pct(t.premium_now, t.users)} />
              <Kpi v={t.paid_ever} l="Платили" />
              <Kpi v={t.inactive_14d} l="Неактивны 14+" />
              <Kpi v={t.onboarded} l="Прошли анкету" />
              <Kpi v={t.workouts_period} l="Тренировок" />
              <Kpi v={t.blocked} l="Заблок. бота" />
            </div>
          </Section>
          <Section title="Деньги">
            <div className="grid3">
              <Kpi v={`⭐ ${nf(m.stars)}`} l={`${nf(m.uzs)} сум · всего`} />
              <Kpi v={`⭐ ${nf(m.stars_period)}`} l={`${nf(m.uzs_period)} сум · за ${days} дн.`} />
              <Kpi v={`⭐ ${nf(m.trainer_share_stars)}`} l={`${nf(m.trainer_share_uzs)} сум · доля партнёра`} />
            </div>
            {Object.keys(data.plans ?? {}).length > 0 && (
              <div className="card mt12"><div className="caps mb8">Тарифы</div>
                <Bars rows={Object.entries(data.plans).map(([k, v]) => [PLAN[k] ?? k, v as number])} />
              </div>
            )}
          </Section>
          {advice({ ...t, churned: Object.values(data.churn ?? {}).reduce((a: number, b) => a + Number(b), 0) }).length > 0 && (
            <Section title="Чем помочь">
              <div className="card">
                {advice({ ...t, churned: Object.values(data.churn ?? {}).reduce((a: number, b) => a + Number(b), 0) }).map((a) => <p key={a} className="small mb8">💡 {a}</p>)}
              </div>
            </Section>
          )}
          {daily.length > 1 && (
            <Section title="Новые люди по дням">
              <div className="card">
                <div className="row" style={{ alignItems: "flex-end", gap: 2, height: 80 }}>
                  {daily.map((d) => <i key={d.day} className="grow" title={`${d.day}: ${d.new}`} style={{ height: `${(d.new / maxD) * 100}%`, minHeight: d.new ? 3 : 0, background: "var(--gold)", borderRadius: 2 }} />)}
                </div>
              </div>
            </Section>
          )}
          <Section title="Каналы партнёра">
            {(data.channels ?? []).length === 0 && <p className="small muted">Пока нет переходов</p>}
            {(data.channels ?? []).map((c: Any) => (
              <div key={c.channel} className="small row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                <span>{c.channel === "—" ? "без канала" : c.channel}</span><span className="dim">{c.users} чел. · активны {c.active_7d} · оплат {c.paid}</span>
              </div>
            ))}
          </Section>
          {Object.keys(data.churn ?? {}).length > 0 && (
            <Section title="Почему уходят от партнёра">
              <div className="card"><Bars rows={Object.entries(data.churn).map(([k, v]) => [CHURN[k] ?? k, v as number])} /></div>
            </Section>
          )}
          {(data.feedback ?? []).length > 0 && (
            <Section title="Отзывы его людей">
              {data.feedback.map((f: Any) => <div key={f.id} className="card tight mb8"><b>{FB_KIND[f.kind]}</b>{f.rating ? ` · ${"★".repeat(f.rating)}` : ""}<p className="small mt4">{f.text}</p></div>)}
            </Section>
          )}
          <Section title="Ссылки партнёра">
            <div className="col">
              {(data.links ?? []).map((l: Any) => (
                <button key={l.channel} className="list-item" onClick={() => (navigator.clipboard?.writeText(l.url), haptic.ok(), toast("Ссылка скопирована"))}>
                  <span className="grow"><b>{l.channel}</b><span className="xs muted" style={{ display: "block", wordBreak: "break-all" }}>{l.url}</span></span>
                </button>
              ))}
            </div>
          </Section>
          <Section title="Кабинет партнёра">
            <p className="small muted mb8">{p.user_id ? `✅ Партнёр подключён${p.linked_at ? " " + dt(p.linked_at) : ""}. Он видит своих клиентов и доход в приложении: Профиль → «Кабинет партнёра».` : "Партнёр ещё не подключён. Отправьте ему одноразовую ссылку — после перехода по ней в его профиле появится «Кабинет партнёра»."}</p>
            <button className="btn dark sm" onClick={async () => {
              try {
                const r = await api<Any>("POST", `/admin/partners/${id}/invite`);
                navigator.clipboard?.writeText(r.url);
                haptic.ok();
                toast("Ссылка-приглашение скопирована — отправьте её партнёру");
              } catch {
                toast("Не получилось создать ссылку");
              }
            }}>{p.user_id ? "Новая ссылка (сменить аккаунт)" : "Пригласить в кабинет"}</button>
          </Section>
          <Section title="Настройки">
            <div className="chips">
              {TIERS.map(([tid, l, s]) => <button key={tid} className={"chip" + (p.share_pct === s ? " on" : "")} onClick={() => patch({ tier: tid, share_pct: s }, `Доля: ${s}%`)}>{l} · {s}%</button>)}
            </div>
            <div className="chips mt8">
              {KINDS.slice(1).map(([kid, l]) => <button key={kid} className={"chip" + (p.kind === kid ? " on" : "")} onClick={() => patch({ kind: kid }, "Тип сохранён")}>{l}</button>)}
            </div>
            <button className="btn ghost sm mt12" onClick={() => patch({ is_active: !p.is_active }, p.is_active ? "Партнёр отключён" : "Партнёр включён")}>{p.is_active ? "Отключить партнёра" : "Включить партнёра"}</button>
          </Section>
        </>
      )}
    </div>
  );
}

export function AdminUsersOf({ id, title }: { id: string; title: string }) {
  const { data, error, refetch } = useQuery<Any>(`/admin/users?partner=${id}`, 30_000);
  return (
    <div className="screen">
      <TopBar title={title} />
      {error && <ErrorBox onRetry={refetch} />}
      {!data && !error && <Loading h={64} n={5} />}
      <div className="col">
        {(data?.users ?? []).map((u: Any) => (
          <button key={u.id} className="list-item" onClick={() => go({ name: "adminUser", id: u.id })}>
            <div className="grow">
              <div className="row gap8"><b>{u.first_name ?? "—"}</b>{u.username && <span className="xs dim">@{u.username}</span>}{u.premium && <span className="xs gold">Premium</span>}</div>
              <div className="xs dim">Был: {ago(u.last_seen_at)}{u.first_channel ? ` · ${u.first_channel}` : ""}{u.blocked_bot ? " · заблокировал бота" : ""}</div>
            </div>
            <Icon name="chevron" size={18} className="dim" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** VIP: current trainer of a client and manual (re)assignment by the owner. */
function AdminCoach({ userId }: { userId: string }) {
  const cur = useQuery<any>(`/admin/users/${userId}/coach`, 30_000);
  const list = useQuery<any>("/admin/coaches", 60_000).data?.items ?? [];
  const [sel, setSel] = useState("");
  async function assign(partner_id: string | null) {
    try {
      await api("POST", `/admin/users/${userId}/coach`, { partner_id });
      toast(partner_id ? "Тренер назначен, обоим пришло уведомление" : "Тренер снят");
      invalidate(`/admin/users/${userId}/coach`);
      invalidate("/admin/coaches");
    } catch {
      toast("Не удалось: тренер должен быть подключён к кабинету");
    }
  }
  const c = cur.data?.coach;
  const SRC: Record<string, string> = { own: "свой клиент", chosen: "выбрал сам", auto: "по очереди", admin: "назначен Вами" };
  return (
    <Section title="Тренер (VIP)">
      <div className="card tight">
        <div className="small">{c ? <>👑 <b>{c.name}</b> · {SRC[c.source] ?? c.source} · с {new Date(c.since).toLocaleDateString("ru-RU")}</> : "Тренер не назначен"}</div>
        <div className="row mt8" style={{ gap: 8 }}>
          <select className="input grow" value={sel} onChange={(e) => setSel(e.target.value)}>
            <option value="">Выберите тренера…</option>
            {list.filter((t: any) => t.linked && t.is_active).map((t: any) => <option key={t.id} value={t.id}>{t.name} · {t.load}/{t.vip_capacity}{t.accepts_vip ? "" : " (не принимает)"}</option>)}
          </select>
          <button className="btn gold sm" disabled={!sel} onClick={() => assign(sel)}>{c ? "Сменить" : "Назначить"}</button>
        </div>
        {c && <button className="xs mt8" style={{ color: "var(--red, #e5675f)" }} onClick={() => confirm("Снять тренера с клиента?") && assign(null)}>Снять тренера</button>}
        {!list.length && <p className="xs dim mt8">Пока нет тренеров-партнёров. Они появятся, когда тренер подключится через /partner.</p>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------
// VIP coaching board and system (backups)
// ---------------------------------------------------------------------
const SRC_VIP: Record<string, string> = { own: "свой клиент", chosen: "выбрал сам", auto: "по очереди", admin: "назначили Вы" };
const agoH = (iso: string | null) => {
  if (!iso) return "—";
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600_000);
  return h < 1 ? "меньше часа" : h < 48 ? `${h} ч` : `${Math.round(h / 24)} дн`;
};

function VipBoard() {
  const { data, error, refetch } = useQuery<Any>("/admin/vip", 30_000);
  const coaches = useQuery<Any>("/admin/coaches", 60_000).data?.items ?? [];
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!data) return <div className="mt16"><Loading /></div>;
  const late = data.assignments.filter((a: Any) => a.oldest && Date.now() - new Date(a.oldest).getTime() > 12 * 3600_000);
  return (
    <>
      <div className="grid3 mt12">
        <div className="kpi"><b>{data.assignments.length}</b><span>VIP с тренером</span></div>
        <div className="kpi"><b style={{ color: data.no_coach.length ? "var(--gold)" : undefined }}>{data.no_coach.length}</b><span>VIP без тренера</span></div>
        <div className="kpi"><b style={{ color: late.length ? "#e5675f" : undefined }}>{late.length}</b><span>ждут ответа &gt;12 ч</span></div>
      </div>
      {data.no_coach.length > 0 && (
        <Section title="Без тренера — назначьте">
          {data.no_coach.map((u: Any) => (
            <button key={u.id} className="list-item" style={{ textAlign: "left" }} onClick={() => go({ name: "adminUser", id: u.id })}>
              <span className="grow small">{u.name}</span><span className="xs dim">открыть →</span>
            </button>
          ))}
        </Section>
      )}
      <Section title="Тренеры">
        {coaches.length ? coaches.map((t: Any) => (
          <div key={t.id} className="list-item">
            <span className="grow small"><b>{t.name}</b>{t.city ? ` · ${t.city}` : ""}<span className="xs dim" style={{ display: "block" }}>{t.linked ? "кабинет подключён" : "не подключил кабинет"}{t.accepts_vip ? "" : " · не принимает новых"}</span></span>
            <span className="tag">{t.load} / {t.vip_capacity}</span>
          </div>
        )) : <p className="small dim">Тренеров пока нет. Партнёр-тренер появляется после /partner в боте.</p>}
      </Section>
      <Section title="Пары клиент — тренер">
        {data.assignments.length ? data.assignments.map((a: Any) => (
          <button key={a.id} className="list-item" style={{ textAlign: "left" }} onClick={() => go({ name: "adminUser", id: a.client_id })}>
            <span className="grow">
              <b className="small">{a.client} → {a.coach}</b>
              <span className="xs dim" style={{ display: "block" }}>{SRC_VIP[a.source] ?? a.source} · с {new Date(a.since).toLocaleDateString("ru-RU")} · сообщений {a.total} · планов {a.plans} · последнее {agoH(a.last)} назад</span>
            </span>
            {a.unread > 0 && <span className="tag" style={{ color: a.oldest && Date.now() - new Date(a.oldest).getTime() > 12 * 3600_000 ? "#e5675f" : undefined }}>ждёт {agoH(a.oldest)}</span>}
          </button>
        )) : <p className="small dim">Пока нет VIP-клиентов с тренером.</p>}
      </Section>
    </>
  );
}

function SystemTab() {
  const { data, error, refetch } = useQuery<Any>("/admin/backups", 60_000);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const r = await api<Any>("POST", "/admin/backups/run");
      toast(`✓ Копия создана: ${r.rows} записей`);
      invalidate("/admin/backups");
    } catch {
      toast("Не удалось создать копию");
    } finally {
      setBusy(false);
    }
  }
  async function download(name: string) {
    try {
      const r = await api<Any>("GET", `/admin/backups/${name}/link`);
      window.open(r.url, "_blank");
    } catch {
      toast("Ссылка не создалась");
    }
  }
  return (
    <>
      <div className="card mt12">
        <b>Резервные копии базы</b>
        <p className="xs muted mt4">Каждую ночь в 03:00 сохраняется полная копия данных (пользователи, подписки, тренировки, питание, партнёры, чаты). Хранятся последние 14 дней. Секреты (токен бота) в копию не попадают.</p>
        <button className="btn gold sm mt8" disabled={busy} onClick={run}>{busy ? "Создаю…" : "Создать копию сейчас"}</button>
      </div>
      <Section title="Последние копии">
        {error ? <ErrorBox onRetry={refetch} /> : !data ? <Loading /> : data.items.length ? data.items.map((b: Any) => (
          <div key={b.name} className="list-item">
            <span className="grow small">{b.name.slice(8, 10)}.{b.name.slice(5, 7)}.{b.name.slice(0, 4)} <span className="xs dim">· {(b.size / 1024).toFixed(0)} КБ</span></span>
            <button className="xs" style={{ color: "var(--gold)" }} onClick={() => download(b.name)}>Скачать</button>
          </div>
        )) : <p className="small dim">Копий пока нет — первая появится сегодня ночью или по кнопке выше.</p>}
      </Section>
      <div className="card tight mt12">
        <b className="small">Оповещения</b>
        <p className="xs muted mt4">• Ошибки сервера — сводка в бот раз в час, если они были.<br />• VIP-клиент без ответа тренера 12 ч — напоминание тренеру; 24 ч — сообщение Вам.</p>
      </div>
    </>
  );
}
