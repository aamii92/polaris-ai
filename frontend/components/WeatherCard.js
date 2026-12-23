"use client";
import { useEffect, useRef, useState } from "react";
import { normalizeWeather, weatherView, todayUB, addDays, fmtDateTimeMn, saveWeather, getWeather } from "../lib/offlineDb";
import { reportNet } from "../lib/useNetStatus";

const CACHE = new Map(); // soum_id → онлайнаар татсан бичлэг (санах ойд)
const FRESH_MS = 30 * 60 * 1000;

// WMO цаг агаарын кодын тайлбар (Open-Meteo)
function describe(code) {
  if (code === 0) return ["☀️", "Цэлмэг"];
  if (code === 1) return ["🌤️", "Багавтар үүлтэй"];
  if (code === 2) return ["⛅", "Үүлэрхэг"];
  if (code === 3) return ["☁️", "Бүрхэг"];
  if (code === 45 || code === 48) return ["🌫️", "Манантай"];
  if (code >= 51 && code <= 57) return ["🌦️", "Шиврэх бороо"];
  if (code >= 61 && code <= 67) return ["🌧️", "Бороотой"];
  if (code >= 71 && code <= 77) return ["🌨️", "Цастай"];
  if (code >= 80 && code <= 82) return ["🌦️", "Аадар бороо"];
  if (code === 85 || code === 86) return ["🌨️", "Цасан шуурга"];
  if (code >= 95) return ["⛈️", "Аянга цахилгаантай"];
  return ["🌡️", "—"];
}

// Хүйтэнд "цас", дулаанд "бороо" гэж харуулна
function precipKind(mm, snowCm, tmax) {
  if (!mm && !snowCm) return null;
  if (snowCm > 0) return tmax <= 3 ? "snow" : "mixed";
  return tmax <= 0 ? "snow" : "rain";
}

const DAYS = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"];
const DAYS_LONG = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"];

/** Огноог өнөөдөртэй харьцуулж шошголно (хадгалсан өгөгдөлд индексээр биш огноогоор) */
function dayLabel(t, today) {
  if (t === today) return "Өнөөдөр";
  if (t === addDays(today, 1)) return "Маргааш";
  const [, m, dd] = t.split("-").map(Number);
  return `${m}/${dd} ${DAYS_LONG[new Date(t + "T00:00:00").getDay()]}`;
}

function windText(ms) {
  if (ms == null) return "—";
  const label = ms < 4 ? "сул" : ms < 9 ? "дунд" : ms < 14 ? "хүчтэй" : "маш хүчтэй";
  return `${Math.round(ms)} м/с · ${label}`;
}

function weatherUrl(lat, lon) {
  return (
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,snowfall,weather_code,wind_speed_10m" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max" +
    "&wind_speed_unit=ms&timezone=Asia%2FUlaanbaatar&forecast_days=16"
  );
}

const r0 = (v) => (v === null || v === undefined ? "—" : Math.round(v));

/** Сонгосон сумын цаг агаар (Open-Meteo, түлхүүр шаардлагагүй).
 *  Онлайнаар амжилттай татвал IndexedDB-д хадгална; татаж чадахгүй бол хадгалсныг харуулна. */
