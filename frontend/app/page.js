"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { CLASSES, NO_DATA, fmtDate, fmtPeriod } from "../lib/format";
import SoumPanel from "../components/SoumPanel";

const DroughtMap = dynamic(() => import("../components/DroughtMap"), {
  ssr: false,
  loading: () => <div className="map map-loading">Газрын зураг ачаалж байна…</div>,
});

export default function Home() {
  const [periods, setPeriods] = useState([]);
  const [idx, setIdx] = useState(-1);
  const [view, setView] = useState("forecast");
  const [role, setRole] = useState("herder");
  const [mapData, setMapData] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [radiusKm, setRadiusKm] = useState(200);
  const [advice, setAdvice] = useState(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const [error, setError] = useState(null);

  const period = periods[idx];

  useEffect(() => {
    api.periods()
      .then((p) => { setPeriods(p); setIdx(p.length - 1); })
      .catch((e) => setError("API-тай холбогдож чадсангүй: " + e.message));
  }, []);

  useEffect(() => {
    if (!period) return;
    api.map(period.year, period.doy).then((d) => setMapData(d.soums)).catch((e) => setError(e.message));
  }, [period]);

  useEffect(() => {
    setAdvice(null);
    if (!period || !selectedId) { setDetail(null); return; }
    setDetailLoading(true);
    api.soum(selectedId, period.year, period.doy, radiusKm)
      .then(setDetail)
      .catch((e) => { setDetail(null); setError(e.message); })
      .finally(() => setDetailLoading(false));
  }, [period, selectedId, radiusKm]);

  const getAdvice = useCallback(() => {
    if (!period || !selectedId) return;
    setAdviceLoading(true);
    api.advice({ soum_id: selectedId, year: period.year, doy: period.doy, role, radius_km: radiusKm })
      .then(setAdvice)
      .catch((e) => setError(e.message))
      .finally(() => setAdviceLoading(false));
  }, [period, selectedId, role, radiusKm]);

  useEffect(() => setAdvice(null), [role]);

  const counts = useMemo(() => {
    const c = { 0: 0, 1: 0, 2: 0 };
    (mapData || []).forEach((s) => {
      const k = view === "forecast" ? s.pred_class : s.class_now;
      if (k in c) c[k] += 1;
    });
    return c;
  }, [mapData, view]);

  const targetDate = mapData?.[0]?.target_date;

  return (
    <main className="app">
      <header className="top">
        <div className="brand">
          <span className="logo">✦</span>
          <div>
            <h1>Polaris AI</h1>
            <p>Ургалтын улирлын ган гачгийн эрт сэрэмжлүүлэг · 339 сум</p>
          </div>
        </div>
        <div className="toggles">
          <div className="seg" role="tablist" aria-label="Хэрэглэгч">
            <button className={role === "herder" ? "on" : ""} onClick={() => setRole("herder")}>🐑 Малчин</button>
            <button className={role === "farmer" ? "on" : ""} onClick={() => setRole("farmer")}>🌾 Тариаланч</button>
          </div>
          <div className="seg" role="tablist" aria-label="Харагдац">
            <button className={view === "now" ? "on" : ""} onClick={() => setView("now")}>Одоогийн байдал</button>
            <button className={view === "forecast" ? "on" : ""} onClick={() => setView("forecast")}>1 сарын дараах таамаг</button>
          </div>
        </div>
      </header>

      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="muted">(хаах)</span>
        </div>
      )}

      <section className="timeline">
        <div className="timeline-label">
          <b>{fmtPeriod(period)}</b>
          {view === "forecast" && targetDate && <span className="muted"> → таамаг: {fmtDate(targetDate)}</span>}
        </div>
        <input
          type="range"
          min="0"
          max={Math.max(periods.length - 1, 0)}
          value={Math.max(idx, 0)}
          onChange={(e) => setIdx(Number(e.target.value))}
          disabled={!periods.length}
          aria-label="Он, үе сонгох"
        />
        <div className="years">
          {[...new Set(periods.map((p) => p.year))].filter((y) => y % 5 === 1 || y === 2026).map((y) => (
            <button key={y} onClick={() => setIdx(periods.findIndex((p) => p.year === y))}>{y}</button>
          ))}
        </div>
      </section>

      <section className="content">
        <div className="map-wrap">
          <DroughtMap
            soums={mapData}
            view={view}
            selectedId={selectedId}
            onSelect={setSelectedId}
            recommendations={role === "herder" ? detail?.recommendations : null}
          />
          <div className="legend">
            {Object.entries(CLASSES).map(([k, c]) => (
              <div key={k}><i style={{ background: c.color }} />{c.name} <b>{counts[k]}</b></div>
            ))}
            <div><i style={{ background: NO_DATA.color }} />{NO_DATA.name}</div>
          </div>
        </div>
        <aside className="panel">
          <SoumPanel
            detail={detail}
            loading={detailLoading}
            role={role}
            radiusKm={radiusKm}
            setRadiusKm={setRadiusKm}
            advice={advice}
            adviceLoading={adviceLoading}
            onAdvice={getAdvice}
            onSelect={setSelectedId}
          />
        </aside>
      </section>

      <footer className="foot">
        Өгөгдөл: MODIS NDVI (MOD13Q1), ERA5-Land · Загвар: Random Forest/XGBoost, VCI (Kogan) ангилал ·
        Зөвлөгөө: Gemini · Энэ нь шийдвэр гаргахад туслах хэрэгсэл бөгөөд албан ёсны мэдээ биш.
      </footer>
    </main>
  );
}
