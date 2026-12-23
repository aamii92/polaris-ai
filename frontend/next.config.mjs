/** @type {import('next').NextConfig} */
// Локал хөгжүүлэлтэд /api/* хүсэлтийг FastAPI backend руу дамжуулна (ижил хаяг тул CORS асуудалгүй).
// Vercel дээр NEXT_PUBLIC_API_URL-д backend-ийн хаягийг өгөхөд энэ дамжуулалт ашиглагдахгүй.
const BACKEND_URL = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    if (process.env.NODE_ENV !== "development" && !process.env.BACKEND_URL) return [];
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};
export default nextConfig;