export default function WeatherCard({ soumId, aimag, lat, lon, name, hideTitle = false }) {
  const [rec, setRec] = useState(null);
  const [mode, setMode] = useState("loading"); // loading | live | cached | none
  const [retryTick, setRetryTick] = useState(0);
  const inflight = useRef(false);
  const id = soumId || (lat != null && lon != null ? `${lat.toFixed(2)},${lon.toFixed(2)}` : null);

  useEffect(() => {
    if (!id || lat == null || lon == null) return;
    const hit = CACHE.get(id);
    if (hit && Date.now() - Date.parse(hit.fetched_at) < FRESH_MS) {
      setRec(hit); setMode("live");
      return;
    }
    let alive = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    inflight.current = true;
    setMode((m) => (m === "live" || m === "cached" ? m : "loading"));
    fetch(weatherUrl(lat, lon), { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("weather " + r.status))))
      .then((j) => {
        const n = normalizeWeather(j, { soum_id: id, soum_name: name, aimag_name: aimag, latitude: lat, longitude: lon });
        CACHE.set(id, n);
        reportNet(true);
        if (!alive) return;
        setRec(n); setMode("live");
        if (soumId) saveWeather(n).catch(() => {}); // хадгалж чадаагүй ч харуулсаар байна
      })
      .catch(async (e) => {
        if (!alive) return;
        if (e?.name === "TypeError") reportNet(false);
        const saved = soumId ? await getWeather(soumId).catch(() => null) : null;
        if (!alive) return;
        if (saved) { setRec(saved); setMode("cached"); } else { setRec(null); setMode("none"); }
      })
      .finally(() => { clearTimeout(timer); inflight.current = false; });
    return () => { alive = false; clearTimeout(timer); ctrl.abort(); };
  }, [id, lat, lon, retryTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Интернэт эргэж холбогдоход нэг удаа дахин оролдоно (давтан хүсэлт явуулахгүй)
  useEffect(() => {
    if (mode !== "cached" && mode !== "none") return;
    const retry = (e) => {
      if (e.type === "polaris:net" && !e.detail?.ok) return;
      if (!inflight.current) setRetryTick((t) => t + 1);
    };
    window.addEventListener("online", retry);
    window.addEventListener("polaris:net", retry);
    return () => { window.removeEventListener("online", retry); window.removeEventListener("polaris:net", retry); };
  }, [mode]);

  if (mode === "loading" && !rec) return <div className="weather skeleton">Цаг агаар ачаалж байна…</div>;
  if (mode === "none" || !rec)
    return (
      <div className="weather weather-err">
        Цаг агаарын мэдээлэл авах боломжгүй байна. Энэ сумын хадгалсан мэдээлэл алга —
        интернэттэй үед «📥 Offline хадгалах» дарж хадгалаарай.
      </div>
    );

  const today = todayUB();
  const view = weatherView(rec, today);
  const cached = mode === "cached";
  const c = rec.current || {};
  const [icon, text] = describe(c.weather_code);
  const week = view.days.slice(0, 5);
  const alerts = view.alerts.map((a) => ({ ...a, day: dayLabel(a.date, today) }));
  const danger = alerts.some((a) => a.level === 2);
  const showNow = !cached || view.fetchedToday;

  return (
    <div className="weather">
      {!hideTitle && (
        <div className="weather-head">
          <div className="weather-title" title="Эх сурвалж: Open-Meteo. Ган гачгийн таамгаас тусдаа, өнөөдрийн бодит цаг агаар.">🌤 Цаг агаар · {name}</div>
        </div>
      )}

      {cached && (
        <div className="offline-note">
          <b>📴 Хадгалсан цаг агаар</b>
          <span>Хамгийн сүүлд шинэчилсэн: {fmtDateTimeMn(rec.fetched_at)}</span>
          {view.expired
            ? <span className="expired">⌛ Хадгалсан таамгийн хугацаа дууссан. Шинэ таамаглал авахад интернэт шаардлагатай.</span>
            : <span>Шинэ таамаглал авахад интернэт шаардлагатай.</span>}
        </div>
      )}

      {showNow ? (
        <div className="weather-now">
          <div className="weather-icon" aria-hidden="true">{icon}</div>
          <div>
            <div className="weather-temp">{r0(c.temperature_c)}°C</div>
            <div className="weather-desc">{cached ? `${text} · ${fmtDateTimeMn(rec.fetched_at).split(", ")[1]}-ийн байдал` : text}</div>
          </div>
          <ul className="weather-facts">
            <li><span>Мэдрэгдэх</span><b>{r0(c.feels_like_c)}°C</b></li>
            <li><span>Чийгшил</span><b>{c.humidity_pct == null ? "—" : `${Math.round(c.humidity_pct)}%`}</b></li>
            <li><span>Салхи</span><b>{windText(c.wind_ms)}</b></li>
            <li>
              <span>{c.snow_cm > 0 || c.temperature_c <= 0 ? "Цас" : "Бороо"}</span>
              <b>{c.snow_cm > 0 ? `${c.snow_cm} см` : c.precip_mm == null ? "—" : `${c.precip_mm} мм`}</b>
            </li>
          </ul>
        </div>
      ) : (
        <p className="muted small">Одоогийн цаг агаарыг харахад интернэт шаардлагатай (хадгалсан нь {fmtDateTimeMn(rec.fetched_at)}-ийнх тул харуулахгүй).</p>
      )}

      {week.length > 0 && (
        <div className="weather-days">
          {week.map((day) => {
            const t = day.date;
            const dt = new Date(t + "T00:00:00");
            const [ic] = describe(day.weather_code);
            return (
              <div key={t} className="wday">
                <div className="wday-name">{t === today ? <><span className="lbl-long">Өнөөдөр</span><span className="lbl-short">Өнөө</span></> : DAYS[dt.getDay()]}</div>
                <div className="wday-ico" aria-hidden="true">{ic}</div>
                <div className="wday-t" title="Өдрийн хамгийн их / шөнийн хамгийн бага">
                  <b>{r0(day.max_c)}°</b>
                  <span>{r0(day.min_c)}°</span>
                </div>
                {(() => {
                  const k = precipKind(day.precip_mm, day.snow_cm, day.max_c);
                  if (!k) return <div className="wday-r none" title="Хур тунадасгүй">—</div>;
                  const n1 = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
                  if (k === "snow") return <div className="wday-r snow" title="Цас">❄️{n1(day.snow_cm || day.precip_mm)}{day.snow_cm ? "см" : "мм"}</div>;
                  if (k === "mixed") return <div className="wday-r snow" title="Бороо, цас">🌨{n1(day.precip_mm)}мм</div>;
                  return <div className="wday-r" title="Бороо">💧{n1(day.precip_mm)}мм</div>;
                })()}
              </div>
            );
          })}
        </div>
      )}
      {!view.expired && (
        <div className={"walerts-box" + (danger ? " danger" : "")}>
          <div className="walerts-title" title="Цасан шуурга = цас ≥ 1 см ба салхи ≥ 15 м/с. Албан ёсны мэдээг ЦУОШГ-аас тодруулна уу.">
            ⚠️ {cached ? "Хадгалсан таамгийн сэрэмжлүүлэг" : "Ирэх 16 хоногийн сэрэмжлүүлэг"}
          </div>
          {alerts.length === 0 ? (
            <div className="muted small">✅ Аюултай үзэгдэл (цасан шуурга, хүчтэй хүйтрэл, салхи) таамаглагдаагүй.</div>
          ) : (
            <ul className="walerts-list">
              {alerts.slice(0, 8).map((a, i) => (
                <li key={i} className={a.level === 2 ? "lvl2" : "lvl1"}>
                  <span className="wa-day">{a.day}</span>
                  <span>{a.ic} {a.t}</span>
                  {(a.far || cached) && <span className="wa-far">· таамаг өөрчлөгдөж болно</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
