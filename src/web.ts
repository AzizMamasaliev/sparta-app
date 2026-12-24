// Browser modes (outside Telegram):
//   #admin → web admin (Telegram Login, admins only)   #app → web version of the app (Telegram Login)
//   ?mock / ?admin=1 / ?partner=1 / #demo → in-memory demo   anything else → public website (landing)
import { inTelegram } from "./tg";

const KEY = "sp_web_session";
const q = new URLSearchParams(location.search);
export const WEB_ADMIN = !inTelegram && location.hash.startsWith("#admin");
export const WEB_APP = !inTelegram && location.hash.startsWith("#app");
export const WEB = WEB_ADMIN || WEB_APP;
export const DEMO = !inTelegram && (q.has("mock") || q.has("admin") || q.has("partner") || location.hash.startsWith("#demo"));
export const LANDING = !inTelegram && !WEB && !DEMO;

export function webSession(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function setWebSession(token: string | null) {
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
}
export function webLogout() {
  setWebSession(null);
  location.reload();
}
/** Switch browser mode (hash) and reload, e.g. goWeb("#app"). */
export function goWeb(hash: string) {
  location.hash = hash;
  location.reload();
}
