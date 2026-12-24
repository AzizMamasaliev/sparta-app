import { createRoot } from "react-dom/client";
import App from "./App";
import WebLogin from "./screens/WebLogin";
import { WEB_ADMIN, webSession } from "./web";
import { tgReady } from "./tg";
import { getLang } from "./i18n";
import "./styles.css";

tgReady();
document.documentElement.lang = getLang();
if (WEB_ADMIN) document.body.classList.add("webwide");
createRoot(document.getElementById("root")!).render(WEB_ADMIN && !webSession() ? <WebLogin /> : <App />);
