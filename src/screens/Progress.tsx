import { useState } from "react";
import { api, invalidate, useQuery } from "../api";
import { fmt, L, t, useLang, type Key } from "../i18n";
import { go, toast } from "../store";
import { ACH_ICON } from "./Rewards";
import { haptic } from "../tg";
import { ErrorBox, Icon, Loading, Section, Sheet, Stepper, fmtTime } from "../ui";


export default function Progress({ me }: { me: any }) {
  const lang = useLang();
  const { data, error, loading, refetch } = useQuery<any>("/progress", 30_000);
  const [open, setOpen] = useState(false);
  const [mk, setMk] = useState<string>("weight_kg");
  if (loading && !data) return <div className="screen"><Loading /></div>;
  if (error && !data) return <div className="screen"><ErrorBox onRetry={refetch} /></div>;
  const all: any[] = data.metrics ?? [];
  const metrics: any[] = all.filter((m: any) => m[mk] != null);
  const workouts: any[] = data.workouts ?? [];
  const month = workouts.filter((w) => Date.now() - new Date(w.started_at).getTime() < 30 * 864e5);
  const earned = new Set((data.achievements ?? []).map((a: any) => a.achievements?.id));
  const unit = (k: string) => (k === "weight_kg" ? t("kg") : t("cm"));
  // Last value and change since the previous measurement, for every field
  const cards = MKEYS.map((k) => {
    const rows = all.filter((m) => m[k] != null);
    const last = rows[rows.length - 1], prev = rows[rows.length - 2];
    return { k, last, prev, d: last && prev ? Math.round((+last[k] - +prev[k]) * 10) / 10 : null };
  }).filter((c) => c.last);

  return (
    <div className="screen">
      <div className="row between">
        <h1>{t("tab_progress")}</h1>
        <button className="btn dark sm" onClick={() => setOpen(true)}><Icon name="plus" size={16} /> {t("add_measure")}</button>
      </div>

      <div className="grid3 mt16">
        <div className="kpi"><b>{me?.stats?.workouts_total ?? workouts.length}</b><span>{t("workouts_n")}</span></div>
        <div className="kpi"><b>{month.length}</b><span>{t("this_month")}</span></div>
        <div className="kpi"><b>{me?.stats?.current_streak ?? 0} 🔥</b><span>{t("streak_days")}</span></div>
      </div>

      <Section title={t("measures")}>
        {cards.length ? (
          <>
            <div className="grid2" style={{ gap: 8 }}>
              {cards.map((c) => {
                const good = c.d == null || c.d === 0 ? null : (c.k === "waist_cm" || (c.k === "weight_kg" && me?.profile?.goal === "lose")) ? c.d < 0 : c.d > 0;
                return (
                  <button key={c.k} className={"card tight" + (mk === c.k ? " on" : "")} style={{ textAlign: "left", borderColor: mk === c.k ? "var(--gold)" : undefined }} onClick={() => (haptic.select(), setMk(c.k))}>
                    <div className="xs muted">{t(("m_" + c.k) as Key)}</div>
                    <b style={{ fontSize: 20 }}>{fmt(+c.last[c.k])}</b> <span className="xs dim">{unit(c.k)}</span>
                    <div className="xs mt4" style={{ color: good == null ? "var(--tx2)" : good ? "var(--green, #5fcf8a)" : "var(--red, #e5675f)" }}>
                      {c.d == null ? c.last.measured_on.slice(5).split("-").reverse().join(".") : `${c.d > 0 ? "↑ +" : c.d < 0 ? "↓ " : "= "}${c.d} ${t("since")} ${c.prev.measured_on.slice(5).split("-").reverse().join(".")}`}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="card mt12">
              <div className="xs muted mb8">{t(("m_" + mk) as Key)}, {unit(mk)}</div>
              {metrics.length >= 2 ? <Chart points={metrics.map((m) => +m[mk])} labels={metrics.map((m) => m.measured_on.slice(5))} /> : <p className="small dim center" style={{ padding: 12 }}>{t("no_data")}</p>}
            </div>
          </>
        ) : <p className="small dim">{t("no_measures")}</p>}
      </Section>

      <Section title={t("records")}>
        {data.records?.length ? (
          <div className="col" style={{ gap: 6 }}>
            {data.records.map((r: any, i: number) => (
              <div key={i} className="list-item">
                <Icon name="trophy" className="gold" />
                <span className="grow small ellipsis">{L(r.exercises, "name")}</span>
                <b className="small">{r.best_weight ? `${r.best_weight} ${t("kg")} × ${r.best_reps}` : `${r.best_reps} ${t("reps")}`}</b>
              </div>
            ))}
          </div>
        ) : <p className="small dim">{t("no_data")}</p>}
      </Section>

      <Section title={t("achievements")} right={<button className="xs gold" onClick={() => go({ name: "rewards" })}>{lang === "ru" ? "Все награды →" : "Barchasi →"}</button>}>
        <button className="card tight row press" style={{ width: "100%", textAlign: "left", gap: 12 }} onClick={() => go({ name: "rewards" })}>
          <span style={{ fontSize: 30 }}>🏆</span>
          <span className="grow">
            <b>{earned.size} {lang === "ru" ? "наград получено" : "ta mukofot olindi"}</b>
            <div className="xs muted">{lang === "ru" ? "Серии, тренировки, питание, друзья — смотрите прогресс к каждой" : "Seriyalar, mashqlar, ovqat, doʻstlar — har biriga natijani koʻring"}</div>
          </span>
          <span className="row" style={{ gap: 2, fontSize: 18 }}>
            {(data.achievements ?? []).slice(-4).map((a: any, i: number) => <span key={i}>{ACH_ICON[a.achievements?.icon] ?? "🏆"}</span>)}
          </span>
        </button>
      </Section>

      <Section title={t("history")}>
        {workouts.length ? (
          <div className="col" style={{ gap: 6 }}>
            {[...workouts].sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 12).map((w, i) => (
              <div key={i} className="list-item">
                <div className="thumb" style={{ width: 40, height: 40 }}>💪</div>
                <div className="grow">
                  <b className="small">{new Date(w.started_at).toLocaleDateString(lang === "ru" ? "ru-RU" : "uz-UZ", { day: "numeric", month: "short" })}</b>
                  <div className="xs muted">{fmtTime(w.duration_sec ?? 0)} · {fmt(Number(w.total_volume_kg ?? 0))} {t("kg")}</div>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="small dim">{t("no_data")}</p>}
      </Section>

      <Measure open={open} onClose={() => setOpen(false)} weight={Number(me?.profile?.weight_kg ?? 70)} lastRow={all[all.length - 1]} />
    </div>
  );
}

function Chart({ points, labels }: { points: number[]; labels: string[] }) {
  const W = 320, H = 140, pad = 18;
  const min = Math.min(...points) - 0.5, max = Math.max(...points) + 0.5;
  const x = (i: number) => pad + (i * (W - pad * 2)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - pad - ((v - min) / (max - min)) * (H - pad * 2);
  const d = points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
      <defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#D9A85B" stopOpacity=".35" /><stop offset="1" stopColor="#D9A85B" stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${x(points.length - 1)},${H - pad} L${x(0)},${H - pad} Z`} fill="url(#cg)" />
      <path d={d} fill="none" stroke="#D9A85B" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={i === points.length - 1 ? 4 : 2.5} fill="#F3D199" />)}
      <text x={x(points.length - 1)} y={y(points[points.length - 1]) - 9} fill="#F4F1EA" fontSize="12" fontWeight="700" textAnchor="end">{points[points.length - 1]}</text>
      <text x={pad} y={H - 2} fill="#6c6a72" fontSize="10">{labels[0]}</text>
      <text x={W - pad} y={H - 2} fill="#6c6a72" fontSize="10" textAnchor="end">{labels[labels.length - 1]}</text>
    </svg>
  );
}

const MKEYS = ["weight_kg", "chest_cm", "waist_cm", "hips_cm", "arm_cm", "thigh_cm", "calf_cm"] as const;

function Measure({ open, onClose, weight, lastRow }: { open: boolean; onClose: () => void; weight: number; lastRow?: any }) {
  const [w, setW] = useState(weight);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const body: Record<string, number> = { weight_kg: w };
      for (const [k, v] of Object.entries(vals)) if (v.trim()) body[k] = Number(v.replace(",", "."));
      await api("POST", "/metrics", body);
      haptic.ok();
      invalidate("/");
      setVals({});
      onClose();
    } catch {
      toast(t("error"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h2>{t("add_measure")}</h2>
      <div className="field mt16"><label>{t("weight")}</label><Stepper value={w} step={0.1} min={30} max={300} unit={t("kg")} onChange={setW} /></div>
      {MKEYS.slice(1).map((k) => (
        <div key={k} className="field mt12">
          <label>{t(("m_" + k) as Key)}, {t("cm")} {lastRow?.[k] != null && <span className="dim">· {fmt(+lastRow[k])}</span>}</label>
          <input className="input" inputMode="decimal" value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} placeholder="—" />
          <div className="xs dim mt4">{t(("h_" + k) as Key)}</div>
        </div>
      ))}
      <button className="btn gold mt16" disabled={busy} onClick={save}>{t("save")}</button>
    </Sheet>
  );
}
