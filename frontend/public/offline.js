/* Polaris AI — интернэтгүй үеийн самбар. Next.js сервер шаардахгүй, зөвхөн IndexedDB-ийн хадгалсан өгөгдөл.
 * Аюулгүй байдал: бүх өгөгдлийг textContent / createElement-ээр харуулна (innerHTML ашиглахгүй). */
import { listLocations, getDrought, getWeather, deleteLocation, isSupported } from "./offline-db.js";
import {
  classOf, todayUB, addDays, fmtDateMn, fmtShortMn, fmtDateTimeMn, pctText, numText,
  weatherView, droughtTiming, describeWeather, RELIABLE_DAYS, riskObservationRows, RISK_EXPLANATION_NOTE, farmerMetrics, FARM_PLAN_KEY, parseFarmPlan, irrigationVolume, formatVolume,
} from "./offline-core.js";

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";

/** el("div", {class:"x"}, "текст", child...) — текст нь үргэлж textContent */
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "style") n.setAttribute("style", v);
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

const state = { locs: [], drought: {}, selected: null, geo: null };

// ---------------- Онлайн эсэх (бодит хүсэлтээр) ----------------
async function checkOnline() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch("/?ping=" + Date.now(), { method: "HEAD", cache: "no-store", signal: ctrl.signal });
    clearTimeout(t);
    return r.ok || r.status < 500;
  } catch {
    return false;
  }
}

function setStatus(online) {
  const s = $("status");
  s.textContent = online ? "Онлайн" : "Интернэтгүй";
  s.className = "status " + (online ? "on" : "off");
  const b = $("banner");
  b.replaceChildren(
    online
      ? el("b", {}, "✅ Интернэт холбогдсон байна. «Онлайн горимд буцах» дарж шинэ мэдээлэл аваарай.")
      : el("b", {}, "📴 Интернэт холболтгүй байна. Өмнө хадгалсан мэдээллийг харуулж байна."),
    el("span", {}, online ? "Энд харагдаж буй нь хадгалсан (хуучин) мэдээлэл." : "Шинэ таамаглал авахад интернэт шаардлагатай.")
  );
  b.className = "banner" + (online ? " online" : "");
}

// ---------------- Жагсаалт ----------------
function renderList() {
  const list = $("list");
  list.replaceChildren();
  $("count").textContent = state.locs.length ? `${state.locs.length} / 10` : "";
  $("empty").hidden = state.locs.length > 0;
  for (const loc of state.locs) {
    const d = state.drought[loc.soum_id];
    const ci = classOf(d?.pred_class);
    const btn = el("button", { type: "button", class: "loc" + (state.selected === loc.soum_id ? " active" : ""), onclick: () => select(loc.soum_id) },
      el("span", { class: "dot", style: `background:${ci.color}` }),
      el("span", { class: "txt" },
        el("b", {}, loc.soum_name || loc.soum_id),
        el("span", {}, `${loc.aimag_name || ""} · хадгалсан ${fmtDateTimeMn(loc.updated_at)}`)),
      el("span", { class: "cls", style: `color:${ci.color}` }, d ? ci.name : "мэдээлэлгүй"));
    list.append(btn);
  }
}

// ---------------- Газрын зураг (локал GeoJSON, tile татахгүй) ----------------
const LON0 = 87.5, LON1 = 120.2, LAT0 = 41.4, LAT1 = 52.3, KX = Math.cos((47 * Math.PI) / 180);
const MW = 1000, MH = Math.round((MW * (LAT1 - LAT0)) / ((LON1 - LON0) * KX));
const px = (lon) => (((lon - LON0) * KX) / ((LON1 - LON0) * KX)) * MW;
const py = (lat) => ((LAT1 - lat) / (LAT1 - LAT0)) * MH;

function ringsOf(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return geom.coordinates;
  if (geom.type === "MultiPolygon") return geom.coordinates.flat();
  if (geom.type === "GeometryCollection") return geom.geometries.flatMap(ringsOf);
  return [];
}

