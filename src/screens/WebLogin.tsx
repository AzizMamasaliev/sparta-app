// Browser admin sign-in with the Telegram Login Widget (bot domain must be set in @BotFather → /setdomain).
import { useEffect, useRef, useState } from "react";
import { API_URL } from "../api";
import { setWebSession } from "../web";
import { Shield } from "../ui";

declare global {
  interface Window { onSpartaAuth?: (u: Record<string, unknown>) => void }
}

export default function WebLogin({ mode = "admin" }: { mode?: "admin" | "app" }) {
  const box = useRef<HTMLDivElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    window.onSpartaAuth = async (u) => {
      setMsg("Проверяем…");
      try {
        const res = await fetch(API_URL + "/web/login" + (mode === "app" ? "?mode=app" : ""), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(u) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setMsg(data.error === "not_registered" ? "Этот аккаунт ещё не заходил в бота @Spartafit_bot. Откройте бота и нажмите «Старт»." : "Не удалось войти. Попробуйте ещё раз.");
          return;
        }
        if (mode === "admin" && !data.is_admin) {
          setMsg("У этого аккаунта нет прав администратора.");
          return;
        }
        setWebSession(data.token);
        location.reload();
      } catch {
        setMsg("Нет соединения. Попробуйте ещё раз.");
      }
    };
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-widget.js?22";
    s.async = true;
    s.setAttribute("data-telegram-login", "Spartafit_bot");
    s.setAttribute("data-size", "large");
    s.setAttribute("data-radius", "12");
    s.setAttribute("data-onauth", "onSpartaAuth(user)");
    s.setAttribute("data-request-access", "write");
    box.current?.appendChild(s);
  }, []);
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div className="card center" style={{ maxWidth: 420, width: "100%", padding: "36px 28px" }}>
        <div style={{ display: "flex", justifyContent: "center" }}><Shield size={64} /></div>
        <h1 className="mt16">{mode === "admin" ? "SPARTA · Админ-панель" : "SPARTA"}</h1>
        <p className="small muted mt8">{mode === "admin" ? "Вход через Telegram. Доступ только для администраторов." : "Войдите через Telegram — Ваши тренировки, питание и прогресс те же, что в боте. / Telegram orqali kiring — mashgʻulotlar va natijalar botdagi bilan bir xil."}</p>
        <div ref={box} className="mt24" style={{ minHeight: 48, display: "flex", justifyContent: "center" }} />
        {mode === "app" && <p className="xs dim mt16">Нет Telegram-аккаунта? Он нужен для входа: так данные синхронизируются с ботом.</p>}
        <p className="xs mt16"><a href="./" style={{ color: "var(--tx2)" }}>← На сайт / Saytga</a></p>
        {msg && <p className="small mt16" style={{ color: "var(--gold)" }}>{msg}</p>}
      </div>
    </div>
  );
}
