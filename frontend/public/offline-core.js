/**
 * Polaris AI — offline горимын цэвэр (pure) туслах функцууд.
 * Next.js апп (lib/offlineDb.js-ээр) болон интернэтгүй үед ажиллах public/offline.js хоёулаа ашиглана.
 * DOM, сүлжээ, IndexedDB-д хамааралгүй тул Node-оор тест хийнэ (frontend/tests/offline-core.test.mjs).
 */

export const TZ = "Asia/Ulaanbaatar";
export const GROWING_MONTHS = [5, 6, 7, 8, 9];
export const RELIABLE_DAYS = 10;

export const CLASS_INFO = {
  0: { name: "Хэвийн", desc: "бэлчээр сайн", color: "#2f9e5b", soft: "#e3f4ea" },
  1: { name: "Дунд ган", desc: "бэлчээр сийрэгжиж эхэлсэн", color: "#e9a722", soft: "#fdf1d8" },
  2: { name: "Хүнд ган", desc: "бэлчээр маш муу", color: "#d1433f", soft: "#fbe3e2" },
};
export const NO_CLASS = { name: "Мэдээлэл алга", desc: "", color: "#9aa3a0", soft: "#eef0ef" };
export function classOf(c) {
  return c === null || c === undefined ? NO_CLASS : CLASS_INFO[c] || NO_CLASS;
}

