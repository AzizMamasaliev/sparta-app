// Browser mode (outside Telegram): web admin at  …/sparta-app/#admin  with Telegram Login Widget sessions.
import { inTelegram } from "./tg";

const KEY = "sp_web_session";
export const WEB_ADMIN = !inTelegram && location.hash.startsWith("#admin");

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