async function loadGeo() {
  try {
    const r = await fetch("/soums.geojson");
    if (!r.ok) return null;
    const g = await r.json();
    return Array.isArray(g.features) ? g : null;
  } catch {
    return null;
  }
}

function renderMap() {
  if (!state.geo || !state.locs.length) { $("mapCard").hidden = true; return; }
  const saved = new Set(state.locs.map((l) => l.soum_id));
  const svg = svgEl("svg", { viewBox: `0 0 ${MW} ${MH}`, role: "img" });
  for (const f of state.geo.features) {
    const id = f.properties?.soum_id;
    const d = ringsOf(f.geometry)
      .map((ring) => ring.map(([x, y], i) => `${i ? "L" : "M"}${px(x).toFixed(1)},${py(y).toFixed(1)}`).join("") + "Z")
      .join("");
    if (!d) continue;
    const isSaved = saved.has(id);
    const fill = isSaved ? classOf(state.drought[id]?.pred_class).color : "#d9dedb";
    const p = svgEl("path", { d, fill, class: isSaved ? "saved" : "" });
    const title = svgEl("title");
    title.textContent = `${f.properties?.soum_name || ""} (${f.properties?.aimag_name || ""})`;
    p.append(title);
    if (isSaved) p.addEventListener("click", () => select(id));
    svg.append(p);
  }
  $("map").replaceChildren(svg);
  $("mapCard").hidden = false;
}

// ---------------- Дэлгэрэнгүй ----------------
function badge(cls) {
  const ci = classOf(cls);
  return el("div", {},
    el("span", { class: "badge", style: `color:${ci.color};background:${ci.soft};border-color:${ci.color}` }, ci.name),
    ci.desc ? el("div", { class: "badge-desc" }, ci.desc) : null);
}
const kv = (k, v) => el("div", { class: "kv" }, el("span", {}, k), el("b", {}, v));

