import { useState } from "react";
import { api, invalidate, useQuery } from "../api";
import { BodyFigure, heatColor } from "../BodyMap";
import { fmt, L, t, useLang, type Key } from "../i18n";
import { dayToItems, displayName, dose, favToItems, rankInfo } from "../lib";
import { go, setTab } from "../store";
import { haptic } from "../tg";
import { Bar, ErrorBox, Icon, Loading, Ring, Section } from "../ui";

export default function Today({ me }: { me: any }) {
  useLang();
  const { data, error, loading, refetch } = useQuery<any>("/today", 15_000);
  const name = displayName(me);
  if (loading && !data) return <div className="screen"><Loading /></div>;
  if (error && !data) return <div className="screen"><ErrorBox onRetry={refetch} /></div>;
  if (!data) return null;

  const stats = data.stats ?? { xp: 0, current_streak: 0 };
  const rk = rankInfo(stats.xp ?? 0);
  const rec = Object.fromEntries((data.recovery ?? []).map((r: any) => [r.muscle, r.readiness]));
  const n = data.nutrition;
  const day = data.next_day;
  const prog = me?.active_program?.programs;

  async function addWater() {
    haptic.tap();
    await api("POST", "/water", { ml: 250 });
    invalidate("/today");
  }

  return (
    <div className="screen">
      <div className="row between">
        <div>
          <div className="small muted">{t("hello")}{name ? "," : ""}</div>
          <h1>{name || "SPARTA"}</h1>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div className="tag" style={{ height: 32, padding: "0 10px", fontSize: 14 }}><Icon name="fire" size={16} style={{ color: "#ff8a4c" }} /> {stats.current_streak ?? 0}</div>
          {(me?.tier ?? 0) > 0 && <div className="tag gold" style={{ height: 32, padding: "0 10px" }}>{["", "🥈", "🥇", "👑"][me.tier]} {t(("tier_" + me.tier) as Key)}</div>}
        </div>
      </div>

      <Motivation />
      {(me?.tier ?? 0) >= 3 && <CoachCard />}

      <div className="card tight mt16">
        <div className="row between small">
          <span><span className="muted">{t("level")}:</span> <b className="gold">{t(rk.key)}</b></span>
          <span className="dim">{fmt(stats.xp ?? 0)} / {fmt(rk.next)} XP</span>
        </div>
        <div className="mt8"><Bar value={rk.pct * 100} max={100} /></div>
      </div>

      <Section title={t("today_plan")}>
        {!data.program ? (
          <div className="card hero col">
            <h3>{t("no_program")}</h3>
            <p className="muted small">{t("no_program_sub")}</p>
            <button className="btn gold mt8" onClick={() => setTab("train")}>{t("choose_program")}</button>
          </div>
        ) : day ? (
          <div className="card hero">
            <div className="row between">
              <span className="tag gold">{t("week")} {day.week} · {t("day")} {day.day}</span>
              {data.trained_today && <span className="tag green">✓</span>}
            </div>
            <h2 className="mt8">{L(day, "title")}</h2>
            {prog && <p className="small muted">{L(prog, "title")}</p>}
            <div className="col mt12" style={{ gap: 6 }}>
              {dayToItems(day).map((x) => (
                <div key={x.slug} className="row between small">
                  <span className="ellipsis grow">{L(x, "name")}</span>
                  <span className="dim" style={{ fontVariantNumeric: "tabular-nums" }}>{dose(x, t)}</span>
                </div>
              ))}
            </div>
            {data.trained_today && <p className="small gold mt12">{t("trained_today")}</p>}
            <button className="btn gold mt16" onClick={() => (haptic.tap(), go({ name: "player", dayId: day.id, title: L(day, "title"), items: dayToItems(day) }))}>
              <Icon name="play" size={18} /> {t("start")}
            </button>
          </div>
        ) : (
          <div className="card"><p className="muted">{t("rest_day")}</p></div>
        )}
        <FavQuick />
      </Section>

      <PlanFact me={me} today={data} />

      <Section title={t("recovery")}>
        <div className="card">
          <div className="row" style={{ justifyContent: "space-around" }}>
            <BodyFigure side="front" height={190} color={(m) => heatColor(rec[m])} />
            <BodyFigure side="back" height={190} color={(m) => heatColor(rec[m])} />
          </div>
          <p className="xs dim center mt8">{t("recovery_sub")}</p>
        </div>
      </Section>

      <Section title={t("nutrition_today")} right={<button className="small gold" onClick={() => setTab("food")}>{t("food_diary")} →</button>}>
        {n?.targets ? (
          <div className="card row gap16">
            <Ring value={n.eaten.kcal} max={n.targets.kcal_target} size={104} stroke={9}>
              <div><b style={{ fontSize: 20 }}>{fmt(Math.max(0, n.targets.kcal_target - n.eaten.kcal))}</b><div className="xs muted">{t("kcal")} {t("left")}</div></div>
            </Ring>
            <div className="col grow" style={{ gap: 8 }}>
              {([["protein", n.eaten.protein_g, n.targets.protein_g], ["fat", n.eaten.fat_g, n.targets.fat_g], ["carbs", n.eaten.carbs_g, n.targets.carbs_g]] as const).map(([k, v, m]) => (
                <div key={k}>
                  <div className="row between xs"><span className="muted">{t(k)}</span><span>{Math.round(v)} / {m} {t("g")}</span></div>
                  <Bar value={v} max={m} />
                </div>
              ))}
              <div className="row between mt8">
                <span className="small"><Icon name="drop" size={15} style={{ color: "var(--blue)", verticalAlign: -3 }} /> {(n.water_ml / 1000).toFixed(2)} / {(n.targets.water_ml / 1000).toFixed(1)} L</span>
                <button className="chip" style={{ height: 30 }} onClick={addWater}>{t("add_water")}</button>
              </div>
            </div>
          </div>
        ) : <div className="card muted">{t("no_data")}</div>}
      </Section>
    </div>
  );
}

