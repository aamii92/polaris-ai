/**
 * Polaris AI — IndexedDB хадгалалт (нэг schema, Next.js апп ба offline.html хоёулаа ашиглана).
 * Database: polaris_offline v1
 *   saved_locations : { soum_id, soum_name, aimag_name, center_lat, center_lon, saved_at, updated_at }
 *   weather_data    : цаг агаарын сүүлийн бичлэг, soum_id-аар (offline-core.normalizeWeather бүтэц)
 *   drought_data    : гангийн сүүлийн таамаг, soum_id-аар (offline-core.toDroughtRecord бүтэц)
 *   settings        : { key, value }
 * localStorage-д зөвхөн жижиг тохиргоо үлдэнэ.
 */
export const DB_NAME = "polaris_offline";
export const DB_VERSION = 1;
export const MAX_SAVED = 10;
const STORES = ["saved_locations", "weather_data", "drought_data", "settings"];

export class OfflineError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // unsupported | quota | limit | failed
  }
}

let dbPromise = null;

export function isSupported() {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

function openDb() {
  if (!isSupported()) return Promise.reject(new OfflineError("unsupported", "Энэ хөтөч offline хадгалалт (IndexedDB) дэмжихгүй байна."));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      reject(new OfflineError("unsupported", "Offline хадгалалт нээгдсэнгүй (хувийн горим байж магадгүй)."));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("saved_locations")) db.createObjectStore("saved_locations", { keyPath: "soum_id" });
      if (!db.objectStoreNames.contains("weather_data")) db.createObjectStore("weather_data", { keyPath: "soum_id" }).createIndex("fetched_at", "fetched_at");
      if (!db.objectStoreNames.contains("drought_data")) db.createObjectStore("drought_data", { keyPath: "soum_id" }).createIndex("fetched_at", "fetched_at");
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(new OfflineError("failed", "Offline хадгалалт нээгдсэнгүй.")); };
    req.onblocked = () => { dbPromise = null; reject(new OfflineError("failed", "Өөр цонхонд Polaris нээлттэй байгаа тул хадгалалт түр хаагдсан.")); };
  });
  return dbPromise;
}

function wrapError(e) {
  if (e instanceof OfflineError) return e;
  const name = e?.name || "";
  if (name === "QuotaExceededError" || /quota/i.test(String(e?.message)))
    return new OfflineError("quota", "Утасны санах ой дүүрсэн тул хадгалж чадсангүй. Хуучин хадгалсан сумаа устгаад дахин оролдоно уу.");
  return new OfflineError("failed", "Offline хадгалалтад алдаа гарлаа: " + (e?.message || name || e));
}

/** Нэг transaction дотор ажиллуулна. fn(stores) нь утга буцааж болно */
async function tx(storeNames, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    let t, result;
    try {
      t = db.transaction(storeNames, mode);
    } catch (e) {
      reject(wrapError(e));
      return;
    }
    const stores = Object.fromEntries(storeNames.map((n) => [n, t.objectStore(n)]));
    Promise.resolve()
      .then(() => fn(stores))
      .then((r) => { result = r; })
      .catch((e) => { try { t.abort(); } catch {} reject(wrapError(e)); });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(wrapError(t.error));
    t.onabort = () => reject(wrapError(t.error || new Error("aborted")));
  });
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/** Эвдэрсэн бичлэгийг (soum_id байхгүй г.м.) шүүнэ */
const valid = (x) => x && typeof x === "object" && typeof x.soum_id === "string" && x.soum_id.length > 0;

async function getOne(store, key) {
  try {
    const v = await tx([store], "readonly", (s) => req2p(s[store].get(key)));
    return valid(v) ? v : null;
  } catch (e) {
    if (e.code === "unsupported") return null;
    throw e;
  }
}

async function getAll(store) {
  try {
    const v = await tx([store], "readonly", (s) => req2p(s[store].getAll()));
    return (v || []).filter(valid);
  } catch (e) {
    if (e.code === "unsupported") return [];
    throw e;
  }
}

// ---------------- Хадгалсан сумд ----------------
export async function listLocations() {
  const all = await getAll("saved_locations");
  return all.sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
}