function vciChart(history) {
  const pts = (history || []).filter((h) => h.vci !== null && h.vci !== undefined);
  if (pts.length < 2) return el("p", { class: "muted small" }, "VCI-ийн түүх хангалтгүй.");
  const W = 320, H = 130, L = 26, R = 6, T = 8, B = 20;
  const x0 = Math.min(...pts.map((p) => p.doy)), x1 = Math.max(...pts.map((p) => p.doy));
  const x = (d) => L + ((d - x0) / Math.max(x1 - x0, 1)) * (W - L - R);
  const y = (v) => T + (1 - v / 100) * (H - T - B);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "VCI-ийн явц" });
  svg.append(svgEl("rect", { x: L, y: y(20), width: W - L - R, height: y(0) - y(20), fill: classOf(2).soft }));
  svg.append(svgEl("rect", { x: L, y: y(40), width: W - L - R, height: y(20) - y(40), fill: classOf(1).soft }));
  for (const v of [0, 20, 40, 100]) {
    svg.append(svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "#d7dbe0", "stroke-width": 0.8 }));
    const t = svgEl("text", { x: L - 4, y: y(v) + 3, "text-anchor": "end" }); t.textContent = v; svg.append(t);
  }
  svg.append(svgEl("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${x(p.doy).toFixed(1)},${y(p.vci).toFixed(1)}`).join(" "), fill: "none", stroke: "#1f2937", "stroke-width": 2 }));
  for (const p of pts) svg.append(svgEl("circle", { cx: x(p.doy), cy: y(p.vci), r: 3, fill: classOf(p.class_now).color, stroke: "#fff", "stroke-width": 1 }));
  const a = svgEl("text", { x: L, y: H - 5 }); a.textContent = fmtShortMn(pts[0].date);
  const b = svgEl("text", { x: W - R, y: H - 5, "text-anchor": "end" }); b.textContent = fmtShortMn(pts[pts.length - 1].date);
  svg.append(a, b);
  return svg;
}

function weatherSection(w, today) {
  const box = el("section", { class: "card" }, el("h2", {}, "🌤 Хадгалсан цаг агаар"));
  if (!w) {
    box.append(el("p", { class: "empty" }, "Энэ сумын цаг агаарын хадгалсан мэдээлэл алга. Интернэттэй үед сумаа нээвэл автоматаар хадгалагдана."));
    return box;
  }
  const v = weatherView(w, today);
  box.append(el("p", { class: "muted small" }, `Хамгийн сүүлд шинэчилсэн: ${fmtDateTimeMn(w.fetched_at)} · ${w.source || "Open-Meteo"}`));
  if (v.expired) {
    box.append(el("p", { class: "note warn" }, "⌛ Хадгалсан цаг агаарын таамгийн хугацаа дууссан. Шинэ таамаглал авахад интернэт шаардлагатай."));
    return box;
  }
  if (v.fetchedToday && w.current) {
    const c = w.current;
    const [ic, txt] = describeWeather(c.weather_code);
    const time = fmtDateTimeMn(w.fetched_at).split(", ")[1];
    box.append(el("div", { class: "note" },
      el("b", {}, `${ic} ${numText(c.temperature_c, "°C")} · ${txt} (${time}-ийн байдал)`),
      el("div", { class: "small" }, `Мэдрэгдэх ${numText(c.feels_like_c, "°C")} · чийгшил ${numText(c.humidity_pct, "%")} · салхи ${numText(c.wind_ms, " м/с")}`)));
  } else {
    box.append(el("p", { class: "muted small" }, "Одоогийн цаг агаар (өнөөдрийн бодит байдал) хадгалсан мэдээлэлд байхгүй — зөвхөн өдрийн таамгийг харуулж байна."));
  }
  const fetchedDay = todayUB(new Date(w.fetched_at));
  const days = el("div", { class: "days" });
  for (const d of v.days) {
    const [ic] = describeWeather(d.weather_code);
    const far = d.date >= addDays(fetchedDay, RELIABLE_DAYS);
    const name = d.date === today ? "Өнөөдөр" : d.date === addDays(today, 1) ? "Маргааш" : fmtShortMn(d.date);
    const rain = d.snow_cm > 0 ? `❄️ ${d.snow_cm} см` : d.precip_mm > 0 ? `💧 ${d.precip_mm} мм` : "—";
    days.append(el("div", { class: "day" + (far ? " far" : ""), title: far ? "10 хоногоос хойшх таамаг — өөрчлөгдөж болно" : "" },
      el("div", { class: "dn" }, name), el("div", {}, ic),
      el("div", { class: "t" }, el("b", {}, numText(d.max_c, "°")), el("span", {}, numText(d.min_c, "°"))),
      el("div", { class: "small" }, rain)));
  }
  box.append(days);
  box.append(el("h3", {}, "⚠️ Хадгалсан сэрэмжлүүлэг"));
  if (!v.alerts.length) box.append(el("p", { class: "muted small" }, "Хадгалах үед аюултай үзэгдэл таамаглагдаагүй байсан."));
  else box.append(el("ul", { class: "alerts" }, v.alerts.slice(0, 8).map((a) =>
    el("li", { class: a.level === 2 ? "lvl2" : "" }, `${fmtShortMn(a.date)} — ${a.ic} ${a.t}`))));
  box.append(el("p", { class: "disclaimer" }, "Хадгалсан таамаг өөрчлөгдсөн байж болно. Албан мэдээг ЦУОШГ-аас тодруулна уу."));
  return box;
}

async function select(id) {
  state.selected = id;
  renderList();
  const loc = state.locs.find((l) => l.soum_id === id);
  const [d, w] = await Promise.all([getDrought(id).catch(() => null), getWeather(id).catch(() => null)]);
  const today = todayUB();
  let farmer = false, plan = null;
  try {
    farmer = localStorage.getItem("polaris_role_v1") === "farmer";
    if (farmer) plan = parseFarmPlan(localStorage.getItem(FARM_PLAN_KEY + id));
  } catch {}
  const box = $("detail");
  box.replaceChildren();
  box.hidden = false;

  const main = el("section", { class: "card" });
  main.append(el("div", { class: "d-head" },
    el("div", {}, el("h2", {}, loc?.soum_name || id), el("div", { class: "muted" }, loc?.aimag_name || "")),
    el("span", { class: "chip" }, `Хадгалсан: ${fmtDateTimeMn(d?.fetched_at || loc?.updated_at)}`)));

  if (!d) {
    main.append(el("p", { class: "empty" }, "Гангийн хадгалсан мэдээлэл алга. Интернэттэй үед «🔄 Шинэчлэх» дарна уу."));
  } else {
    const t = droughtTiming(d, today);
    if (t.note) main.append(el("p", { class: "note warn" }, "ⓘ " + t.note));
    main.append(el("div", { class: "grid2" },
      el("div", { class: "stat" },
        el("div", { class: "lbl" }, `Ажиглалт · ${fmtDateMn(d.date)}`), badge(d.class_now),
        kv(farmer ? "Ургамлын төлөв (VCI)" : "Бэлчээрийн төлөв (VCI)", d.vci == null ? "—" : `${Math.round(d.vci)}/100`),
        kv("Хур тунадас, 30 хоног", pctText(d.p30_pct_of_normal)),
        kv("Хур тунадас, 90 хоног", pctText(d.p90_pct_of_normal))),
      el("div", { class: "stat" },
        el("div", { class: "lbl" }, `Таамаг · ${fmtDateMn(d.target_date)}`), badge(d.pred_class),
        kv("Хүнд ган", pctText(d.p_severe, 100)),
        kv("Дунд ган", pctText(d.p_moderate, 100)),
        kv("Хэвийн", pctText(d.p_normal, 100)))));
    main.append(el("details", { class: "risk-explanation" },
      el("summary", {}, "Яагаад ийм эрсдэлтэй байна вэ?"),
      el("div", { class: "explain-body" },
        el("p", {}, el("b", {}, "Таамаг: " + classOf(d.pred_class).name), " · " + fmtDateMn(d.target_date)),
        el("p", { class: "muted small" }, "Таамагт ашигласан ажиглалтын зарим үзүүлэлт · " + fmtDateMn(d.date)),
        el("dl", { class: "explain-factors" }, riskObservationRows(d).map(row =>
          el("div", {}, el("dt", {}, row.label), el("dd", {}, el("b", {}, row.value), el("span", {}, row.context))))),
        el("p", { class: "muted small" }, "Хур тунадас: дундаж = 100%. σ: дунджаас зөрсөн стандарт хазайлт."),
        el("p", { class: "muted small" }, RISK_EXPLANATION_NOTE))));
    if (d.low_reliability === 1) main.append(el("p", { class: "note" }, "Говийн бүс: ургамал сийрэг тул VCI-ийн найдвар бага."));
    if (farmer) {
      main.append(el("h3", {}, "Хөрс ба цаг уурын ажиглалт"),
        el("div", { class: "grid2" }, farmerMetrics(d).map(m => el("div", { class: "stat" },
          el("div", { class: "lbl" }, m.label), el("b", {}, m.value), el("div", { class: "muted small" }, m.context)))),
        el("p", { class: "muted small" }, "Хөрсний чийг, температур: дунджаас зөрсөн стандарт хазайлт (σ), чийгийн хувь эсвэл °C биш. Сумын түвшний мэдээлэл, талбайн хэмжилт биш."));
    }
    main.append(el("h3", {}, `📈 ${farmer ? "Ургамлын төлөвийн явц" : "Бэлчээрийн төлөвийн явц"} · ${d.year ?? ""}`), vciChart(d.history));
    main.append(el("p", { class: "muted small" }, "Хур тунадасны хувь нь олон жилийн дундажтай харьцуулсан хэмжээ (100% = хэвийн)."));
  }
  box.append(main);
  box.append(weatherSection(w, today));

  if (farmer && plan) {
    box.append(el("section", { class: "card" }, el("h2", {}, "Хадгалсан усалгааны төлөвлөгөө"),
      kv("Таримал", plan.crop), kv("Талбай", plan.area + " га"), kv("Усалгааны гүн", plan.depth + " мм"),
      kv("Тооцоолсон ус", formatVolume(irrigationVolume(plan.area, plan.depth)) + " м³"),
      el("p", { class: "muted small" }, "Усны алдагдал тооцоогүй онолын хэмжээ. Төлөвлөгөөг үндсэн апп дээр шинэчилнэ.")));
  }

  if (!farmer && d?.recommendations?.length) {
    const rec = el("section", { class: "card" }, el("h2", {}, "🐑 Хадгалсан зөвлөмж: нүүж болох ойролцоох сумд"));
    rec.append(el("ol", { class: "recs" }, d.recommendations.slice(0, 5).map((r) =>
      el("li", {},
        el("div", {}, el("b", {}, r.soum_name || "—"), el("br"),
          el("span", {}, `${r.aimag_name || ""} · ${numText(r.distance_km, " км")} · эрсдэл ${numText(r.risk_pct, "%")}`)),
        el("div", { style: `color:${classOf(r.pred_class).color};font-weight:700;text-align:right` },
          classOf(r.pred_class).name, el("br"), el("span", {}, `${numText(r.score)} оноо`))))));
    rec.append(el("p", { class: "disclaimer" }, `⚠ Хадгалах үеийн (${fmtDateMn(d.date)}) мэдээлэлд суурилсан. Отор нүүдлээс өмнө засаг захиргаа, бэлчээрийн даацыг тодруулна уу.`));
    box.append(rec);
  }

  box.append(el("div", { class: "actions" },
    el("button", { type: "button", class: "btn danger", onclick: () => remove(id, loc?.soum_name) }, "🗑 Энэ сумын мэдээллийг устгах")));
  box.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function remove(id, name) {
  if (!confirm(`${name || id}-ийн хадгалсан мэдээллийг устгах уу?`)) return;
  try {
    await deleteLocation(id);
  } catch (e) {
    alert(e.message || "Устгаж чадсангүй");
    return;
  }
  state.selected = null;
  $("detail").hidden = true;
  await load();
}

async function load() {
  if (!isSupported()) {
    $("empty").hidden = false;
    $("empty").textContent = "Энэ хөтөч offline хадгалалт (IndexedDB) дэмжихгүй байна.";
    return;
  }
  try {
    state.locs = await listLocations();
    const recs = await Promise.all(state.locs.map((l) => getDrought(l.soum_id).catch(() => null)));
    state.drought = Object.fromEntries(recs.filter(Boolean).map((r) => [r.soum_id, r]));
  } catch (e) {
    state.locs = [];
    $("empty").hidden = false;
    $("empty").textContent = "Хадгалсан мэдээлэл уншихад алдаа гарлаа: " + (e.message || e);
    return;
  }
  renderList();
  renderMap();
  const want = new URLSearchParams(location.search).get("soum");
  const first = state.locs.find((l) => l.soum_id === want) || (state.locs.length === 1 ? state.locs[0] : null);
  if (first && !state.selected) select(first.soum_id);
}

$("goOnline").addEventListener("click", async () => {
  const btn = $("goOnline");
  btn.disabled = true;
  btn.textContent = "Шалгаж байна…";
  const ok = await checkOnline();
  setStatus(ok);
  if (ok) {
    location.href = state.selected ? `/?soum=${encodeURIComponent(state.selected)}` : "/";
    return;
  }
  btn.disabled = false;
  btn.textContent = "🔄 Онлайн горимд буцах";
  alert("Интернэт холболт одоогоор алга байна. Холбогдсоны дараа дахин оролдоно уу.");
});
window.addEventListener("online", () => checkOnline().then(setStatus));
window.addEventListener("offline", () => setStatus(false));

checkOnline().then(setStatus);
await load();
state.geo = await loadGeo();
renderMap();
