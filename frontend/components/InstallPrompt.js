"use client";
import { useEffect, useState } from "react";

const DISMISS_KEY = "polaris_install_dismissed_until";
const DISMISS_DAYS = 14;

function env() {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|Messenger|Line\/|TikTok|musical_ly|Snapchat/i.test(ua);
  return { ios, standalone, inApp };
}

function dismissedNow() {
  try { return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now(); } catch { return false; }
}

/** «Апп болгон суулгах» санал: Android/desktop — суулгах товч, iPhone — Home Screen заавар.
 *  Суусан, хаасан, эсвэл дэмжихгүй хөтөч дээр юу ч харуулахгүй. */
export default function InstallPrompt() {
  const [mode, setMode] = useState(null); // null | "prompt" | "ios"
  const [deferred, setDeferred] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let e0;
    try { e0 = env(); } catch { return; }
    if (e0.standalone || e0.inApp || dismissedNow()) return;
    if (e0.ios) { setMode("ios"); return; }
    const onPrompt = (e) => { e.preventDefault(); setDeferred(e); setMode("prompt"); };
    const onInstalled = () => { setMode(null); setDeferred(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 86400000)); } catch {}
    setMode(null);
  }

  async function install() {
    if (!deferred) return;
    try {
      deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome !== "accepted") dismiss();
    } catch {}
    setDeferred(null);
    setMode(null);
  }

  if (!mode) return null;
  return (
    <div className="install" role="region" aria-label="Апп суулгах">
      <img src="/icons/icon-192.png" alt="" width="44" height="44" />
      <div className="install-text">
        <b>Polaris AI-г утсандаа суулгах</b>
        {mode === "ios" ? (
          <span>Safari-гийн <b>Хуваалцах</b> (⬆️) товч → <b>«Add to Home Screen»</b> дарна. Интернэтгүй үед ч хадгалсан мэдээллээ харна.</span>
        ) : (
          <span>Апп шиг нээгдэж, интернэтгүй үед ч хадгалсан мэдээллээ харна.</span>
        )}
      </div>
      <div className="install-btns">
        {mode === "prompt" && <button type="button" className="install-go" onClick={install}>📲 Суулгах</button>}
        <button type="button" className="install-x" onClick={dismiss} aria-label="Хаах">{mode === "prompt" ? "Дараа" : "Ойлголоо"}</button>
      </div>
    </div>
  );
}
