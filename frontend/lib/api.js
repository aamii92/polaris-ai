import { reportNet, isNetworkError } from "./useNetStatus";
// Хоосон эсвэл localhost бол ижил хаягийн /api-г ашиглана — локал дээр next.config.mjs нь
// backend (http://127.0.0.1:8000) руу дамжуулна, CORS асуудалгүй. Vercel дээр backend-ийн бүтэн хаяг өгнө.
const RAW_API = process.env.NEXT_PUBLIC_API_URL || "";
const BASE = (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(RAW_API) ? "" : RAW_API).replace(/\/$/, "");
const CACHE = new Map();
const MAX_CACHE = 80;

function cacheSet(key, val) {
  if (CACHE.size >= MAX_CACHE) {
    const firstKey = CACHE.keys().next().value;
    CACHE.delete(firstKey);
  }
  CACHE.set(key, val);
}

async function request(path, options) {
  let res;
  try {
    res = await fetch(BASE + path, options);
  } catch (e) {
    if (e?.name !== "AbortError" && isNetworkError(e)) {
      reportNet(false);
      const err = new Error("Интернэт холболтгүй байна");
      err.offline = true;
      throw err;
    }
    throw e;
  }
  reportNet(true);
  if (!res.ok) {
    let msg = `Алдаа ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) msg = typeof body.detail === "string" ? body.detail : msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

async function cachedGet(path, signal) {
  if (CACHE.has(path)) return CACHE.get(path);
  const data = await request(path, signal ? { signal } : undefined);
  cacheSet(path, data);
  return data;
}

export const api = {
  periods: () => cachedGet("/api/periods"),
  map: (year, doy, signal) => cachedGet(`/api/map?year=${year}&doy=${doy}`, signal),
  soum: (id, year, doy, radiusKm, signal) =>
    cachedGet(`/api/soum/${encodeURIComponent(id)}?year=${year}&doy=${doy}&radius_km=${radiusKm}`, signal),
  chat: (body) =>
    request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  pushKey: () => request("/api/push/key"),
  pushSubscribe: (body) =>
    request("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  pushUnsubscribe: (endpoint) =>
    request("/api/push/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint }) }),
  advice: (body) =>
    request("/api/advice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
};