/** Plan vs fact: what was planned, what is done, what is left. */
function PlanFact({ me, today }: { me: any; today: any }) {
  const progress = useQuery<any>("/progress", 60_000).data;
  const n = today.nutrition;
  const dpw = Number(me?.profile?.days_per_week ?? 3);
  const now = new Date(Date.now() + 5 * 36e5);
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  const weekStart = monday.toISOString().slice(0, 10);
  const weekDone = (progress?.workouts ?? []).filter((w: any) => new Date(new Date(w.started_at).getTime() + 5 * 36e5).toISOString().slice(0, 10) >= weekStart).length;
  const ap = me?.active_program;
  const rows: [string, number, number][] = [[t("pf_workouts_week"), dpw, weekDone]];
  if (ap?.programs) {
    const total = ap.programs.weeks * ap.programs.days_per_week;
    rows.push([t("pf_program"), total, (ap.current_week - 1) * ap.programs.days_per_week + ap.current_day - 1]);
  }
  if (n?.targets) {
    rows.push([t("pf_kcal"), n.targets.kcal_target, Math.round(n.eaten.kcal)]);
    rows.push([t("pf_protein"), n.targets.protein_g, Math.round(n.eaten.protein_g)]);
    rows.push([t("pf_water"), n.targets.water_ml, n.water_ml]);
  }
  return (
    <Section title={t("plan_fact")}>
      <div className="card" style={{ padding: "8px 14px" }}>
        <div className="row xs dim" style={{ padding: "6px 0" }}>
          <span className="grow" />
          <span style={{ width: 58, textAlign: "right" }}>{t("pf_plan")}</span>
          <span style={{ width: 58, textAlign: "right" }}>{t("pf_done")}</span>
          <span style={{ width: 58, textAlign: "right" }}>{t("pf_left")}</span>
        </div>
        {rows.map(([label, plan, done]) => {
          const left = Math.max(0, plan - done);
          const over = done > plan;
          return (
            <div key={label} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
              <div className="row small" style={{ fontVariantNumeric: "tabular-nums" }}>
                <span className="grow ellipsis">{label}</span>
                <span style={{ width: 58, textAlign: "right" }} className="muted">{fmt(plan)}</span>
                <b style={{ width: 58, textAlign: "right" }} className={over ? "" : "gold"}>{fmt(done)}</b>
                <span style={{ width: 58, textAlign: "right", color: over ? "#ff8a7f" : undefined }}>{over ? "+" + fmt(done - plan) : fmt(left)}</span>
              </div>
              <div className="mt8"><Bar value={done} max={plan} /></div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/** One tap to the user's own favorite set — no searching. */
function FavQuick() {
  const items: any[] = useQuery<any>("/favorites", 60_000).data?.items ?? [];
  const ready = favToItems(items);
  if (!ready.length) return null;
  return (
    <button className="list-item mt8" onClick={() => (haptic.tap(), go({ name: "player", title: t("fav_my"), items: ready }))}>
      <span style={{ fontSize: 20, color: "var(--gold)" }}>♥</span>
      <span className="grow"><b className="small">{t("fav_my")}</b><span className="xs dim" style={{ display: "block" }}>{ready.length} {t("fav_n")}</span></span>
      <Icon name="play" size={18} className="gold" />
    </button>
  );
}

function Motivation() {
  const lang = useLang();
  const q = useQuery<any>("/motivation/today", 3 * 3600_000).data?.quote;
  const key = "sp_motiv_" + new Date().toISOString().slice(0, 10);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  if (!q || hidden) return null;
  const close = () => {
    try {
      localStorage.setItem(key, "1");
    } catch { /* ignore */ }
    setHidden(true);
  };
  const icon = q.kind === "compliment" ? "💛" : q.kind === "quote" ? "📜" : q.kind === "tip" ? "💡" : "⚡";
  return (
    <div className="card mt16 row" style={{ gap: 12, alignItems: "flex-start", background: "linear-gradient(135deg, rgba(217,168,91,.16), rgba(217,168,91,.03))", borderColor: "rgba(217,168,91,.35)" }}>
      <span style={{ fontSize: 26 }}>{icon}</span>
      <div className="grow">
        <div className="xs gold" style={{ fontWeight: 700, letterSpacing: ".04em" }}>{lang === "ru" ? "ФРАЗА ДНЯ" : "KUN SOʻZI"}</div>
        <p className="small mt4" style={{ lineHeight: 1.45 }}>{lang === "ru" ? q.text_ru : q.text_uz}</p>
      </div>
      <button className="xs dim" aria-label="close" onClick={close}>✕</button>
    </div>
  );
}

function CoachCard() {
  const lang = useLang();
  const d = useQuery<any>("/coach", 30_000).data;
  if (!d?.vip) return null;
  const ru = lang === "ru";
  return (
    <button className="card mt16 row press" style={{ width: "100%", textAlign: "left", gap: 12, borderColor: "rgba(217,168,91,.35)" }} onClick={() => go({ name: "coach" })}>
      <span style={{ fontSize: 28 }}>👑</span>
      <span className="grow">
        <b>{d.coach ? d.coach.name : ru ? "Выберите личного тренера" : "Shaxsiy murabbiyni tanlang"}</b>
        <div className="xs muted">{d.coach ? (d.unread ? (ru ? `Новых сообщений: ${d.unread}` : `Yangi xabarlar: ${d.unread}`) : (ru ? "Ваш тренер · чат и план" : "Murabbiyingiz · chat va reja")) : (ru ? "Входит в VIP" : "VIP’ga kiradi")}</div>
      </span>
      {d.unread > 0 && <span className="tag gold">{d.unread}</span>}
    </button>
  );
}
