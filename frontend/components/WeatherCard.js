"use client";
import { useEffect, useState } from "react";

const CACHE = new Map();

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

function windText(ms) {
  if (ms == null) return "—";
  const label = ms < 4 ? "сул" : ms < 9 ? "дунд" : ms < 14 ? "хүчтэй" : "маш хүчтэй";
  return `${Math.round(ms)} м/с · ${label}`;
}

/** Сонгосон сумын бодит цаг агаар (Open-Meteo, түлхүүр шаардлагагүй). */
export default function WeatherCard({ lat, lon, name }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState("loading"); // loading | ok | error

  useEffect(() => {
    if (lat == null || lon == null) return;
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (CACHE.has(key)) {
      setData(CACHE.get(key));
      setState("ok");
      return;
    }
    const ctrl = new AbortController();
    setState("loading");
    const url =
      "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${lat}&longitude=${lon}` +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,snowfall,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max" +
      "&wind_speed_unit=ms&timezone=Asia%2FUlaanbaatar&forecast_days=5";
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("weather " + r.status))))
      .then((j) => {
        CACHE.set(key, j);
        setData(j);
        setState("ok");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setState("error");
      });
    return () => ctrl.abort();
  }, [lat, lon]);

  if (state === "loading" && !data) return <div className="weather skeleton">Цаг агаар ачаалж байна…</div>;
  if (state === "error" || !data?.current)
    return <div className="weather weather-err">Цаг агаарын мэдээлэл авах боломжгүй байна (интернэт холболтоо шалгана уу).</div>;

  const c = data.current;
  const [icon, text] = describe(c.weather_code);
  const d = data.daily;

  return (
    <div className="weather">
      <div className="weather-head">
        <div>
          <div className="weather-title">🌤 Цаг агаар · {name}</div>
          <div className="muted small">Одоогийн бодит ажиглалт, 5 хоногийн таамаг · {data.current.temperature_2m <= 0 ? "❄️ Өвлийн нөхцөл — хур тунадас цас хэлбэртэй" : "бороо / цас"}</div>
        </div>
      </div>

      <div className="weather-now">
        <div className="weather-icon" aria-hidden="true">{icon}</div>
        <div>
          <div className="weather-temp">{Math.round(c.temperature_2m)}°C</div>
          <div className="weather-desc">{text}</div>
        </div>
        <ul className="weather-facts">
          <li><span>Мэдрэгдэх</span><b>{Math.round(c.apparent_temperature)}°C</b></li>
          <li><span>Чийгшил</span><b>{Math.round(c.relative_humidity_2m)}%</b></li>
          <li><span>Салхи</span><b>{windText(c.wind_speed_10m)}</b></li>
          <li>
            <span>{c.snowfall > 0 ? "Цас" : c.temperature_2m <= 0 ? "Цас" : "Бороо"}</span>
            <b>{c.snowfall > 0 ? `${c.snowfall} см` : `${c.precipitation} мм`}</b>
          </li>
        </ul>
      </div>

      <div className="weather-days">
        {d.time.map((t, i) => {
          const dt = new Date(t + "T00:00:00");
          const [ic] = describe(d.weather_code[i]);
          return (
            <div key={t} className="wday">
              <div className="wday-name">{i === 0 ? "Өнөөдөр" : DAYS[dt.getDay()]}</div>
              <div className="wday-ico" aria-hidden="true">{ic}</div>
              <div className="wday-t">
                <b>{Math.round(d.temperature_2m_max[i])}°</b>
                <span>{Math.round(d.temperature_2m_min[i])}°</span>
              </div>
              {(() => {
                const k = precipKind(d.precipitation_sum[i], d.snowfall_sum[i], d.temperature_2m_max[i]);
                if (!k) return <div className="wday-r none" title="Хур тунадасгүй">—</div>;
                if (k === "snow") return <div className="wday-r snow" title="Цас">❄️{d.snowfall_sum[i] || d.precipitation_sum[i]}{d.snowfall_sum[i] ? "см" : "мм"}</div>;
                if (k === "mixed") return <div className="wday-r snow" title="Бороо, цас">🌨{d.precipitation_sum[i]}мм</div>;
                return <div className="wday-r" title="Бороо">💧{d.precipitation_sum[i]}мм</div>;
              })()}
            </div>
          );
        })}
      </div>
      <div className="weather-src muted small">Эх сурвалж: Open-Meteo · Энэ нь ган гачгийн таамгаас тусдаа, өнөөдрийн цаг агаар.</div>
    </div>
  );
}
