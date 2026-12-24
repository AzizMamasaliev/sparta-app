// Trainers & VIP: client screen ("Мой тренер"), trainer's client screen, shared chat.
import { useEffect, useRef, useState } from "react";
import { api, invalidate, useQuery } from "../api";
import { L, useLang } from "../i18n";
import { go, toast } from "../store";
import { haptic } from "../tg";
import { isBodyweight } from "../lib";
import { ErrorBox, Loading, Section, Sheet, TopBar } from "../ui";
import type { PlayerItem } from "../store";

type Any = any;
const D = {
  title: ["Mening murabbiyim", "Мой тренер"],
  vipT: ["Shaxsiy murabbiy — VIP tarifda", "Личный тренер — в тарифе VIP"],
  vipP: ["Murabbiy siz uchun dastur va ovqatlanish rejasini tuzadi, texnikani tekshiradi va natijangizni kuzatadi.", "Тренер составит программу и питание под Вас, проверит технику и будет следить за результатом."],
  vipBtn: ["VIP’ni ulash", "Подключить VIP"],
  choose: ["Murabbiyni tanlang", "Выберите тренера"],
  chooseHint: ["Tanlangan murabbiy mashgʻulotlaringiz, vazningiz va ovqatlanishingizni koʻradi. Telegram’ingizni koʻrmaydi.", "Выбранный тренер будет видеть Ваши тренировки, вес и питание. Ваш Telegram он не видит."],
  pick: ["Tanlash", "Выбрать"],
  none: ["Hozir boʻsh murabbiy yoʻq. 24 soat ichida oʻzimiz tayinlaymiz.", "Сейчас нет свободных тренеров. Мы назначим тренера в течение 24 часов."],
  auto: ["24 soat ichida tanlamasangiz, murabbiyni oʻzimiz tayinlaymiz.", "Если не выберете за 24 часа, мы назначим тренера сами."],
  chat: ["Chat", "Чат"],
  plan: ["Reja", "План"],
  write: ["Xabar yozing…", "Напишите сообщение…"],
  empty: ["Murabbiyga salom bering va maqsadingizni yozing 👋", "Поздоровайтесь с тренером и напишите свою цель 👋"],
  programs: ["Murabbiydan dasturlar", "Программы от тренера"],
  diet: ["Ovqatlanish rejasi", "План питания"],
  tasks: ["Vazifalar", "Задания"],
  noPlan: ["Murabbiy hali reja qoʻshmadi. Chatda yozing — tez orada tuzadi.", "Тренер ещё не добавил план. Напишите в чат — он скоро его составит."],
  start: ["Boshlash", "Начать"],
  day: ["Kun", "День"],
  dietNote: ["Kundalikdagi me’yorlar shu rejaga moslandi.", "Нормы в дневнике питания настроены по этому плану."],
  due: ["muddat", "до"],
};
const useT = () => {
  const i = useLang() === "ru" ? 1 : 0;
  return (k: keyof typeof D) => D[k][i];
};
const hm = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Chat thread; side = who is reading. */
export function Chat({ load, send, side, initial }: { load: () => Promise<Any[]>; send: (t: string) => Promise<Any>; side: "client" | "coach"; initial?: Any[] }) {
  const tr = useT();
  const [items, setItems] = useState<Any[]>(initial ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => {
      load().then((x) => { if (alive) setItems(x); }).catch(() => {});
    };
    tick();
    const id = setInterval(tick, 8000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items.length]);
  async function submit() {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const m = await send(t);
      setItems((x) => [...x, m]);
      setText("");
      haptic.tap();
    } catch {
      toast("⚠️");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="chat">
      <div className="chat-list">
        {!items.length && <p className="small dim center" style={{ padding: 24 }}>{tr("empty")}</p>}
        {items.map((m) => (
          <div key={m.id} className={"bubble " + (m.sender === side ? "me" : "them")}>
            <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
            <span>{hm(m.created_at)}{m.sender === side && (m.read_at ? " ✓✓" : " ✓")}</span>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="chat-input">
        <textarea className="input" rows={1} value={text} placeholder={tr("write")} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <button className="btn gold sm" disabled={busy || !text.trim()} onClick={submit}>➤</button>
      </div>
    </div>
  );
}

function programItems(plan: Any, dayIdx: number): PlayerItem[] {
  const day = plan.body.days[dayIdx];
  const ex = new Map<string, Any>((plan.exercises ?? []).map((e: Any) => [e.id, e]));
  return day.items.filter((it: Any) => ex.has(it.exercise_id)).map((it: Any) => {
    const e = ex.get(it.exercise_id)!;
    const timed = e.unit === "time";
    return {
      exercise_id: e.id, slug: e.slug, name_uz: e.name_uz, name_ru: e.name_ru, primary_muscle: e.primary_muscle,
      unit: timed ? "time" : "reps", sets: it.sets, reps_min: timed ? null : it.reps, reps_max: timed ? null : it.reps,
      duration_sec: timed ? it.reps : null, rest_sec: it.rest_sec, bodyweight: isBodyweight(e.equipment),
    };
  });
}

// ---------------------------------------------------------------- client
export default function CoachScreen() {
  const tr = useT();
  const lang = useLang();
  const { data, error, loading, refetch } = useQuery<Any>("/coach", 15_000);
  const [tab, setTab] = useState<"chat" | "plan">("chat");
  if (loading && !data) return <div className="screen"><TopBar title={tr("title")} /><Loading /></div>;
  if (error && !data) return <div className="screen"><TopBar title={tr("title")} /><ErrorBox onRetry={refetch} /></div>;

  if (!data.vip) {
    return (
      <div className="screen">
        <TopBar title={tr("title")} />
        <div className="card hero center mt16">
          <div style={{ fontSize: 52 }}>👑</div>
          <h2 className="mt8">{tr("vipT")}</h2>
          <p className="small muted mt8">{tr("vipP")}</p>
          <button className="btn gold mt16" onClick={() => go({ name: "paywall", from: "coach" })}>{tr("vipBtn")}</button>
        </div>
      </div>
    );
  }

  if (!data.coach) {
    async function choose(id: string) {
      try {
        await api("POST", "/coach/choose", { coach_id: id });
        haptic.ok();
        invalidate("/coach");
      } catch {
        toast("⚠️");
        refetch();
      }
    }
    return (
      <div className="screen">
        <TopBar title={tr("choose")} />
        <p className="small muted">{tr("chooseHint")}</p>
        <div className="col mt12">
          {(data.coaches ?? []).map((c: Any) => (
            <div key={c.id} className="card">
              <div className="row" style={{ gap: 12 }}>
                <div className="avatar">{c.photo_url ? <img src={c.photo_url} alt="" /> : c.name?.[0] ?? "?"}</div>
                <div className="grow"><b>{c.name}</b><div className="xs muted">{[c.city, c.instagram].filter(Boolean).join(" · ")}</div></div>
                <button className="btn gold sm" onClick={() => choose(c.id)}>{tr("pick")}</button>
              </div>
              {c.specialization?.length > 0 && <div className="wrap mt8">{c.specialization.map((s: string) => <span key={s} className="tag">{s}</span>)}</div>}
              {c.bio && <p className="small muted mt8">{c.bio}</p>}
            </div>
          ))}
          {!data.coaches?.length && <p className="small dim center">{tr("none")}</p>}
        </div>
        <p className="xs dim center mt16">{tr("auto")}</p>
      </div>
    );
  }

  const plans: Any[] = data.plans ?? [];
  const programs = plans.filter((p) => p.kind === "program");
  const diet = plans.find((p) => p.kind === "diet");
  const tasks = plans.filter((p) => p.kind === "task");
  async function startDay(planId: string, idx: number) {
    const plan = await api<Any>("GET", `/coach/program/${planId}`);
    go({ name: "player", title: `${plan.title} · ${tr("day")} ${idx + 1}`, items: programItems(plan, idx) });
  }
  async function toggle(id: string) {
    await api("POST", `/coach/plans/${id}/done`).catch(() => {});
    haptic.select();
    invalidate("/coach");
  }
  return (
    <div className="screen">
      <TopBar title={tr("title")} />
      <div className="card row" style={{ gap: 12 }}>
        <div className="avatar">{data.coach.photo_url ? <img src={data.coach.photo_url} alt="" /> : data.coach.name?.[0]}</div>
        <div className="grow"><b>{data.coach.name}</b><div className="xs muted">{(data.coach.specialization ?? []).join(" · ") || data.coach.city || "SPARTA"}</div></div>
        <span style={{ fontSize: 24 }}>👑</span>
      </div>
      <div className="seg mt12">
        <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>{tr("chat")}{data.unread ? ` · ${data.unread}` : ""}</button>
        <button className={tab === "plan" ? "on" : ""} onClick={() => setTab("plan")}>{tr("plan")}</button>
      </div>
      {tab === "chat" && (
        <Chat side="client" load={() => api<Any>("GET", "/coach/messages").then((r) => r.items)} send={(t) => api("POST", "/coach/messages", { text: t })} />
      )}
      {tab === "plan" && (
        <>
          {!plans.length && <p className="small dim center mt16">{tr("noPlan")}</p>}
          {programs.length > 0 && (
            <Section title={tr("programs")}>
              <div className="col">
                {programs.map((p) => (
                  <div key={p.id} className="card tight">
                    <b>{p.title}</b>
                    <div className="col mt8" style={{ gap: 6 }}>
                      {(p.body.days ?? []).map((d: Any, i: number) => (
                        <div key={i} className="row between">
                          <span className="small">{d.title} · <span className="dim">{d.items.length} {lang === "ru" ? "упр." : "mashq"}</span></span>
                          <button className="btn gold sm" onClick={() => startDay(p.id, i)}>▶ {tr("start")}</button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}
          {diet && (
            <Section title={tr("diet")}>
              <div className="card tight">
                <div className="grid4">
                  {(lang === "ru" ? [["ккал", diet.body.kcal], ["белки", diet.body.protein_g + " г"], ["жиры", diet.body.fat_g + " г"], ["углеводы", diet.body.carbs_g + " г"]] : [["kkal", diet.body.kcal], ["oqsil", diet.body.protein_g + " g"], ["yogʻ", diet.body.fat_g + " g"], ["uglevod", diet.body.carbs_g + " g"]]).map(([k, v]) => (
                    <div key={k as string} className="center"><b>{v}</b><div className="xs dim">{k}</div></div>
                  ))}
                </div>
                {diet.body.notes && <p className="small mt8" style={{ whiteSpace: "pre-wrap" }}>{diet.body.notes}</p>}
                <p className="xs dim mt8">{tr("dietNote")}</p>
              </div>
            </Section>
          )}
          {tasks.length > 0 && (
            <Section title={tr("tasks")}>
              <div className="col">
                {tasks.map((p) => (
                  <button key={p.id} className="list-item" style={{ textAlign: "left" }} onClick={() => toggle(p.id)}>
                    <span style={{ fontSize: 20 }}>{p.done_at ? "✅" : "⬜"}</span>
                    <span className="grow"><span className="small" style={{ textDecoration: p.done_at ? "line-through" : "none", opacity: p.done_at ? 0.6 : 1 }}>{p.body.text}</span>
                      {p.due_on && <span className="xs dim" style={{ display: "block" }}>{tr("due")} {p.due_on.slice(5).split("-").reverse().join(".")}</span>}</span>
                  </button>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- trainer
const GOALS: Record<string, string> = { lose: "Похудение", gain: "Набор массы", tone: "Рельеф", health: "Здоровье", strength: "Сила" };

export function CoachClient({ id, name }: { id: string; name: string }) {
  const lang = useLang();
  const { data, error, loading, refetch } = useQuery<Any>(`/partner/vip/${id}`, 20_000);
  const [tab, setTab] = useState<"progress" | "chat" | "program" | "diet" | "tasks">("progress");
  if (loading && !data) return <div className="screen"><TopBar title={name} /><Loading /></div>;
  if (error && !data) return <div className="screen"><TopBar title={name} /><ErrorBox onRetry={refetch} /></div>;
  const p = data.profile ?? {};
  const s = data.stats ?? {};
  const age = p.birth_year ? new Date().getFullYear() - p.birth_year : null;
  const tabs: [typeof tab, string][] = [["progress", "Прогресс"], ["chat", "Чат"], ["program", "Программа"], ["diet", "Питание"], ["tasks", "Задания"]];
  const plans: Any[] = data.plans ?? [];
  async function del(pid: string) {
    await api("DELETE", `/partner/vip/plans/${pid}`).catch(() => toast("⚠️"));
    invalidate(`/partner/vip/${id}`);
  }
  return (
    <div className="screen">
      <TopBar title={data.name || name} />
      <div className="chips">{tabs.map(([k, l]) => <button key={k} className={"chip" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === "progress" && (
        <>
          <div className="card mt12">
            <div className="small">{[p.sex === "male" ? "Мужчина" : p.sex === "female" ? "Женщина" : null, age && `${age} лет`, p.height_cm && `${p.height_cm} см`, p.weight_kg && `${p.weight_kg} кг`].filter(Boolean).join(" · ")}</div>
            <div className="xs muted mt4">Цель: {GOALS[p.goal] ?? p.goal ?? "—"}{p.target_weight_kg ? ` → ${p.target_weight_kg} кг` : ""} · уровень: {({ beginner: "новичок", intermediate: "средний", advanced: "продвинутый" } as Record<string, string>)[p.level] ?? p.level ?? "—"} · {p.days_per_week ?? "?"} дн/нед · {({ gym: "зал", home: "дом", outdoor: "улица" } as Record<string, string>)[p.place] ?? p.place ?? ""}</div>
            {p.health_flags?.length > 0 && <div className="xs mt4" style={{ color: "var(--gold)" }}>⚠️ Ограничения: {p.health_flags.join(", ")}</div>}
            <div className="xs muted mt4">Нормы: {p.kcal_target} ккал · Б {p.protein_g} · Ж {p.fat_g} · У {p.carbs_g}{p.coach_diet ? " (ваш план)" : ""}</div>
          </div>
          <div className="grid3 mt12">
            <div className="kpi"><b>{s.workouts_total ?? 0}</b><span>тренировок</span></div>
            <div className="kpi"><b>{s.current_streak ?? 0} 🔥</b><span>серия</span></div>
            <div className="kpi"><b>{s.last_active_on ? s.last_active_on.slice(5).split("-").reverse().join(".") : "—"}</b><span>был активен</span></div>
          </div>
          <Section title="Последние тренировки">
            {data.workouts.length ? data.workouts.map((w: Any) => (
              <div key={w.id} className="list-item"><span className="grow small">{w.title ?? "Тренировка"}</span><span className="xs dim">{hm(w.finished_at)} · {Math.round((w.duration_sec ?? 0) / 60)} мин</span></div>
            )) : <p className="small dim">Пока нет тренировок</p>}
          </Section>
          <Section title="Замеры">
            {data.metrics.length ? data.metrics.map((m: Any) => (
              <div key={m.measured_on} className="list-item"><span className="xs dim" style={{ minWidth: 48 }}>{m.measured_on.slice(5).split("-").reverse().join(".")}</span>
                <span className="small grow">{[m.weight_kg && `вес ${m.weight_kg}`, m.waist_cm && `талия ${m.waist_cm}`, m.chest_cm && `грудь ${m.chest_cm}`, m.arm_cm && `рука ${m.arm_cm}`, m.hips_cm && `бёдра ${m.hips_cm}`].filter(Boolean).join(" · ")}</span></div>
            )) : <p className="small dim">Замеров нет</p>}
          </Section>
          <Section title="Питание за неделю, ккал">
            {data.food_week.length ? <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{data.food_week.map((f: Any) => <span key={f.day} className="tag">{f.day.slice(8)}.{f.day.slice(5, 7)}: {f.kcal}</span>)}</div> : <p className="small dim">Дневник питания не ведётся</p>}
          </Section>
        </>
      )}

      {tab === "chat" && <Chat side="coach" initial={data.messages} load={() => api<Any>("GET", `/partner/vip/${id}`).then((r) => r.messages)} send={(t) => api("POST", `/partner/vip/${id}/messages`, { text: t })} />}

      {tab === "program" && <ProgramBuilder clientId={id} lang={lang} plans={plans.filter((x) => x.kind === "program")} onDelete={del} />}
      {tab === "diet" && <DietForm clientId={id} profile={p} plans={plans.filter((x) => x.kind === "diet")} onDelete={del} />}
      {tab === "tasks" && <TaskForm clientId={id} plans={plans.filter((x) => x.kind === "task")} onDelete={del} />}
    </div>
  );
}

function PlanList({ plans, onDelete, render }: { plans: Any[]; onDelete: (id: string) => void; render: (p: Any) => string }) {
  if (!plans.length) return null;
  return (
    <Section title="Уже назначено">
      {plans.map((p) => (
        <div key={p.id} className="list-item">
          <span className="grow small">{p.done_at ? "✅ " : ""}{render(p)} <span className="xs dim">· {hm(p.created_at)}</span></span>
          <button className="xs" style={{ color: "var(--red, #e5675f)" }} onClick={() => confirm("Удалить?") && onDelete(p.id)}>Удалить</button>
        </div>
      ))}
    </Section>
  );
}

function ProgramBuilder({ clientId, lang, plans, onDelete }: { clientId: string; lang: string; plans: Any[]; onDelete: (id: string) => void }) {
  const ex = useQuery<Any[]>("/exercises", 600_000).data ?? [];
  const [title, setTitle] = useState("");
  const [days, setDays] = useState<Any[]>([{ title: "День 1", items: [] }]);
  const [pick, setPick] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const exName = (eid: string) => L(ex.find((e) => e.id === eid), "name") ?? "…";
  const upd = (di: number, f: (d: Any) => Any) => setDays((ds) => ds.map((d, i) => (i === di ? f({ ...d }) : d)));
  async function save() {
    setBusy(true);
    try {
      await api("POST", `/partner/vip/${clientId}/plans`, { kind: "program", title: title || "Программа", body: { days } });
      haptic.ok();
      toast("✓ Программа отправлена клиенту");
      setDays([{ title: "День 1", items: [] }]);
      setTitle("");
      invalidate(`/partner/vip/${clientId}`);
    } catch {
      toast("Добавьте хотя бы одно упражнение");
    } finally {
      setBusy(false);
    }
  }
  const list = ex.filter((e) => !q || (L(e, "name") ?? "").toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <input className="input mt12" placeholder="Название, например «Похудение — неделя 1»" value={title} onChange={(e) => setTitle(e.target.value)} />
      {days.map((d, di) => (
        <div key={di} className="card mt12">
          <input className="input" value={d.title} onChange={(e) => upd(di, (x) => ({ ...x, title: e.target.value }))} />
          {d.items.map((it: Any, ii: number) => (
            <div key={ii} className="row mt8" style={{ gap: 6 }}>
              <span className="small grow ellipsis">{exName(it.exercise_id)}</span>
              {(["sets", "reps", "rest_sec"] as const).map((k) => (
                <input key={k} className="input" style={{ width: 58, padding: "6px 8px" }} inputMode="numeric" value={it[k]} title={k}
                  onChange={(e) => upd(di, (x) => ({ ...x, items: x.items.map((y: Any, j: number) => (j === ii ? { ...y, [k]: Number(e.target.value.replace(/\D/g, "")) || 0 } : y)) }))} />
              ))}
              <button className="xs dim" onClick={() => upd(di, (x) => ({ ...x, items: x.items.filter((_: Any, j: number) => j !== ii) }))}>✕</button>
            </div>
          ))}
          <div className="xs dim mt4">подходы · повторы (или секунды) · отдых, сек</div>
          <button className="btn dark sm mt8" onClick={() => (setPick(di), setQ(""))}>+ Упражнение</button>
        </div>
      ))}
      <div className="row mt12" style={{ gap: 8 }}>
        {days.length < 7 && <button className="btn dark sm grow" onClick={() => setDays((ds) => [...ds, { title: `День ${ds.length + 1}`, items: [] }])}>+ День</button>}
        <button className="btn gold sm grow" disabled={busy} onClick={save}>Отправить клиенту</button>
      </div>
      <PlanList plans={plans} onDelete={onDelete} render={(p) => `${p.title} (${p.body.days?.length ?? 0} дн.)`} />
      <Sheet open={pick !== null} onClose={() => setPick(null)}>
        <h3>Выберите упражнение</h3>
        <input className="input mt8" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="col mt8" style={{ maxHeight: "55vh", overflowY: "auto" }}>
          {list.map((e) => (
            <button key={e.id} className="list-item" style={{ textAlign: "left" }} onClick={() => {
              upd(pick!, (x) => ({ ...x, items: [...x.items, { exercise_id: e.id, sets: 3, reps: e.unit === "time" ? 30 : 12, rest_sec: 60 }] }));
              setPick(null);
            }}>
              <span className="grow small">{L(e, "name")}</span><span className="xs dim">{e.primary_muscle}</span>
            </button>
          ))}
        </div>
      </Sheet>
      {lang && null}
    </>
  );
}

function DietForm({ clientId, profile, plans, onDelete }: { clientId: string; profile: Any; plans: Any[]; onDelete: (id: string) => void }) {
  const [v, setV] = useState({ kcal: profile.kcal_target ?? 2000, protein_g: profile.protein_g ?? 120, fat_g: profile.fat_g ?? 60, carbs_g: profile.carbs_g ?? 220, notes: "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("POST", `/partner/vip/${clientId}/plans`, { kind: "diet", title: "План питания", body: v });
      haptic.ok();
      toast("✓ План питания отправлен, нормы клиента обновлены");
      invalidate(`/partner/vip/${clientId}`);
    } catch {
      toast("Проверьте цифры");
    } finally {
      setBusy(false);
    }
  }
  const fields: [keyof typeof v, string][] = [["kcal", "Калории, ккал"], ["protein_g", "Белки, г"], ["fat_g", "Жиры, г"], ["carbs_g", "Углеводы, г"]];
  return (
    <>
      <div className="grid2 mt12" style={{ gap: 8 }}>
        {fields.map(([k, l]) => (
          <div key={k} className="field"><label>{l}</label><input className="input" inputMode="numeric" value={v[k] as number} onChange={(e) => setV({ ...v, [k]: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></div>
        ))}
      </div>
      <div className="field mt8"><label>Рекомендации и примерное меню</label><textarea className="input" rows={6} value={v.notes} placeholder="Завтрак: овсянка 60 г + 2 яйца…" onChange={(e) => setV({ ...v, notes: e.target.value })} /></div>
      <button className="btn gold mt12" disabled={busy} onClick={save}>Отправить клиенту</button>
      <PlanList plans={plans} onDelete={onDelete} render={(p) => `${p.body.kcal} ккал · Б${p.body.protein_g} Ж${p.body.fat_g} У${p.body.carbs_g}`} />
    </>
  );
}

function TaskForm({ clientId, plans, onDelete }: { clientId: string; plans: Any[]; onDelete: (id: string) => void }) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  async function save() {
    if (!text.trim()) return;
    try {
      await api("POST", `/partner/vip/${clientId}/plans`, { kind: "task", title: "Задание", body: { text }, due_on: due || null });
      haptic.ok();
      setText("");
      setDue("");
      invalidate(`/partner/vip/${clientId}`);
    } catch {
      toast("⚠️");
    }
  }
  return (
    <>
      <textarea className="input mt12" rows={3} placeholder="Например: 8 000 шагов каждый день до воскресенья" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row mt8" style={{ gap: 8 }}>
        <input className="input grow" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        <button className="btn gold sm" onClick={save}>Добавить</button>
      </div>
      <PlanList plans={plans} onDelete={onDelete} render={(p) => p.body.text + (p.due_on ? ` (до ${p.due_on.slice(5).split("-").reverse().join(".")})` : "")} />
    </>
  );
}

// ---------------------------------------------------------------- trainer cabinet tab
export function CoachTab() {
  const { data, error, refetch } = useQuery<Any>("/partner/vip", 20_000);
  const prof = useQuery<Any>("/partner/coach-profile", 60_000);
  const [edit, setEdit] = useState(false);
  if (error) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  if (!data) return <div className="mt16"><Loading /></div>;
  return (
    <>
      <div className="card mt12 row between">
        <span><b>VIP-клиенты: {data.items.length} / {data.capacity}</b><div className="xs muted">{prof.data?.accepts_vip === false ? "Новых не принимаете" : "Принимаете новых клиентов"}{prof.data?.kind !== "trainer" ? " · включите «Я тренер»" : ""}</div></span>
        <button className="btn dark sm" onClick={() => setEdit(true)}>Профиль тренера</button>
      </div>
      <div className="col mt12">
        {data.items.map((c: Any) => (
          <button key={c.client_id} className="list-item" style={{ textAlign: "left" }} onClick={() => go({ name: "coachClient", id: c.client_id, title: c.name })}>
            <div className="avatar sm">{c.name?.[0] ?? "?"}</div>
            <span className="grow">
              <b className="small">{c.name}</b>
              <span className="xs dim" style={{ display: "block" }}>{GOALS[c.profile?.goal] ?? ""}{c.profile?.weight_kg ? ` · ${c.profile.weight_kg} кг` : ""} · 🔥 {c.stats?.current_streak ?? 0} · тренировок {c.stats?.workouts_total ?? 0}</span>
            </span>
            {c.unread > 0 && <span className="tag gold">{c.unread}</span>}
          </button>
        ))}
        {!data.items.length && <p className="small dim center" style={{ padding: 16 }}>Пока нет VIP-клиентов. Клиенты, пришедшие по Вашей ссылке и купившие VIP, попадают к Вам автоматически.</p>}
      </div>
      {prof.data && <CoachProfileSheet open={edit} onClose={() => setEdit(false)} prof={prof.data} />}
    </>
  );
}

function CoachProfileSheet({ open, onClose, prof }: { open: boolean; onClose: () => void; prof: Any }) {
  const [bio, setBio] = useState(prof.bio ?? "");
  const [spec, setSpec] = useState((prof.specialization ?? []).join(", "));
  const [accepts, setAccepts] = useState(prof.accepts_vip !== false);
  const [cap, setCap] = useState(prof.vip_capacity ?? 15);
  const [trainer, setTrainer] = useState(prof.kind === "trainer");
  const [photo, setPhoto] = useState<string | null>(prof.photo_url ?? null);
  const [upl, setUpl] = useState(false);
  async function onFile(f: File | undefined) {
    if (!f) return;
    setUpl(true);
    try {
      const img = await createImageBitmap(f);
      const k = Math.min(1, 512 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      const r = await api<Any>("POST", "/partner/coach-photo", { data: c.toDataURL("image/jpeg", 0.85) });
      setPhoto(r.photo_url);
      haptic.ok();
      invalidate("/partner/");
    } catch {
      toast("Не удалось загрузить фото");
    } finally {
      setUpl(false);
    }
  }
  async function save() {
    try {
      await api("PATCH", "/partner/coach-profile", { bio, specialization: spec.split(",").map((x: string) => x.trim()).filter(Boolean), accepts_vip: accepts, vip_capacity: cap, ...(trainer ? { kind: "trainer" } : {}) });
      haptic.ok();
      invalidate("/partner/");
      onClose();
    } catch {
      toast("⚠️");
    }
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h2>Профиль тренера</h2>
      <p className="xs dim">Его видят клиенты VIP, когда выбирают тренера.</p>
      <label className="row mt12" style={{ gap: 12, cursor: "pointer" }}>
        <div className="avatar" style={{ width: 64, height: 64 }}>{photo ? <img src={photo} alt="" /> : prof.name?.[0] ?? "?"}</div>
        <span className="grow"><b className="small">{upl ? "Загружаю…" : photo ? "Сменить фото" : "Добавить фото"}</b><span className="xs dim" style={{ display: "block" }}>Фото с лицом повышает доверие клиентов</span></span>
        <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {prof.kind !== "trainer" && <label className="row mt12" style={{ gap: 8 }}><input type="checkbox" checked={trainer} onChange={(e) => setTrainer(e.target.checked)} /> <span className="small">Я тренер и веду VIP-клиентов</span></label>}
      <div className="field mt12"><label>О себе</label><textarea className="input" rows={4} value={bio} placeholder="Опыт, достижения, с кем работаю" onChange={(e) => setBio(e.target.value)} /></div>
      <div className="field mt8"><label>Специализация (через запятую)</label><input className="input" value={spec} placeholder="Похудение, Масса, Для женщин" onChange={(e) => setSpec(e.target.value)} /></div>
      <label className="row mt12" style={{ gap: 8 }}><input type="checkbox" checked={accepts} onChange={(e) => setAccepts(e.target.checked)} /> <span className="small">Принимаю новых VIP-клиентов</span></label>
      <div className="field mt8"><label>Максимум VIP-клиентов</label><input className="input" inputMode="numeric" value={cap} onChange={(e) => setCap(Number(e.target.value.replace(/\D/g, "")) || 0)} /></div>
      <button className="btn gold mt16" onClick={save}>Сохранить</button>
    </Sheet>
  );
}
