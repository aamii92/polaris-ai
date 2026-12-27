/* Polaris AI — Service Worker
 *  1) Интернэтгүй үед offline.html (хадгалсан мэдээллийн самбар) харуулна
 *  2) Утасны мэдэгдэл (Web Push) хүлээн авна
 *
 *  Аюулгүй байдал: /api/*, /_next/*, POST, Authorization толгойтой, өөр домэйны (Open-Meteo, Supabase,
 *  Gemini) хүсэлтийг ОГТ cache хийхгүй — тэдгээр нь шууд сүлжээгээр явна. Ингэснээр Next.js dev горим,
 *  production build, Vercel deploy-той зөрчилдөхгүй. Шинэ хувилбар гаргахдаа VERSION-ийг ахиулна.
 */
const VERSION = "v5";
const STATIC_CACHE = `polaris-static-${VERSION}`;
const GEO_CACHE = "polaris-geo-v1";
const KEEP = [STATIC_CACHE, GEO_CACHE];

const PRECACHE = [
  "/offline.html",
  "/offline.css",
  "/offline.js",
  "/offline-db.js",
  "/offline-core.js",
  "/nomad.html",
  "/nomad.css",
  "/nomad.mjs",
  "/nomad-data.mjs",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/badge-72.png",
];
const OPTIONAL = ["/manifest.webmanifest"]; // байхгүй бол суулгалт зогсохгүй

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })));
      await Promise.all(OPTIONAL.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => {})));
      // Газрын зургийн хил (1 MB) — offline газрын зурагт; амжилтгүй бол алгасна
      caches.open(GEO_CACHE).then((c) => c.match("/soums.geojson").then((hit) => hit || c.add("/soums.geojson"))).catch(() => {});
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Зөвхөн Polaris-ийн хуучин cache-уудыг устгана
      await Promise.all(keys.filter((k) => k.startsWith("polaris-") && !KEEP.includes(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function bypass(req, url) {
  if (req.method !== "GET") return true;
  if (url.origin !== self.location.origin) return true;
  if (req.headers.has("authorization")) return true;
  const p = url.pathname;
  return p.startsWith("/api/") || p.startsWith("/_next/") || p.startsWith("/__next") || p === "/sw.js";
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (bypass(req, url)) return; // сүлжээгээр шууд

  // Хуудас нээх: үргэлж сүлжээ эхэлж, интернэтгүй бол offline самбар
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => (url.pathname === "/nomad.html" ? await caches.match("/nomad.html", { cacheName: STATIC_CACHE }) : null) || (await caches.match("/offline.html", { cacheName: STATIC_CACHE })) ||
        new Response("<h1>Интернэт холболтгүй байна</h1>", { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }))
    );
    return;
  }

  // Сумын хил: эхлээд cache, араар нь шинэчилнэ
  if (url.pathname === "/soums.geojson") {
    event.respondWith(
      caches.open(GEO_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
        return hit || (await net) || new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } });
      })
    );
    return;
  }

  // Offline самбарын файлууд: онлайн бол шинэ хувилбар, интернэтгүй бол cache
  if (PRECACHE.includes(url.pathname) || OPTIONAL.includes(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(STATIC_CACHE).then((c) => c.put(url.pathname, res.clone()));
          return res;
        })
        .catch(async () => (await caches.match(url.pathname, { cacheName: STATIC_CACHE })) || Response.error())
    );
  }
  // Бусад бүх хүсэлт: SW оролцохгүй
});

// ---------------- Утасны мэдэгдэл ----------------
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(d.title || "Polaris AI", {
      body: d.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      tag: d.tag || "polaris",
      renotify: true,
      lang: "mn",
      data: { url: d.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
