/** @type {import('next').NextConfig} */
// Локал хөгжүүлэлтэд /api/* хүсэлтийг FastAPI backend руу дамжуулна (ижил хаяг тул CORS асуудалгүй).
// Vercel дээр NEXT_PUBLIC_API_URL-д backend-ийн хаягийг өгөхөд энэ дамжуулалт ашиглагдахгүй.
const BACKEND_URL = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const NO_CACHE = "no-cache, no-store, must-revalidate";

const nextConfig = {
  reactStrictMode: true,
  // PWA: Service Worker болон offline файлуудыг browser HTTP cache-д удаан хадгалуулахгүй (шинэ хувилбар шууд хүрнэ)
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: NO_CACHE },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      ...["/offline.html", "/offline.css", "/offline.js", "/offline-db.js", "/offline-core.js", "/nomad.html", "/nomad.css", "/nomad.mjs", "/nomad-data.mjs"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      })),
      { source: "/manifest.webmanifest", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  async rewrites() {
    if (process.env.NODE_ENV !== "development" && !process.env.BACKEND_URL) return [];
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};
export default nextConfig;
