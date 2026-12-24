import { createRoot } from "react-dom/client";
import App from "./App";
import WebLogin from "./screens/WebLogin";
import { LANDING, WEB, WEB_ADMIN, webSession } from "./web";
import Landing from "./screens/Landing";
import { tgReady } from "./tg";
import { getLang } from "./i18n";
import "./styles.css";

tgReady();
document.documentElement.lang = getLang();
if (WEB_ADMIN) document.body.classList.add("webwide");
const root = createRoot(document.getElementById("root")!);
if (LANDING) root.render(<Landing />);
else if (WEB && !webSession()) root.render(<WebLogin mode={WEB_ADMIN ? "admin" : "app"} />);
else root.render(<App />);
