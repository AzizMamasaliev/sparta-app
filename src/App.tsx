import { useEffect } from "react";
import { MOCK, useQuery } from "./api";
import { getLang, setLang, t, useLang } from "./i18n";
import { back, nav, setTab, type Route, type Tab } from "./store";
import { haptic, setBack, startParam, tgUser } from "./tg";
import { go } from "./store";
import { ErrorBox, Icon, Shield } from "./ui";
import Onboarding from "./screens/Onboarding";
import Today from "./screens/Today";
import Train from "./screens/Train";
import { ExerciseScreen, MuscleScreen, ProgramScreen } from "./screens/Catalog";
import Player from "./screens/Player";
import Food from "./screens/Food";
import Progress from "./screens/Progress";
import Rewards from "./screens/Rewards";
import CoachScreen, { CoachClient } from "./screens/Coach";
import Profile, { EditProfile, Paywall, Squads } from "./screens/Profile";
import PartnerCabinet from "./screens/PartnerCabinet";
import Admin, { AdminPartner, AdminUser, AdminUsersOf } from "./screens/Admin";
import { api } from "./api";
import { WEB_ADMIN, webLogout } from "./web";

const TABS: [Tab, string, Parameters<typeof t>[0]][] = [
  ["today", "today", "tab_today"], ["train", "train", "tab_train"], ["food", "food", "tab_food"],
  ["progress", "progress", "tab_progress"], ["profile", "profile", "tab_profile"],
];

export default function App() {
  useLang();
  const { tab, stack, toast } = nav.use();
  const { data: me, error, refetch } = useQuery<any>("/me", 30_000);
  const top: Route | undefined = stack[stack.length - 1];

  // server language wins on first load if user never chose locally
  useEffect(() => {
    if (me?.user?.lang && !localStorage.getItem("sp_lang") && me.user.lang !== getLang()) setLang(me.user.lang);
  }, [me?.user?.lang]);

  // Deep links from the bot: startapp=program_<slug>
  useEffect(() => {
    if (me?.profile?.onboarding_done_at && (startParam === "coach" || startParam === "partner") && !sessionStorage.getItem("sp_deeplink")) {
      sessionStorage.setItem("sp_deeplink", "1");
      setTab("profile");
      go({ name: startParam });
      return;
    }
    if (me?.profile?.onboarding_done_at && startParam?.startsWith("program_") && !sessionStorage.getItem("sp_deeplink")) {
      sessionStorage.setItem("sp_deeplink", "1");
      setTab("train");
      go({ name: "program", slug: startParam.slice(8) });
    }
  }, [me?.profile?.onboarding_done_at]);

  // Activity + client errors for the owner dashboard (fire-and-forget)
  useEffect(() => {
    if (!me?.user?.id || sessionStorage.getItem("sp_open")) return;
    sessionStorage.setItem("sp_open", "1");
    api("POST", "/events", { kind: "app_open", props: { start: startParam ?? null } }).catch(() => {});
  }, [me?.user?.id]);
  useEffect(() => {
    let sent = 0;
    const report = (message: string, stack?: string) => {
      if (sent++ > 3) return;
      api("POST", "/client-error", { message, stack, path: location.hash, ua: navigator.userAgent }).catch(() => {});
    };
    const onErr = (e: ErrorEvent) => report(String(e.message), e.error?.stack);
    const onRej = (e: PromiseRejectionEvent) => {
      const r: any = e.reason;
      if (r?.status && r.status < 500) return; // expected API answers (402, 409 …)
      report(String(r?.message ?? r), r?.stack);
    };
    addEventListener("error", onErr);
    addEventListener("unhandledrejection", onRej);
    return () => (removeEventListener("error", onErr), removeEventListener("unhandledrejection", onRej));
  }, []);

  useEffect(() => {
    setBack(stack.length ? () => back() : null);
    window.scrollTo(0, 0);
  }, [stack.length, tab]);

  if (error && !me)
    return <div className="screen" style={{ paddingTop: "30vh" }}><ErrorBox onRetry={refetch} /></div>;
  if (!me)
    return <div style={{ display: "grid", placeItems: "center", height: "100vh" }}><div className="pulse"><Shield size={72} /></div></div>;
  if (WEB_ADMIN) {
    if (!me.user?.is_admin) return <div className="screen center" style={{ paddingTop: "30vh" }}><p>Нет прав администратора.</p><button className="btn dark mt16" onClick={webLogout}>Выйти</button></div>;
    let ws: JSX.Element;
    switch (top?.name) {
      case "adminUser": ws = <AdminUser key={top.id} id={top.id} />; break;
      case "adminPartner": ws = <AdminPartner key={top.id} id={top.id} />; break;
      case "adminUsersOf": ws = <AdminUsersOf key={top.id} id={top.id} title={top.title} />; break;
      default: ws = <Admin />;
    }
    return (
      <div className="app">
        <div className="webbar">
          <b>SPARTA · Админ</b>
          <span className="grow" />
          <span className="small muted">{me.user?.first_name}</span>
          <button className="btn dark sm" onClick={webLogout}>Выйти</button>
        </div>
        <div key={top ? stack.length + top.name : "admin"}>{ws}</div>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }
  if (!me.profile?.onboarding_done_at)
    return <Onboarding firstName={me.user?.first_name ?? tgUser?.first_name} onDone={() => (setTab("today"), refetch())} />;

  let screen: JSX.Element;
  if (top) {
    switch (top.name) {
      case "muscle": screen = <MuscleScreen key={top.id} id={top.id} />; break;
      case "exercise": screen = <ExerciseScreen key={top.slug} slug={top.slug} />; break;
      case "program": screen = <ProgramScreen key={top.slug} slug={top.slug} />; break;
      case "player": screen = <Player items={top.items} dayId={top.dayId} title={top.title} />; break;
      case "paywall": screen = <Paywall from={top.from} />; break;
      case "editProfile": screen = <EditProfile />; break;
      case "squads": screen = <Squads />; break;
      case "admin": screen = <Admin />; break;
      case "partner": screen = <PartnerCabinet />; break;
      case "adminUser": screen = <AdminUser key={top.id} id={top.id} />; break;
      case "adminPartner": screen = <AdminPartner key={top.id} id={top.id} />; break;
      case "rewards": screen = <Rewards />; break;
      case "coach": screen = <CoachScreen />; break;
      case "coachClient": screen = <CoachClient key={top.id} id={top.id} name={top.title} />; break;
      case "adminUsersOf": screen = <AdminUsersOf key={top.id} id={top.id} title={top.title} />; break;
    }
  } else {
    screen = {
      today: <Today me={me} />, train: <Train />, food: <Food premium={!!me.premium} />,
      progress: <Progress me={me} />, profile: <Profile me={me} />,
    }[tab];
  }
  const hideTabs = top && ["player", "paywall", "exercise", "program", "editProfile", "admin", "partner", "adminUser", "adminPartner", "adminUsersOf", "rewards", "coach", "coachClient"].includes(top.name);

  return (
    <div className="app">
      {MOCK && <div className="demo-bar">{t("demo")}</div>}
      <div key={top ? stack.length + top.name : tab}>{screen!}</div>
      {!hideTabs && (
        <div className="tabbar">
          <nav>
            {TABS.map(([id, icon, label]) => (
              <button key={id} className={tab === id && !top ? "on" : ""} onClick={() => (haptic.select(), setTab(id))}>
                <Icon name={icon} />
                {t(label)}
              </button>
            ))}
          </nav>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
