import { useState } from "react";
import { useQuery } from "../api";
import { BodyFigure, MUSCLE_SIDE } from "../BodyMap";
import { L, t, useLang, type Key } from "../i18n";
import { favToItems, MUSCLE_EMOJI } from "../lib";
import { api, invalidate } from "../api";
import { go } from "../store";
import { haptic } from "../tg";
import { ErrorBox, Icon, Loading } from "../ui";

type Seg = "fav" | "muscle" | "programs";
let lastSeg: Seg = ((): Seg => {
  try {
    return (localStorage.getItem("sp_train_seg") as Seg) || "muscle";
  } catch {
    return "muscle";
  }
})();

export default function Train() {
  useLang();
  const [seg, setSeg] = useState(lastSeg);
  const pick = (s: Seg) => {
    lastSeg = s;
    try {
      localStorage.setItem("sp_train_seg", s);
    } catch { /* storage may be unavailable */ }
    haptic.select();
    setSeg(s);
  };
  return (
    <div className="screen">
      <h1>{t("tab_train")}</h1>
      <div className="seg mt16">
        <button className={seg === "fav" ? "on" : ""} onClick={() => pick("fav")}>♥ {t("fav_tab")}</button>
        <button className={seg === "muscle" ? "on" : ""} onClick={() => pick("muscle")}>{t("by_muscle")}</button>
        <button className={seg === "programs" ? "on" : ""} onClick={() => pick("programs")}>{t("programs")}</button>
      </div>
      {seg === "fav" ? <Favorites /> : seg === "muscle" ? <Muscles /> : <Programs />}
    </div>
  );
}

