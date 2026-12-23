"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import ModelEvaluation from "../components/ModelEvaluation";
import { CLASSES, NO_DATA, classInfo, distanceKm, fmtPeriod, normalizeSearch, regionShort, unitWord } from "../lib/format";
import SoumPanel from "../components/SoumPanel";
import FloatingChat from "../components/FloatingChat";
import SeasonBanner from "../components/SeasonBanner";
import HowTo from "../components/HowTo";
import NotificationDialog from "../components/NotificationDialog";
import InstallPrompt from "../components/InstallPrompt";
import useNetStatus from "../lib/useNetStatus";
import { listLocations, saveLocation, saveDrought, getDrought, deleteLocation, toDroughtRecord, recordToDetail, fmtShortMn } from "../lib/offlineDb";

const DroughtMap = dynamic(() => import("../components/DroughtMap"), {
  ssr: false,
  loading: () => <div className="map map-loading">Газрын зураг ачаалж байна…</div>,
});

const HOME_KEY = "polaris_home_v1";
const ROLE_KEY = "polaris_role_v1";

function parseDateParts(iso) {
  if (!iso) return { y: 0, m: 0, d: 0 };
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export default function Home() {
  const [activeTab, setActiveTab] = useState("map"); // map | overview | guide
  const [chatOpen, setChatOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const [periods, setPeriods] = useState([]);
  const [idx, setIdx] = useState(-1);
  const [view, setView] = useState("forecast");
  const [role, setRole] = useState("herder");
  const [mapResult, setMapResult] = useState(null);
  // "Миний нутаг" — хэрэглэгчийн хөтөч дээр хадгалагдана (бүртгэл шаардахгүй)
  const [home, setHome] = useState(null); // { soum_id, soum_name, aimag_name }
  const homeApplied = useRef(false);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedAimag, setSelectedAimag] = useState(null);
  const [detailResult, setDetailResult] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [radiusKm, setRadiusKm] = useState(200);
  const [error, setError] = useState(null);
  const online = useNetStatus();
  // Offline хадгалсан сумд (IndexedDB): { soum_id: location }
  const [savedMap, setSavedMap] = useState({});
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineMsg, setOfflineMsg] = useState(null);
  const [detailRetry, setDetailRetry] = useState(0);

  const [showAimagLabels, setShowAimagLabels] = useState(true);
  const [focusTarget, setFocusTarget] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const searchRef = useRef(null);
  const panelRef = useRef(null);
  const [panelVisible, setPanelVisible] = useState(true);

  // Утсан дээр самбар газрын зургийн доор байдаг — харагдахгүй үед "мэдээлэл харах" товч гаргана
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setPanelVisible(e.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [activeTab]);

  const period = periods[idx];
  const periodKey = period ? `${period.year}-${period.doy}` : null;
  const mapData = mapResult?.key === periodKey ? mapResult.rows : null;
  const detailKey = periodKey && selectedId ? `${periodKey}-${selectedId}` : null;
  const detail = detailResult?.key === detailKey ? detailResult.data : null;
  const recommendationsLoading = !!detail && detailResult.radiusKm !== radiusKm;

  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem(HOME_KEY) || "null");
      if (h?.soum_id) setHome(h);
      const r = localStorage.getItem(ROLE_KEY);
      if (r === "herder" || r === "farmer") setRole(r);
    } catch {}
  }, []);

  useEffect(() => {
    try { localStorage.setItem(ROLE_KEY, role); } catch {}
  }, [role]);

  function setHomeTo(soum) {
    const next = { soum_id: soum.soum_id, soum_name: soum.soum_name, aimag_name: soum.aimag_name };
    setHome(next);
    try { localStorage.setItem(HOME_KEY, JSON.stringify(next)); } catch {}
  }

  function reloadSaved() {
    return listLocations()
      .then((list) => setSavedMap(Object.fromEntries(list.map((l) => [l.soum_id, l]))))
      .catch(() => {});
  }
  useEffect(() => { reloadSaved(); }, []);
  useEffect(() => { setOfflineMsg(null); }, [selectedId]);

  /** Сонгосон сумын ХАМГИЙН СҮҮЛИЙН үеийн таамгийг (харж буй үеийнхийг биш) хадгална */
  async function saveOffline(soum) {
    const latest = periods[periods.length - 1];
    if (!latest) return;
    setOfflineBusy(true); setOfflineMsg(null);
    try {
      const d = await api.soum(soum.soum_id, latest.year, latest.doy, radiusKm);
      const rec = toDroughtRecord(d);
      await saveLocation({ soum_id: rec.soum_id, soum_name: rec.soum_name, aimag_name: rec.aimag_name, center_lat: rec.center_lat, center_lon: rec.center_lon });
      await saveDrought(rec);
      await reloadSaved();
      setOfflineMsg({ ok: true, text: `Хадгаллаа: ${latest.year} оны ${fmtShortMn(rec.date)}-ний ажиглалт, ${fmtShortMn(rec.target_date)}-ний таамаг, цаг агаар, зөвлөмж.` });
    } catch (e) {
      setOfflineMsg({ ok: false, text: e.offline ? "Хадгалахад интернэт шаардлагатай." : e.message });
    } finally {
      setOfflineBusy(false);
    }
  }

  async function deleteOffline(soum) {
    if (typeof window !== "undefined" && !window.confirm(`${soum.soum_name}-ийн offline хадгалсан мэдээллийг устгах уу?`)) return;
    setOfflineBusy(true);
    try {
      await deleteLocation(soum.soum_id);
      await reloadSaved();
      setOfflineMsg({ ok: true, text: "Offline мэдээлэл устгагдлаа." });
    } catch (e) {
      setOfflineMsg({ ok: false, text: e.message });
    } finally {
      setOfflineBusy(false);
    }
  }

  function toggleHome(soum) {
    const next = home?.soum_id === soum.soum_id ? null : { soum_id: soum.soum_id, soum_name: soum.soum_name, aimag_name: soum.aimag_name };
    setHome(next);
    try {
      if (next) localStorage.setItem(HOME_KEY, JSON.stringify(next));
      else localStorage.removeItem(HOME_KEY);
    } catch {}
  }

  useEffect(() => {
    api.periods()
      .then((p) => { setPeriods(p); setIdx(p.length - 1); })
      .catch((e) => setError("API-тай холбогдож чадсангүй: " + e.message));
  }, []);

  // Газрын зургийн өгөгдөл татах (хурдтай: debounce + AbortController + client cache)
  useEffect(() => {
    if (!period) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api.map(period.year, period.doy, ctrl.signal)
        .then((d) => { if (!ctrl.signal.aborted) setMapResult({ key: periodKey, rows: d.soums }); })
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        });
    }, 80);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [period]);

  // Сонгосон сумын дэлгэрэнгүй татах (debounce + AbortController + client cache)
  useEffect(() => {
    if (!detailKey) { setDetailResult(null); setDetailLoading(false); return; }
    const ctrl = new AbortController();
    setDetailLoading(true);
    const t = setTimeout(() => {
      api.soum(selectedId, period.year, period.doy, radiusKm, ctrl.signal)
        .then((data) => { if (!ctrl.signal.aborted) setDetailResult({ key: detailKey, radiusKm, data }); })
        .catch(async (e) => {
          if (e.name === "AbortError") return;
          if (e.offline) {
            // Интернэтгүй: хадгалсан мэдээлэл байвал түүнийг харуулна (хуучин таамаг гэдгийг самбар тэмдэглэнэ)
            const rec = await getDrought(selectedId).catch(() => null);
            if (ctrl.signal.aborted) return;
            if (rec) { setDetailResult({ key: detailKey, radiusKm, data: recordToDetail(rec) }); return; }
            setDetailResult(null);
            setError("Интернэт холболтгүй байна. Энэ сумын offline хадгалсан мэдээлэл алга.");
            return;
          }
          setDetailResult(null); setError(e.message);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setDetailLoading(false);
        });
    }, 100);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [period, selectedId, radiusKm, detailRetry]);

  // Интернэт эргэж холбогдоход хадгалсан (offline) мэдээллийг шинээр татна
  useEffect(() => {
    const retry = () => { if (detail?.offline) setDetailRetry((t) => t + 1); };
    if (online) retry();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [online, detail?.offline]);

  // Хайлтын dropdown гадна дарахад хаах
  useEffect(() => {
    function onDocClick(e) {
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // Он / Сар / Өдрийн шүүлтүүрийн жагсаалт
  const currentParts = useMemo(() => parseDateParts(period?.date), [period]);

  const availableYears = useMemo(
    () => [...new Set(periods.map((p) => p.year))].sort((a, b) => b - a),
    [periods]
  );

  const monthsForYear = useMemo(() => {
    if (!currentParts.y) return [];
    const ms = new Set();
    for (const p of periods) {
      if (p.year === currentParts.y) ms.add(parseDateParts(p.date).m);
    }
    return [...ms].sort((a, b) => a - b);
  }, [periods, currentParts.y]);

  const daysForMonth = useMemo(() => {
    if (!currentParts.y || !currentParts.m) return [];
    return periods
      .map((p, i) => ({ ...p, index: i, ...parseDateParts(p.date) }))
      .filter((p) => p.y === currentParts.y && p.m === currentParts.m)
      .sort((a, b) => a.d - b.d);
  }, [periods, currentParts.y, currentParts.m]);

  function handleYearChange(y) {
    const sameMonth = periods.findIndex((p) => p.year === y && parseDateParts(p.date).m === currentParts.m);
    if (sameMonth >= 0) { setIdx(sameMonth); return; }
    const lastOfYear = periods.map((p, i) => (p.year === y ? i : -1)).filter((i) => i >= 0).pop();
    if (lastOfYear !== undefined) setIdx(lastOfYear);
  }

  function handleMonthChange(m) {
    const i = periods.findIndex((p) => p.year === currentParts.y && parseDateParts(p.date).m === m);
    if (i >= 0) setIdx(i);
  }

  const counts = useMemo(() => {
    const c = { 0: 0, 1: 0, 2: 0 };
    (mapData || []).forEach((s) => {
      const k = view === "forecast" ? s.pred_class : s.class_now;
      if (k in c) c[k] += 1;
    });
    return c;
  }, [mapData, view]);

  // Аймгийн нэгдсэн тойм (цэсний "Аймгийн тойм" болон хайлтад ашиглана)
  const aimagStats = useMemo(() => {
    const groups = new Map();
    for (const s of mapData || []) {
      const name = s.aimag_name || "Бусад";
      let g = groups.get(name);
      if (!g) {
        g = { name, total: 0, severe: 0, moderate: 0, normal: 0, lats: [], lons: [] };
        groups.set(name, g);
      }
      g.total += 1;
      const cls = view === "forecast" ? s.pred_class : s.class_now;
      if (cls === 2) g.severe += 1;
      else if (cls === 1) g.moderate += 1;
      else if (cls === 0) g.normal += 1;
      if (s.center_lat != null && s.center_lon != null) {
        g.lats.push(s.center_lat);
        g.lons.push(s.center_lon);
      }
    }
    return [...groups.values()]
      .map((g) => ({
        ...g,
        bounds: g.lats.length
          ? [[Math.min(...g.lats) - 0.35, Math.min(...g.lons) - 0.45], [Math.max(...g.lats) + 0.35, Math.max(...g.lons) + 0.45]]
          : null,
        riskRatio: (2 * g.severe + g.moderate) / Math.max(g.total, 1),
      }))
      .sort((a, b) => b.riskRatio - a.riskRatio || b.severe - a.severe);
  }, [mapData, view]);

  // Хайлтын үр дүн (кирилл болон латин аль алинаар хайна)
  const searchResults = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    if (!q || !mapData) return { aimags: [], soums: [] };
    const matchedAimags = aimagStats.filter((a) => normalizeSearch(a.name).includes(q)).slice(0, 5);
    const matchedSoums = mapData
      .filter((s) => normalizeSearch(s.soum_name).includes(q) || normalizeSearch(`${s.aimag_name} ${s.soum_name}`).includes(q))
      .slice(0, 8);
    return { aimags: matchedAimags, soums: matchedSoums };
  }, [searchQuery, mapData, aimagStats]);

  function selectSoumAndFocus(soumId) {
    setSelectedId(soumId);
    setSelectedAimag(null);
    setActiveTab("map");
    setSearchOpen(false);
    const s = (mapData || []).find((x) => x.soum_id === soumId);
    if (s && s.center_lat != null) {
      setFocusTarget({ type: "soum", lat: s.center_lat, lon: s.center_lon, ts: Date.now() });
    }
  }

  // Нээх үед хадгалсан нутгийг автоматаар сонгоно (нэг удаа)
  useEffect(() => {
    if (homeApplied.current || !mapData) return;
    const link = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("soum") : null;
    if (link && mapData.some((x) => x.soum_id === link)) {
      homeApplied.current = true;
      selectSoumAndFocus(link);
      try { window.history.replaceState(null, "", window.location.pathname); } catch {}
      return;
    }
    if (!home || selectedId) return;
    if (mapData.some((x) => x.soum_id === home.soum_id)) {
      homeApplied.current = true;
      selectSoumAndFocus(home.soum_id);
    }
  }, [home, mapData]); // eslint-disable-line react-hooks/exhaustive-deps

  function selectAimagAndFocus(aimagObj) {
    setSelectedAimag(aimagObj.name);
    setSelectedId(null);
    setActiveTab("map");
    setSearchOpen(false);
    setSearchQuery(aimagObj.name);
    if (aimagObj.bounds) {
      setFocusTarget({ type: "aimag", bounds: aimagObj.bounds, ts: Date.now() });
    }
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setError("Таны хөтөч байршил тодорхойлохыг дэмжихгүй байна");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        let best = null;
        let bestD = Infinity;
        for (const s of mapData || []) {
          if (s.center_lat == null) continue;
          const d = distanceKm(latitude, longitude, s.center_lat, s.center_lon);
          if (d < bestD) { bestD = d; best = s; }
        }
        setLocating(false);
        if (best && bestD <= 300) {
          setSearchQuery("");
          selectSoumAndFocus(best.soum_id);
        } else {
          setError("Таны байршил Монгол орны хүрээнд олдсонгүй");
        }
      },
      () => {
        setLocating(false);
        setError("Байршил тодорхойлох зөвшөөрөл өгөөгүй байна");
      },
      { timeout: 8000 }
    );
  }

  function onSearchKeyDown(e) {
    if (e.key === "Escape") setSearchOpen(false);
    if (e.key === "Enter") {
      if (searchResults.soums[0]) selectSoumAndFocus(searchResults.soums[0].soum_id);
      else if (searchResults.aimags[0]) selectAimagAndFocus(searchResults.aimags[0]);
    }
  }

  function resetMapView() {
    setSelectedId(null);
    setSelectedAimag(null);
    setSearchOpen(false);
    setSearchQuery("");
    setFocusTarget({ type: "reset", ts: Date.now() });
  }

  const targetDate = mapData?.[0]?.target_date;
  const classified = counts[0] + counts[1] + counts[2];

  return (
    <main className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true">✦</span>
          <div>
            <h1>Polaris AI</h1>
            <p>Гангийн эрт сэрэмжлүүлэг</p>
          </div>
        </div>

        <nav className="nav-menu" aria-label="Үндсэн цэс">
          <button className={activeTab === "map" ? "on" : ""} aria-current={activeTab === "map" ? "page" : undefined} onClick={() => setActiveTab("map")}>
            Газрын зураг
          </button>
          <button className={activeTab === "overview" ? "on" : ""} aria-current={activeTab === "overview" ? "page" : undefined} onClick={() => setActiveTab("overview")}>
            Аймгийн тойм
          </button>
          <button className={activeTab === "guide" ? "on" : ""} aria-current={activeTab === "guide" ? "page" : undefined} onClick={() => setActiveTab("guide")}>
            Аргачлал
          </button>
          <button className={chatOpen ? "on" : ""} aria-expanded={chatOpen} onClick={() => setChatOpen((o) => !o)}>
            AI туслах
          </button>
        </nav>

        <button className="notify-trigger" type="button" onClick={() => setNotificationsOpen(true)} aria-haspopup="dialog">
          <span className="bell-icon" aria-hidden="true" /> Мэдэгдэл
        </button>
      </header>

      <section className="dashboard-heading">
        <div>
          <h2>{activeTab === "map" ? (role === "farmer" ? "Тариалангийн гангийн эрсдэл" : "Гангийн эрсдэлийн зураглал") : activeTab === "overview" ? "Аймгуудын эрсдэлийн тойм" : "Аргачлал"}</h2>
          {activeTab !== "guide" && <p>{role === "farmer" ? "Сумын ургамлын төлөв, хөрсний чийг, хур тунадас болон 1 сарын таамгийг харна." : "Сум, дүүргийн түвшинд ажиглалт болон 1 сарын таамгийг харна."}</p>}
        </div>
        <div className="role-control">
          <span>Хэрэглэгчийн горим</span>
          <div className="seg" role="group" aria-label="Хэрэглэгчийн горим">
            <button aria-pressed={role === "herder"} className={role === "herder" ? "on" : ""} onClick={() => setRole("herder")}>Малчин</button>
            <button aria-pressed={role === "farmer"} className={role === "farmer" ? "on" : ""} onClick={() => setRole("farmer")}>Тариаланч</button>
          </div>
        </div>
      </section>

      {activeTab === "map" && (
      <section className="searchbar">
      <div className="search-box" ref={searchRef}>
        <span className="search-ico" aria-hidden="true" />
        <input
          type="text"
          value={searchQuery}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={onSearchKeyDown}
          onChange={(e) => { setSearchQuery(e.target.value); setSearchOpen(true); }}
          placeholder="Аймаг, сумын нэрээр хайх…"
          aria-label="Аймаг, хот, сум, дүүрэг хайх"
        />
        {(searchQuery || selectedAimag) && (
          <button type="button" className="search-clear" onClick={resetMapView} aria-label="Хайлтыг цэвэрлэх" title="Цэвэрлэх">✕</button>
        )}
        {searchOpen && searchQuery.trim() && (
          <div className="search-drop">
            {searchResults.aimags.length === 0 && searchResults.soums.length === 0 ? (
              <div className="search-empty">Тохирох аймаг, хот, сум, дүүрэг олдсонгүй</div>
            ) : (
              <>
                {searchResults.aimags.length > 0 && (
                  <div className="search-group">
                    <div className="search-group-title">Аймаг, хот</div>
                    {searchResults.aimags.map((a) => (
                      <button key={a.name} type="button" className="search-item" onClick={() => selectAimagAndFocus(a)}>
                        <span><b>{regionShort(a.name)}</b>{a.name === "Улаанбаатар" ? "" : " аймаг"}</span>
                        <span className="muted small">
                          {a.severe > 0 ? `Хүнд ${a.severe}` : a.moderate > 0 ? `Дунд ${a.moderate}` : "Хэвийн"} · {a.total} {unitWord(a.name)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.soums.length > 0 && (
                  <div className="search-group">
                    <div className="search-group-title">Сум, дүүрэг</div>
                    {searchResults.soums.map((s) => {
                      const info = classInfo(view === "forecast" ? s.pred_class : s.class_now);
                      return (
                        <button key={s.soum_id} type="button" className="search-item" onClick={() => selectSoumAndFocus(s.soum_id)}>
                          <span><b>{s.soum_name}</b> <span className="muted">· {regionShort(s.aimag_name)}</span></span>
                          <span className="dot-badge" style={{ color: info.color }}>
                            <i style={{ background: info.color }} />{info.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
        <button type="button" className="locate-btn" onClick={locateMe} disabled={locating || !mapData} aria-label="Миний байршил" title="Миний байршилд хамгийн ойр сумыг олох">
          {locating ? "…" : <>📍<span className="lbl-long"> Миний байршил</span></>}
        </button>
      </section>
      )}

      {!online && (
        <div className="net-banner" role="status">
          <b>📴 Интернэт холболтгүй байна. Өмнө хадгалсан мэдээллийг харуулж байна.</b>
          <span>Шинэ таамаглал авахад интернэт шаардлагатай.</span>
          <a href="/offline.html">Хадгалсан бүх сумаа харах →</a>
        </div>
      )}

      <InstallPrompt />

      {error && (
        <div className="error" role="alert">
          {error} <button type="button" onClick={() => setError(null)} aria-label="Алдааг хаах">Хаах</button>
        </div>
      )}

      {activeTab !== "guide" && (
        <section className="timeline">
          <div className="timeline-head">
            <div className="seg view-toggle" role="group" aria-label="Харагдац">
              <button aria-pressed={view === "now"} className={view === "now" ? "on" : ""} onClick={() => setView("now")}>Ажиглалт</button>
              <button aria-pressed={view === "forecast"} className={view === "forecast" ? "on" : ""} onClick={() => setView("forecast")}>1 сарын таамаг</button>
            </div>
            <div className="timeline-dates">
              <span>Ажиглалт <b>{period?.date || "—"}</b></span>
              {view === "forecast" && <span> → Таамаг <b>{targetDate || "—"}</b></span>}
            </div>
          </div>
          <div className="date-filters" aria-label="Он сар өдрийн шүүлтүүр">
            <select
              aria-label="Он сонгох"
              value={currentParts.y || ""}
              onChange={(e) => handleYearChange(Number(e.target.value))}
              disabled={!availableYears.length}
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y} он</option>
              ))}
            </select>
            <select
              aria-label="Сар сонгох"
              value={currentParts.m || ""}
              onChange={(e) => handleMonthChange(Number(e.target.value))}
              disabled={!monthsForYear.length}
            >
              {monthsForYear.map((m) => (
                <option key={m} value={m}>{m}-р сар</option>
              ))}
            </select>
            <select
              aria-label="Өдөр сонгох"
              value={idx >= 0 ? idx : ""}
              onChange={(e) => setIdx(Number(e.target.value))}
              disabled={!daysForMonth.length}
            >
              {daysForMonth.map((d) => (
                <option key={d.index} value={d.index}>{d.d}-ний өдөр</option>
              ))}
            </select>
            <div className="step-btns">
              <button
                type="button"
                aria-label="Өмнөх үе" title="Өмнөх үе"
                disabled={idx <= 0}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
              >
                ◀
              </button>
              <button
                type="button"
                aria-label="Дараах үе" title="Дараах үе"
                disabled={idx < 0 || idx >= periods.length - 1}
                onClick={() => setIdx((i) => Math.min(periods.length - 1, i + 1))}
              >
                ▶
              </button>
            </div>
          </div>

          <div className="timeline-slider-wrap">
            <input
              type="range"
              min="0"
              max={Math.max(periods.length - 1, 0)}
              value={Math.max(idx, 0)}
              onChange={(e) => setIdx(Number(e.target.value))}
              disabled={!periods.length}
              aria-label="Он, үе сонгох"
            />
          </div>

          <div className="timeline-meta" role="status">
            {mapData ? `${mapData.length} сум, дүүрэг` : error ? "Мэдээлэл авах боломжгүй" : "Мэдээлэл ачаалж байна…"}
          </div>
        </section>
      )}

      {activeTab !== "guide" && <SeasonBanner role={role} period={period} />}
      {activeTab !== "guide" && (
        <section className="risk-grid" aria-label="Сум, дүүргийн эрсдэлийн ангилал">
          {[0, 1, 2].map((k) => (
            <div key={k} className="risk-card" data-risk={k}>
              <span className="risk-mark" style={{ background: CLASSES[k].color }} />
              <div><div className="risk-label">{CLASSES[k].name}</div><strong>{mapData ? counts[k] : "—"}</strong><span className="risk-unit"> сум, дүүрэг</span></div>
            </div>
          ))}
          <div className="risk-card" data-risk="unknown">
            <span className="risk-mark" style={{ background: NO_DATA.color }} />
            <div><div className="risk-label">Мэдээлэл хангалтгүй</div><strong>{mapData ? mapData.length - classified : "—"}</strong><span className="risk-unit"> сум, дүүрэг</span></div>
          </div>
        </section>
      )}

      {activeTab === "map" && (
        <section className="content">
          <div className="map-wrap">
            <div className="map-topline">
            <div className="map-heading">
              <div><h3>Монгол орны газрын зураг</h3><span className="muted small">{view === "forecast" ? "Таамагласан эрсдэл" : "Ажигласан эрсдэл"}</span></div>
            </div>
            <div className="map-toolbar">
              <div className="map-actions">
                {home && selectedId !== home.soum_id && (
                  <button type="button" className="map-chip home" onClick={() => selectSoumAndFocus(home.soum_id)} title="Хадгалсан нутаг руугаа буцах">
                    ⭐ {home.soum_name}
                  </button>
                )}
                <button
                  type="button"
                  className={"map-chip" + (showAimagLabels ? " on" : "")}
                  aria-pressed={showAimagLabels} onClick={() => setShowAimagLabels((v) => !v)}
                  title="Аймгийн нэрийг газрын зураг дээр харуулах/нуух"
                >
                  Аймгийн нэр
                </button>
                {(selectedAimag || selectedId) && (
                  <button type="button" className="map-chip" onClick={resetMapView} title="Бүх Монголыг харах">
                    ↺ Бүх Монгол
                  </button>
                )}
              </div>
            </div>

            </div>
            <div className="map-stage" aria-busy={!mapData}>
            <DroughtMap
              soums={mapData}
              view={view}
              selectedId={selectedId}
              selectedAimag={selectedAimag}
              onSelect={(id) => { setSelectedId(id); setSelectedAimag(null); }}
              recommendations={role === "herder" && !recommendationsLoading ? detail?.recommendations : null}
              showAimagLabels={showAimagLabels}
              focusTarget={focusTarget}
            />
            {!mapData && <div className="map-status" role="status">{error ? "Мэдээлэл ачаалж чадсангүй" : "Сонгосон үеийн мэдээлэл ачаалж байна…"}</div>}
            </div>
            <div className="legend" aria-label="Газрын зургийн өнгөний тайлбар">
              {Object.entries(CLASSES).map(([k, c]) => (
                <div key={k}><i style={{ background: c.color }} />{c.name}</div>
              ))}
              <div><i style={{ background: NO_DATA.color }} />{NO_DATA.name}</div>
            </div>
          </div>
          <aside className="panel" ref={panelRef}>
            <SoumPanel
              detail={detail}
              homeId={home?.soum_id}
              onToggleHome={toggleHome}
              onOpenNotifications={() => setNotificationsOpen(true)}
              savedOffline={detail ? savedMap[detail.soum.soum_id] : null}
              offlineBusy={offlineBusy}
              offlineMsg={offlineMsg}
              onSaveOffline={saveOffline}
              onDeleteOffline={deleteOffline}
              loading={!!selectedId && (!detail && (detailLoading || !error))}
              role={role}
              radiusKm={radiusKm}
              recommendationsLoading={recommendationsLoading}
              setRadiusKm={setRadiusKm}
              onSelect={selectSoumAndFocus}
            />
          </aside>
        </section>
      )}

      {activeTab === "overview" && (
        <section className="page-card">
          <div className="row-between" style={{ marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
            <div>
              <h2>Аймаг, хотын ган гачгийн тойм</h2>
              <p className="muted small" style={{ margin: "4px 0 0" }}>
                {fmtPeriod(period)} · {view === "forecast" ? "1 сарын дараах таамаг" : "Одоогийн байдал"} · Аймаг дээр дарж газрын зураг руу очно
              </p>
            </div>
            <div className="overview-pills">
              <span className="pill severe">Хүнд ган: <b>{mapData ? counts[2] : "—"}</b></span>
              <span className="pill moderate">Дунд ган: <b>{mapData ? counts[1] : "—"}</b></span>
              <span className="pill normal">Хэвийн: <b>{mapData ? counts[0] : "—"}</b></span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="overview-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Аймаг / хот</th>
                  <th>Нийт сум, дүүрэг</th>
                  <th>Хүнд ган</th>
                  <th>Дунд ган</th>
                  <th>Хэвийн</th>
                  <th>Тархалт</th>
                </tr>
              </thead>
              <tbody>
                {aimagStats.map((a, i) => (
                  <tr key={a.name} onClick={() => selectAimagAndFocus(a)}>
                    <td className="muted">{i + 1}</td>
                    <td><button type="button" className="region-link" onClick={(e) => { e.stopPropagation(); selectAimagAndFocus(a); }}>{regionShort(a.name)}</button>{a.name === "Улаанбаатар" ? <span className="muted small"> · дүүргүүд</span> : null}</td>
                    <td>{a.total}</td>
                    <td style={{ color: CLASSES[2].color, fontWeight: a.severe ? 700 : 400 }}>{a.severe}</td>
                    <td style={{ color: CLASSES[1].color, fontWeight: a.moderate ? 700 : 400 }}>{a.moderate}</td>
                    <td style={{ color: CLASSES[0].color }}>{a.normal}</td>
                    <td>
                      <div className="bar">
                        <span style={{ width: `${(a.severe / Math.max(a.total, 1)) * 100}%`, background: CLASSES[2].color }} />
                        <span style={{ width: `${(a.moderate / Math.max(a.total, 1)) * 100}%`, background: CLASSES[1].color }} />
                        <span style={{ width: `${(a.normal / Math.max(a.total, 1)) * 100}%`, background: CLASSES[0].color }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === "guide" && (
        <section className="page-card guide">
          <h2>Polaris AI — Аргачлал ба гарын авлага</h2>
          <p className="muted">
            Монгол Улсын 339 сум, дүүргийн (Улаанбаатар хотын 9 дүүрэг орно) ургалтын улирлын (5–9-р сар) ган гачгийн эрсдэлийг хиймэл дагуулын ажиглалт болон машин сургалтаар 1 сарын өмнө урьдчилан таамаглах систем.
          </p>
          <div className="guide-grid">
            <div className="guide-box">
              <h3>1. VCI ангилал (Kogan / UN-SPIDER)</h3>
              <p>Ургамлын төлөвийн индекс (VCI, 0–100) нь тухайн сумын одоогийн ургамлын бүрхэвчийг 2001–2019 оны олон жилийн хамгийн муу болон хамгийн сайн үетэй харьцуулсан утга юм.</p>
              <ul>
                <li><b style={{ color: CLASSES[0].color }}>Хэвийн (&gt; 40):</b> Бэлчээр, ургамлын өсөлт хэвийн.</li>
                <li><b style={{ color: CLASSES[1].color }}>Дунд ган (20–40):</b> Гангийн шинж тэмдэг илэрч эхэлсэн.</li>
                <li><b style={{ color: CLASSES[2].color }}>Хүнд ган (&lt; 20):</b> Бэлчээр, ургацад ноцтой эрсдэлтэй.</li>
              </ul>
            </div>
            {role === "farmer" ? <div className="guide-box">
              <h3>2. Тариалангийн үзүүлэлтүүд</h3>
              <ul>
                <li><b>Хур тунадас (30, 90 хоног):</b> 100% нь олон жилийн дундаж хэмжээ.</li>
                <li><b>Хөрсний чийг, температур:</b> σ нь дунджаас зөрсөн стандарт хазайлт. Сөрөг нь дунджаас бага, эерэг нь их гэсэн утгатай.</li>
                <li><b>Усалгааны тооцоо:</b> Талбай (га) × төлөвлөсөн усалгааны гүн (мм) × 10 = усны онолын эзлэхүүн (м³).</li>
              </ul>
              <p className="muted small">Эдгээр нь сумын түвшний өгөгдөл; тариалангийн талбай тус бүрийн хэмжилт биш.</p>
            </div> : <div className="guide-box">
              <h3>2. Ойролцоох сум санал болгох оноо</h3>
              <p>Малчин горимд сонгосон сумаас заасан радиус (50–400 км) доторх эрсдэл багатай сумдыг дараах жингээр эрэмбэлнэ:</p>
              <ul>
                <li><b>40% — Таамагласан аюулгүй байдал:</b> Ирэх сарын хүнд/дунд гангийн эрсдэл бага байх.</li>
                <li><b>25% — Хур тунадас:</b> Сүүлийн 30 хоногийн хур тунадас олон жилийн дундажтай харьцуулахад их байх.</li>
                <li><b>20% — Бэлчээрийн ачаалал:</b> Малын тоо (хонин толгойгоор) сумын талбайд харьцуулахад бага байх. Эх сурвалж: ҮСХ-ны жил бүрийн мал тооллого.</li>
                <li><b>15% — Ойрын байдал:</b> Нүүдлийн зай ойр байх.</li>
              </ul>
              <p className="muted small">Хонин толгойд шилжүүлэх бод: адуу 7, үхэр 6, тэмээ 5, хонь 1, ямаа 0.9.</p>
            </div>}
            <div className="guide-box">
              <h3>3. Өгөгдлийн эх сурвалж ба загвар</h3>
              <ul>
                <li><b>Ургамлын индекс:</b> MODIS NDVI (MOD13Q1, 16 хоногийн үе)</li>
                <li><b>Цаг уур, хөрсний чийг:</b> ERA5-Land (хур тунадас, температур, хөрсний чийг)</li>
                <li><b>Таамаглалын загвар:</b> Random Forest / XGBoost (t+2 үе буюу ~32 хоногийн дараах VCI ангилал)</li>
                <li><b>AI Зөвлөх:</b> Gemini API (зөвхөн загварын тоон өгөгдөлд суурилсан, тоон шалгалттай)</li>
              </ul>
            </div>
            <div className="guide-box warn">
              <h3>4. Анхааруулга</h3>
              <p>
                {role === "farmer" ? "Энэ систем нь сумын түвшний гангийн таамаг гаргадаг. Тухайн талбайн ургац, усалгааны хэрэгцээг шууд таамаглахгүй. Талбайн хэмжилт, шинэ цаг агаарын мэдээг ашиглан шийдвэр гаргана уу." : "Энэ систем нь шийдвэр гаргахад туслах мэдээллийн хэрэгсэл бөгөөд албан ёсны цаг уурын мэдээ, отор нүүдлийн зөвшөөрөл биш. Отор нүүдэл хийхээс өмнө орон нутгийн засаг захиргаа, бэлчээрийн даацыг заавал тодруулна уу."}
              </p>
            </div>
          </div>
          <ModelEvaluation />
        </section>
      )}

      {activeTab === "map" && selectedId && detail?.soum && !panelVisible && (
        <button type="button" className="jump-panel" onClick={() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          📋 {detail.soum.soum_name} · мэдээлэл ↓
        </button>
      )}

      {activeTab === "map" && <HowTo role={role} />}
      <NotificationDialog open={notificationsOpen} onClose={() => setNotificationsOpen(false)}
        soums={mapData} defaultSoumId={home?.soum_id || selectedId} role={role} onPickHome={setHomeTo} />
      <FloatingChat period={period} role={role} radiusKm={radiusKm} open={chatOpen} setOpen={setChatOpen} />

      <footer className="foot">
        Өгөгдөл: MODIS NDVI (MOD13Q1), ERA5-Land · Загвар: Random Forest/XGBoost, VCI (Kogan) ангилал ·
        Зөвлөгөө: Gemini · Энэ нь шийдвэр гаргахад туслах хэрэгсэл бөгөөд албан ёсны мэдээ биш.
      </footer>
    </main>
  );
}
