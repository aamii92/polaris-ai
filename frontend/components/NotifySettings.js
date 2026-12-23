"use client";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";

const PREF_KEY = "polaris_notify_v1";

function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function detectSupport() {
  if (typeof window === "undefined") return "unknown";
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // Instagram, Facebook, Messenger, TikTok г.м. апп доторх хөтөч мэдэгдэл дэмждэггүй
  if (/Instagram|FBAN|FBAV|FB_IAB|Messenger|Line\/|TikTok|musical_ly|Snapchat|; wv\)/i.test(navigator.userAgent)) return ios ? "inapp-ios" : "inapp";
  if (ios && !standalone) return "ios-install";
  return ok ? "ok" : "unsupported";
}

function Check({ checked, onChange, title, desc, disabled }) {
  return (
    <label className={"ntf-row" + (disabled ? " dis" : "")}>
      <span>
        <b>{title}</b>
        <small>{desc}</small>
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i className="ntf-check" aria-hidden="true" />
    </label>
  );
}

/** Утсанд мэдэгдэл: гангийн эрсдэл нэмэгдэх, цаг агаарын аюултай үзэгдэл. Бүртгэл шаардахгүй. */
export default function NotifySettings({ soums, defaultSoumId, role, onPickHome, onStatus }) {
  const [support, setSupport] = useState("unknown");
  const [soumId, setSoumId] = useState(defaultSoumId || "");
  const [drought, setDrought] = useState(true);
  const [weather, setWeather] = useState(true);
  const [sub, setSub] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [msg, setMsg] = useState(null); // { ok, text }

  const options = useMemo(
    () =>
      (soums || [])
        .map((s) => ({ id: s.soum_id, label: `${s.aimag_name} · ${s.soum_name}`, s }))
        .sort((a, b) => a.label.localeCompare(b.label, "mn")),
    [soums]
  );

  // Хадгалсан тохиргоо + одоогийн бүртгэлийг сэргээх
  useEffect(() => {
    const sup = detectSupport();
    setSupport(sup);
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "null");
      if (p) {
        if (p.soum_id) setSoumId(p.soum_id);
        setDrought(p.drought !== false);
        setWeather(p.weather !== false);
      }
    } catch {}
    if (sup !== "ok") { setChecking(false); return; }
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => reg.pushManager.getSubscription())
      .then((s) => setSub(s))
      .catch(() => setMsg({ok:false, text:"Бүртгэлийг шалгаж чадсангүй. Дахин оролдоорой."}))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => { if (!soumId && defaultSoumId) setSoumId(defaultSoumId); }, [defaultSoumId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onStatus?.(!!sub); }, [sub]); // eslint-disable-line react-hooks/exhaustive-deps

  function savePrefs(p) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch {}
  }

  async function sendToServer(s, prefs) {
    await api.pushSubscribe({ subscription: s.toJSON(), soum_id: prefs.soum_id, drought: prefs.drought, weather: prefs.weather, role });
  }

  async function enable() {
    if (!soumId) { setMsg({ ok: false, text: "Эхлээд нутгаа сонгоно уу." }); return; }
    if (!drought && !weather) { setMsg({ ok: false, text: "Дор хаяж нэг төрлийн мэдэгдэл сонгоно уу." }); return; }
    setBusy(true); setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setMsg({ ok: false, text: "Мэдэгдэл зөвшөөрөгдсөнгүй. Хөтчийн тохиргооноос энэ сайтын «Notifications»-ийг Allow болгоно уу." });
        return;
      }
      const { public_key } = await api.pushKey();
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const s = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(public_key) }));
      const prefs = { soum_id: soumId, drought, weather };
      await sendToServer(s, prefs);
      savePrefs(prefs);
      setSub(s);
      const picked = options.find((o) => o.id === soumId)?.s;
      if (picked) onPickHome?.(picked);
      reg.showNotification("✅ Polaris AI", {
        body: `${picked?.soum_name || "Таны нутаг"}: мэдэгдэл асаалттай. Сэрэмжлүүлэг гарвал энд ирнэ.`,
        icon: "/icons/icon-192.png", badge: "/icons/badge-72.png", tag: "polaris-welcome", lang: "mn",
      });
      setMsg({ ok: true, text: "Мэдэгдэл асаалаа. Туршилтын мэдэгдэл ирсэн байх ёстой." });
    } catch (e) {
      setMsg({ ok: false, text: "Асааж чадсангүй: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try {
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await api.pushUnsubscribe(endpoint).catch(() => {});
      }
      setSub(null);
      setMsg({ ok: true, text: "Мэдэгдэл унтарлаа." });
    } finally {
      setBusy(false);
    }
  }

  // Асаалттай үед тохиргоо өөрчлөгдвөл серверт шууд хадгална
  async function update(next) {
    const prefs = { soum_id: soumId, drought, weather, ...next };
    if (next.soum_id !== undefined) setSoumId(next.soum_id);
    if (next.drought !== undefined) setDrought(next.drought);
    if (next.weather !== undefined) setWeather(next.weather);
    savePrefs(prefs);
    if (!sub) return;
    if (!prefs.drought && !prefs.weather) { await disable(); return; }
    setBusy(true); setMsg(null);
    try {
      await sendToServer(sub, prefs);
      if (next.soum_id) {
        const picked = options.find((o) => o.id === next.soum_id)?.s;
        if (picked) onPickHome?.(picked);
      }
      setMsg({ ok: true, text: "Хадгаллаа ✓" });
    } catch (e) {
      setMsg({ ok: false, text: "Хадгалж чадсангүй: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  }

  function openInChrome() {
    const u = new URL(window.location.href);
    window.location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setMsg({ ok: true, text: "Холбоос хуулагдлаа. Chrome эсвэл Safari нээгээд хаягийн мөрөнд буулгана уу." });
    } catch {
      setMsg({ ok: false, text: `Холбоос: ${window.location.origin}` });
    }
  }

  function openInChrome() {
    const u = new URL(window.location.href);
    window.location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setMsg({ ok: true, text: "Холбоос хуулагдлаа. Chrome эсвэл Safari нээгээд хаягийн мөрөнд буулгана уу." });
    } catch {
      setMsg({ ok: false, text: `Холбоос: ${window.location.origin}` });
    }
  }

  return (
    <div className="ntf">
      <div className="ntf-status" data-active={!!sub} role="status">
        <span className="status-dot" />
        <div><b>{checking ? "Төлөв шалгаж байна…" : sub ? "Мэдэгдэл идэвхтэй" : "Мэдэгдэл идэвхгүй"}</b>
          <small>Энэ хөтөч, төхөөрөмжийн бүртгэл</small></div>
      </div>
      <div className="ntf-field">
      <label className="ntf-label" htmlFor="ntf-soum">Миний нутаг</label>
      <select id="ntf-soum" className="ntf-select" value={soumId} disabled={busy || checking || !options.length} onChange={(e) => update({ soum_id: e.target.value })}>
        <option value="" disabled>{options.length ? "Сумаа сонгоно уу" : "Нутгийн мэдээлэл ачаалж байна…"}</option>
        {soumId && !options.some((o) => o.id === soumId) && <option value={soumId}>Хадгалсан нутаг ({soumId})</option>}
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      </div>
      <div className="ntf-types">
        <div className="ntf-label">Мэдэгдлийн төрөл</div>
      <Check disabled={busy || checking} checked={drought} onChange={(v) => update({ drought: v })} title="Гангийн сэрэмжлүүлэг" desc="Гангийн эрсдэл нэмэгдэх үед" />
      <Check disabled={busy || checking} checked={weather} onChange={(v) => update({ weather: v })} title="Цаг агаарын сэрэмжлүүлэг" desc="Хүчтэй салхи, цас, хүйтрэл" />
      </div>

      {support === "inapp" || support === "inapp-ios" ? (
        <div className="ntf-hint">
          Та Instagram/Facebook доторх хөтчөөр орсон байна — энд мэдэгдэл ажилладаггүй.{" "}
          {support === "inapp"
            ? <>Баруун дээд талын <b>⋮</b> → <b>«Open in Chrome»</b> дарна уу.</>
            : <>Баруун доод/дээд талын <b>⋯</b> → <b>«Open in Safari»</b> дарна уу.</>}
          <div className="ntf-actions">
            {support === "inapp" && <button type="button" className="ntf-btn" onClick={openInChrome}>Chrome-оор нээх</button>}
            <button type="button" className="ntf-btn ghost" onClick={copyLink}>📋 Холбоос хуулах</button>
          </div>
        </div>
      ) : support === "ios-install" ? (
        <div className="ntf-hint">
          📱 <b>iPhone дээр:</b> Safari-гийн доод талын <b>Хуваалцах</b> (⬆️) товч → <b>«Add to Home Screen»</b> дарж апп болгон нэмээд,
          нүүр дэлгэцээс нээж энд мэдэгдлээ асаана уу.
        </div>
      ) : support === "unsupported" ? (
        <div className="ntf-hint">Энэ хөтөч мэдэгдэл дэмжихгүй байна. Chrome эсвэл Safari (iOS 16.4+) ашиглана уу.</div>
      ) : sub ? (
        <button type="button" className="ntf-btn on" onClick={disable} disabled={busy || checking}>
          {busy ? "Түр хүлээнэ үү…" : "Мэдэгдэл унтраах"}
        </button>
      ) : (
        <button type="button" className="ntf-btn" onClick={enable} disabled={busy || checking || support !== "ok" || !soumId || !options.some((o) => o.id === soumId) || (!drought && !weather)}>
          {busy ? "Асааж байна…" : "Мэдэгдэл асаах"}
        </button>
      )}

      {msg && <div role={msg.ok ? "status" : "alert"} className={"ntf-msg" + (msg.ok ? " ok" : " err")}>{msg.text}</div>}
      <p className="ntf-note">Өдөрт 2 удаа (07:00, 19:00) шалгаж, шинэ сэрэмжлүүлэг гарвал л мэдэгдэнэ. Таамаг тул баталгаагүй, албан мэдээг ЦУОШГ-аас тодруулна уу.</p>
    </div>
  );
}
