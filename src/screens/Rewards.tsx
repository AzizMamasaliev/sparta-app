// Rewards: every achievement with progress, grouped; earned ones can be shared with an invite link.
import { useQuery } from "../api";
import { fmt, L, t, useLang } from "../i18n";
import { go } from "../store";
import { haptic, shareText } from "../tg";
import { Bar, ErrorBox, Loading, Section, TopBar } from "../ui";

const BOT = "Spartafit_bot";
export const ACH_ICON: Record<string, string> = {
  fire: "🔥", shield: "🛡", crown: "👑", helmet: "🪖", weight: "🏋️", bowl: "🍲", spears: "🤝", banner: "🚩", star: "⭐", trophy: "🏆",
};
const GROUPS: [string, string, string][] = [
  ["streak", "Seriyalar", "Серии дней"],
  ["train", "Mashgʻulotlar", "Тренировки"],
  ["food", "Ovqatlanish", "Питание"],
  ["friends", "Doʻstlar", "Друзья"],
  ["loyal", "SPARTA bilan", "Со SPARTA"],
];

export default function Rewards() {
  const lang = useLang();
  const ru = lang === "ru";
  const { data, error, loading, refetch } = useQuery<any>("/rewards", 30_000);
  const me = useQuery<any>("/me").data;
  if (loading && !data) return <div className="screen"><TopBar /><Loading /></div>;
  if (error && !data) return <div className="screen"><TopBar /><ErrorBox onRetry={refetch} /></div>;
  const items: any[] = data?.items ?? [];
  const earned = items.filter((a) => a.earned_at).length;
  const link = `https://t.me/${BOT}?start=ref_${me?.user?.ref_code ?? ""}`;
  const share = (a: any) => {
    haptic.tap();
    shareText(link, ru
      ? `${ACH_ICON[a.icon] ?? "🏆"} Я получил награду «${a.title_ru}» в SPARTA! А ты сможешь? Присоединяйся 💪`
      : `${ACH_ICON[a.icon] ?? "🏆"} SPARTA’da «${a.title_uz}» mukofotini oldim! Sen ham uddalaysanmi? Qoʻshil 💪`);
  };
  const next = items.filter((a) => !a.earned_at && !a.locked_tier && a.metric).sort((a, b) => b.value / b.goal - a.value / a.goal)[0];

  return (
    <div className="screen">
      <TopBar title={ru ? "Награды" : "Mukofotlar"} />
      <div className="card hero center">
        <div style={{ fontSize: 44 }}>🏆</div>
        <h2 className="mt8">{earned} / {items.length}</h2>
        <p className="small muted">{ru ? "наград получено" : "ta mukofot olindi"}</p>
        {next && (
          <div className="mt12" style={{ textAlign: "left" }}>
            <div className="row between small"><span>{ru ? "Ближайшая" : "Eng yaqini"}: <b>{L(next, "title")}</b></span><span className="dim">{fmt(next.value)} / {fmt(next.goal)}</span></div>
            <div className="mt8"><Bar value={next.value} max={next.goal} /></div>
          </div>
        )}
      </div>

      {GROUPS.map(([g, uz, rus]) => {
        const list = items.filter((a) => a.grp === g);
        if (!list.length) return null;
        return (
          <Section key={g} title={ru ? rus : uz}>
            <div className="col" style={{ gap: 8 }}>
              {list.map((a) => {
                const got = !!a.earned_at;
                return (
                  <div key={a.id} className="card tight row" style={{ gap: 12, opacity: got ? 1 : 0.85 }}>
                    <span style={{ fontSize: 30, filter: got ? "none" : "grayscale(1)", opacity: got ? 1 : 0.5 }}>{ACH_ICON[a.icon] ?? "🏆"}</span>
                    <div className="grow">
                      <div className="row between"><b className="small">{L(a, "title")}</b>{a.xp ? <span className="xs gold">+{a.xp} XP</span> : null}</div>
                      <div className="xs muted">{L(a, "desc")}</div>
                      {a.locked_tier ? (
                        <button className="xs gold mt4" onClick={() => go({ name: "paywall", from: "rewards" })}>🔒 {t("tier_2")}</button>
                      ) : got ? (
                        <div className="row between mt4">
                          <span className="xs green">✓ {new Date(a.earned_at).toLocaleDateString(ru ? "ru-RU" : "uz-UZ")}</span>
                          <button className="xs gold" onClick={() => share(a)}>{ru ? "Поделиться ↗" : "Ulashish ↗"}</button>
                        </div>
                      ) : a.metric ? (
                        <div className="mt4"><Bar value={a.value} max={a.goal} /><div className="xs dim mt4">{fmt(a.value)} / {fmt(a.goal)}</div></div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        );
      })}
      <div style={{ height: 24 }} />
    </div>
  );
}