export function getLocation(soumId) {
  return getOne("saved_locations", soumId);
}

/** Сумыг хадгална. 10-аас хэтэрвэл OfflineError("limit") */
export async function saveLocation(loc) {
  if (!valid(loc)) throw new OfflineError("failed", "Сумын мэдээлэл дутуу байна.");
  const now = new Date().toISOString();
  return tx(["saved_locations"], "readwrite", async (s) => {
    const prev = await req2p(s.saved_locations.get(loc.soum_id));
    if (!prev) {
      const count = await req2p(s.saved_locations.count());
      if (count >= MAX_SAVED)
        throw new OfflineError("limit", `Хамгийн ихдээ ${MAX_SAVED} сум хадгална. Өмнө хадгалсан нэгийг устгаад дахин оролдоно уу.`);
    }
    const rec = {
      soum_id: loc.soum_id, soum_name: loc.soum_name ?? null, aimag_name: loc.aimag_name ?? null,
      center_lat: loc.center_lat ?? null, center_lon: loc.center_lon ?? null,
      saved_at: prev?.saved_at || now, updated_at: now,
    };
    await req2p(s.saved_locations.put(rec));
    return rec;
  });
}

/** Сум болон түүний бүх хадгалсан өгөгдлийг устгана */
export function deleteLocation(soumId) {
  return tx(["saved_locations", "weather_data", "drought_data"], "readwrite", async (s) => {
    await req2p(s.saved_locations.delete(soumId));
    await req2p(s.weather_data.delete(soumId));
    await req2p(s.drought_data.delete(soumId));
  });
}

// ---------------- Цаг агаар ----------------
export function getWeather(soumId) {
  return getOne("weather_data", soumId);
}

/** Цаг агаар хадгалаад, хадгалаагүй сумдын хуучин бичлэгийг цэвэрлэнэ (хадгалаагүй сумд ≤ keepUnsaved) */
export async function saveWeather(rec, keepUnsaved = MAX_SAVED) {
  if (!valid(rec) || !Array.isArray(rec.daily)) throw new OfflineError("failed", "Цаг агаарын өгөгдөл буруу байна.");
  return tx(["weather_data", "saved_locations"], "readwrite", async (s) => {
    await req2p(s.weather_data.put(rec));
    const [all, saved] = await Promise.all([req2p(s.weather_data.getAll()), req2p(s.saved_locations.getAllKeys())]);
    const keep = new Set(saved);
    const extra = all.filter((w) => !keep.has(w.soum_id) && w.soum_id !== rec.soum_id)
      .sort((a, b) => (b.fetched_at || "").localeCompare(a.fetched_at || ""));
    for (const w of extra.slice(Math.max(keepUnsaved - 1, 0))) await req2p(s.weather_data.delete(w.soum_id));
  });
}

export function deleteWeather(soumId) {
  return tx(["weather_data"], "readwrite", (s) => req2p(s.weather_data.delete(soumId)));
}

// ---------------- Ган гачиг ----------------
export function getDrought(soumId) {
  return getOne("drought_data", soumId);
}
export function listDrought() {
  return getAll("drought_data");
}
export function saveDrought(rec) {
  if (!valid(rec)) return Promise.reject(new OfflineError("failed", "Гангийн өгөгдөл буруу байна."));
  return tx(["drought_data"], "readwrite", (s) => req2p(s.drought_data.put(rec)));
}
export function deleteDrought(soumId) {
  return tx(["drought_data"], "readwrite", (s) => req2p(s.drought_data.delete(soumId)));
}

// ---------------- Тохиргоо ----------------
export async function getSetting(key, fallback = null) {
  try {
    const v = await tx(["settings"], "readonly", (s) => req2p(s.settings.get(key)));
    return v ? v.value : fallback;
  } catch {
    return fallback;
  }
}
export function setSetting(key, value) {
  return tx(["settings"], "readwrite", (s) => req2p(s.settings.put({ key, value })));
}

/** Бүх offline өгөгдлийг устгах */
export function clearAll() {
  return tx(STORES, "readwrite", async (s) => {
    for (const n of STORES) await req2p(s[n].clear());
  });
}