/** Улаанбаатарын цагаар өнөөдрийн огноо "YYYY-MM-DD" */
export function todayUB(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function fmtDateMn(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${y} оны ${m}-р сарын ${d}`;
}

export function fmtShortMn(iso) {
  if (!iso) return "—";
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${m}-р сарын ${d}`;
}

/** ISO цагийг "2026 оны 12-р сарын 23, 14:05" болгоно (Улаанбаатарын цагаар) */
export function fmtDateTimeMn(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${fmtDateMn(todayUB(d))}, ${time}`;
}

/** null/undefined → "—" (0 гэж буруу харуулахгүй) */
export function pctText(v, scale = 1) {
  return v === null || v === undefined || Number.isNaN(v) ? "—" : `${Math.round(v * scale)}%`;
}
export function numText(v, suffix = "") {
  return v === null || v === undefined || Number.isNaN(v) ? "—" : `${Math.round(v)}${suffix}`;
}

// ---------------- Цаг агаар ----------------

/** Өдрийн сэрэмжлүүлэг (backend/context.py-тай ижил дүрэм). level 2 = аюултай, 1 = анхаар.
 *  ЗӨВХӨН онлайнаар шинэ өгөгдөл татсан үед тооцно — offline үед хадгалсан сэрэмжлүүлгийг л харуулна. */
export function alertsForDay(d) {
  const snow = d.snow_cm || 0;
  const gust = Math.max(d.gust_max_ms || 0, d.wind_max_ms || 0);
  const rain = d.precip_mm || 0;
  const a = [];
  if (snow >= 1 && gust >= 20) a.push({ level: 2, ic: "🌨️", t: `Цасан шуурга — ${snow.toFixed(0)} см цас, салхи ${Math.round(gust)} м/с` });
  else if (snow >= 1 && gust >= 15) a.push({ level: 1, ic: "🌨️", t: `Цасан шуурга болж болзошгүй — салхи ${Math.round(gust)} м/с` });
  else if (snow >= 5) a.push({ level: 1, ic: "❄️", t: `Их цас — ${snow.toFixed(0)} см` });
  if (d.min_c != null && d.min_c <= -35) a.push({ level: 2, ic: "🥶", t: `Хүчтэй хүйтрэл ${Math.round(d.min_c)}°C` });
  else if (d.min_c != null && d.min_c <= -30) a.push({ level: 1, ic: "🥶", t: `Хүйтний эрч ${Math.round(d.min_c)}°C` });
  if (snow < 1 && gust >= 20) a.push({ level: 1, ic: "💨", t: `Хүчтэй салхи ${Math.round(gust)} м/с` });
  if (d.max_c != null && d.max_c >= 35) a.push({ level: 1, ic: "🔥", t: `Халуун ${Math.round(d.max_c)}°C` });
  if (rain >= 20 && snow < 1) a.push({ level: 1, ic: "🌧️", t: `Их бороо ${Math.round(rain)} мм` });
  return a;
}

const at = (arr, i) => (Array.isArray(arr) && arr[i] !== undefined ? arr[i] : null);

/** Open-Meteo-ийн JSON-ийг хадгалах нэгдсэн бүтэц болгоно */
export function normalizeWeather(j, meta = {}, fetchedAt = new Date().toISOString()) {
  const c = j.current || {};
  const d = j.daily || {};
  const daily = (d.time || []).map((date, i) => ({
    date,
    weather_code: at(d.weather_code, i),
    max_c: at(d.temperature_2m_max, i),
    min_c: at(d.temperature_2m_min, i),
    precip_mm: at(d.precipitation_sum, i),
    snow_cm: at(d.snowfall_sum, i),
    wind_max_ms: at(d.wind_speed_10m_max, i),
    gust_max_ms: at(d.wind_gusts_10m_max, i),
  }));
  const alerts = daily.flatMap((day, i) => alertsForDay(day).map((a) => ({ ...a, date: day.date, far: i >= RELIABLE_DAYS })));
  return {
    soum_id: meta.soum_id,
    soum_name: meta.soum_name ?? null,
    aimag_name: meta.aimag_name ?? null,
    latitude: meta.latitude ?? j.latitude ?? null,
    longitude: meta.longitude ?? j.longitude ?? null,
    current: {
      time: c.time ?? null,
      temperature_c: c.temperature_2m ?? null,
      feels_like_c: c.apparent_temperature ?? null,
      humidity_pct: c.relative_humidity_2m ?? null,
      wind_ms: c.wind_speed_10m ?? null,
      precip_mm: c.precipitation ?? null,
      snow_cm: c.snowfall ?? null,
      weather_code: c.weather_code ?? null,
    },
    daily,
    alerts,
    source: "Open-Meteo",
    fetched_at: fetchedAt,
  };
}

/** Хадгалсан цаг агаарыг өнөөдрийн байдлаар үнэлнэ: өнгөрсөн өдрүүдийг хасна, хугацаа дууссан эсэх */
export function weatherView(rec, today = todayUB()) {
  if (!rec || !Array.isArray(rec.daily)) return { days: [], alerts: [], expired: true, fetchedToday: false, ageDays: null };
  const days = rec.daily.filter((d) => d.date >= today);
  const fetchedDay = rec.fetched_at ? todayUB(new Date(rec.fetched_at)) : null;
  const ageDays = fetchedDay ? Math.round((Date.parse(today) - Date.parse(fetchedDay)) / 86400000) : null;
  return {
    days,
    alerts: (rec.alerts || []).filter((a) => a.date >= today),
    expired: days.length === 0,
    fetchedToday: fetchedDay === today,
    ageDays,
  };
}

// ---------------- Ган гачиг ----------------

export const DROUGHT_FIELDS = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "year", "doy", "date", "target_date",
  "vci", "class_now", "pred_class", "p_normal", "p_moderate", "p_severe", "p30_pct_of_normal", "p90_pct_of_normal",
  "swvl1_z", "t2m_z", "low_reliability"];

/** FastAPI /api/soum хариуг хадгалах бүтэц болгоно (байхгүй утга → null, 0 биш) */
export function toDroughtRecord(detail, fetchedAt = new Date().toISOString()) {
  const s = detail?.soum || {};
  const rec = {};
  for (const k of DROUGHT_FIELDS) rec[k] = s[k] === undefined || s[k] === "" ? null : s[k];
  rec.history = Array.isArray(detail?.history) ? detail.history : [];
  rec.recommendations = Array.isArray(detail?.recommendations) ? detail.recommendations : [];
  rec.livestock = detail?.livestock && typeof detail.livestock === "object" ? detail.livestock : null;
  rec.fetched_at = fetchedAt;
  return rec;
}

/** Хадгалсан бичлэгийг SoumPanel-ийн detail хэлбэр рүү буцаана */
export function recordToDetail(rec) {
  const soum = {};
  for (const k of DROUGHT_FIELDS) soum[k] = rec[k] ?? null;
  return { soum, history: rec.history || [], recommendations: rec.recommendations || [], livestock: rec.livestock || null, offline: true, fetched_at: rec.fetched_at };
}

/** Таамгийн цаг хугацааны байдал — хуучин таамгийг шинэ мэт харуулахгүйн тулд */
export function droughtTiming(rec, today = todayUB()) {
  const month = Number(today.slice(5, 7));
  const growing = GROWING_MONTHS.includes(month);
  const target = rec?.target_date || null;
  const expired = !!target && target < today;
  let note = null;
  if (expired && !growing) {
    note = `Ургалтын бус улирал: одоогоор шинэ гангийн таамаг байхгүй (дараагийн таамаг 5-р сараас гарна). Доорх нь ${fmtDateMn(rec.date)}-ний ажиглалтад суурилсан, ${fmtShortMn(target)}-ний таамаг — одоогийн байдал биш.`;
  } else if (expired) {
    note = `Энэ таамгийн хугацаа ${fmtDateMn(target)}-нд дууссан. Одоогийн байдал биш — шинэ таамаг авахад интернэт шаардлагатай.`;
  }
  return { growing, expired, note };
}

/** WMO цаг агаарын кодын тайлбар (Open-Meteo) */
export function describeWeather(code) {
  if (code === null || code === undefined) return ["🌡️", "—"];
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

// Сумын түвшний тариалангийн үзүүлэлтүүд. Байхгүй утгыг 0 болгож хувиргахгүй.
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const rainMetric = (v) => finite(v) && v >= 0
  ? { value: pctText(v), context: v < 100 ? "Дунджаас бага" : v > 100 ? "Дунджаас их" : "Дундажтай тэнцүү" }
  : { value: "—", context: "Мэдээлэл алга" };
const anomalyMetric = (v, negative, positive) => finite(v)
  ? { value: `${v > 0 ? "+" : ""}${Number(v.toFixed(2))} σ`, context: v < 0 ? negative : v > 0 ? positive : "Дундажтай тэнцүү" }
  : { value: "—", context: "Мэдээлэл алга" };

export function farmerMetrics(s = {}) {
  return [
    { key: "p30", label: "Хур тунадас · 30 хоног", ...rainMetric(s.p30_pct_of_normal) },
    { key: "p90", label: "Хур тунадас · 90 хоног", ...rainMetric(s.p90_pct_of_normal) },
    { key: "soil", label: "Хөрсний чийг", ...anomalyMetric(s.swvl1_z, "Дунджаас хуурай", "Дунджаас чийглэг") },
    { key: "temp", label: "Агаарын температур", ...anomalyMetric(s.t2m_z, "Дунджаас сэрүүн", "Дунджаас дулаан") },
  ];
}

export const FARM_CROPS = ["Улаан буудай", "Арвай", "Төмс", "Хүнсний ногоо", "Тэжээлийн ургамал", "Бусад"];
export const FARM_PLAN_KEY = "polaris_farmer_plan_v1:";
export function irrigationVolume(area, depth) {
  const parse = (v) => typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  const ha = parse(area), mm = parse(depth);
  if (!finite(ha) || ha <= 0 || !finite(mm) || mm < 0) return null;
  const volume = ha * mm * 10;
  return finite(volume) ? volume : null;
}
export function parseFarmPlan(raw) {
  try {
    const p = JSON.parse(raw);
    if (!p || !FARM_CROPS.includes(p.crop) || typeof p.area !== "string" || typeof p.depth !== "string" || irrigationVolume(p.area, p.depth) === null) return null;
    return { crop: p.crop, area: p.area, depth: p.depth };
  } catch { return null; }
}
export const formatVolume = (v) => new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 3 }).format(v);

// Сонгосон үеийн ажиглалтыг тайлбарлана. Энэ нь SHAP, загварын локал хувь нэмэр биш.
export function riskObservationRows(s = {}) {
  const source = s || {};
  const v = source.vci;
  const valid = finite(v) && v >= 0 && v <= 100;
  const vci = {
    key: "vci",
    label: "Ургамлын төлөв (VCI)",
    value: valid ? `${Number(v.toFixed(2))}/100` : "—",
    context: valid ? classOf(v < 20 ? 2 : v <= 40 ? 1 : 0).name : "Мэдээлэл алга",
  };
  return [vci, ...farmerMetrics(source).filter(m => m.key !== "p90")];
}

export const RISK_EXPLANATION_NOTE = "Загвар олон үзүүлэлтийг хамтатган тооцдог. Энд ажиглагдсан нөхцөлийг харуулсан; нэг бүрийн таамагт оруулсан нөлөөг (SHAP) тооцоогүй.";