function Muscles() {
  const { data, error, loading, refetch } = useQuery<any>("/catalog", 600_000);
  const [hover, setHover] = useState<string | null>(null);
  if (loading && !data) return <div className="mt16"><Loading /></div>;
  if (error && !data) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  const muscles: any[] = data?.muscles ?? [];
  const color = (m: string) => (hover === m ? "#D9A85B" : "#34343d");
  const open = (m: string) => {
    setHover(m);
    setTimeout(() => go({ name: "muscle", id: m }), 140);
  };
  return (
    <>
      <div className="card mt16">
        <div className="row" style={{ justifyContent: "space-around" }}>
          <div className="center"><BodyFigure side="front" height={250} color={color} onPick={open} selected={hover} /><div className="xs dim mt8">{t("front")}</div></div>
          <div className="center"><BodyFigure side="back" height={250} color={color} onPick={open} selected={hover} /><div className="xs dim mt8">{t("rear")}</div></div>
        </div>
        <p className="xs dim center mt8">{t("tap_muscle")}</p>
      </div>
      <div className="grid2 mt12">
        {muscles.map((m) => (
          <button key={m.id} className="list-item" onClick={() => (haptic.tap(), go({ name: "muscle", id: m.id }))}>
            <span style={{ fontSize: 20 }}>{MUSCLE_EMOJI[m.id]}</span>
            <span className="grow">
              <b className="small ellipsis" style={{ display: "block" }}>{L(m, "name")}</b>
              <span className="xs dim">{m.exercises_count} {t("exercises_n")} · {t(MUSCLE_SIDE[m.id] === "front" ? "front" : "rear")}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

const GOAL_ICON: Record<string, string> = { lose: "🔥", gain: "💪", tone: "✨", strength: "🏋️", health: "🌿" };
const PLACE_KEY: Record<string, Key> = { home: "place_home", outdoor: "place_outdoor", gym: "place_gym", any: "place_any" };

function Programs() {
  const { data, error, loading, refetch } = useQuery<any[]>("/programs", 120_000);
  const me = useQuery<any>("/me").data;
  if (loading && !data) return <div className="mt16"><Loading h={110} /></div>;
  if (error && !data) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  const list = [...(data ?? [])].sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.sort - b.sort);
  const activeId = me?.active_program?.program_id;
  return (
    <div className="col mt16">
      {list.map((p) => (
        <button key={p.slug} className={"card press" + (p.recommended ? " hero" : "")} style={{ textAlign: "left" }} onClick={() => (haptic.tap(), go({ name: "program", slug: p.slug }))}>
          <div className="row between">
            <div className="row" style={{ gap: 6 }}>
              {p.id === activeId && <span className="tag green">{t("program_active")}</span>}
              {p.recommended && p.id !== activeId && <span className="tag gold">★ {t("recommended")}</span>}
            </div>
            {p.locked ? <span className="tag"><Icon name="lock" size={12} /> {t("tier_1")}</span> : !p.is_premium ? <span className="tag green">{t("free")}</span> : null}
          </div>
          <div className="row mt8" style={{ gap: 12 }}>
            <div className="thumb" style={{ fontSize: 26 }}>{GOAL_ICON[p.goal]}</div>
            <div className="grow">
              <h3>{L(p, "title")}</h3>
              <p className="small muted" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{L(p, "description")}</p>
            </div>
          </div>
          <div className="row mt12 xs muted" style={{ gap: 14 }}>
            <span>📅 {p.weeks} {t("weeks")}</span>
            <span>🔁 {p.days_per_week} {t("days_week")}</span>
            <span>⏱ {p.minutes_per_day} {t("min")}</span>
            <span>📍 {t(PLACE_KEY[p.place])}</span>
          </div>
        </button>
      ))}
    </div>
  );
}

function Favorites() {
  useLang();
  const { data, error, loading, refetch } = useQuery<any>("/favorites", 60_000);
  const cat = useQuery<any>("/catalog", 600_000).data;
  const [zone, setZone] = useState<string | null>(null);
  if (loading && !data) return <div className="mt16"><Loading h={64} n={3} /></div>;
  if (error && !data) return <div className="mt16"><ErrorBox onRetry={refetch} /></div>;
  const all: any[] = data?.items ?? [];
  if (!all.length) return <div className="card mt16 center"><div style={{ fontSize: 36 }}>♡</div><p className="small muted mt8">{t("fav_empty")}</p></div>;
  const mName = (id: string) => L(cat?.muscles?.find((m: any) => m.id === id), "name") ?? id;
  const counts: Record<string, number> = {};
  for (const e of all) counts[e.primary_muscle] = (counts[e.primary_muscle] ?? 0) + 1;
  const items = zone ? all.filter((e) => e.primary_muscle === zone) : all;
  const color = (m: string) => (m === zone ? "#F3D199" : counts[m] ? "#D9A85B" : "#2b2b33");
  const pick = (m: string) => setZone((z) => (z === m ? null : m));
  const start = () => (haptic.ok(), go({ name: "player", title: zone ? mName(zone) : t("fav_my"), items: favToItems(items) }));
  async function remove(id: string) {
    haptic.tap();
    await api("POST", "/favorites/toggle", { exercise_id: id }).catch(() => {});
    invalidate("/favorites");
    invalidate("/exercises/");
  }
  const zones = Object.keys(counts);
  return (
    <>
      <div className="card mt16" style={{ padding: "14px 8px" }}>
        <div className="row" style={{ justifyContent: "space-around" }}>
          <div className="center"><BodyFigure side="front" height={190} color={color} onPick={pick} selected={zone} /><div className="xs dim mt8">{t("front")}</div></div>
          <div className="center"><BodyFigure side="back" height={190} color={color} onPick={pick} selected={zone} /><div className="xs dim mt8">{t("rear")}</div></div>
        </div>
        <p className="xs dim center mt8">{t("fav_zone")}</p>
      </div>
      <div className="chips mt12">
        <button className={"chip" + (!zone ? " on" : "")} onClick={() => setZone(null)}>{t("fav_all")} · {all.length}</button>
        {zones.map((m) => (
          <button key={m} className={"chip" + (zone === m ? " on" : "")} onClick={() => (haptic.select(), pick(m))}>{MUSCLE_EMOJI[m]} {mName(m)} · {counts[m]}</button>
        ))}
      </div>
      {items.length ? (
        <button className="btn gold mt12" onClick={start}><Icon name="play" size={18} /> {t("fav_start")} · {items.filter((e) => !e.locked).length} {t("fav_n")}</button>
      ) : <p className="small dim center mt16">{t("fav_none_zone")}</p>}
      <div className="col mt12">
        {items.map((e) => (
          <div key={e.id} className="list-item">
            <button className="grow" style={{ textAlign: "left" }} onClick={() => go({ name: "exercise", slug: e.slug })}>
              <b className="small ellipsis" style={{ display: "block" }}>{L(e, "name")}</b>
              <span className="xs dim">{MUSCLE_EMOJI[e.primary_muscle]} {mName(e.primary_muscle)} · {e.locked ? "🔒 " + t("tier_1") : e.unit === "time" ? "3 × 30 s" : "3 × 10–12"}</span>
            </button>
            <button className="iconbtn" style={{ width: 40, height: 40, fontSize: 22, color: "var(--gold)" }} aria-label={t("fav_removed")} onClick={() => remove(e.id)}>♥</button>
          </div>
        ))}
      </div>
      {data?.limit && <p className="xs dim center mt12">{all.length} / {data.limit}</p>}
    </>
  );
}
