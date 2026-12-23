// PWA manifest — Next.js үүнийг /manifest.webmanifest хаягаар өгч, <link rel="manifest">-ийг автоматаар нэмнэ.
export default function manifest() {
  return {
    name: "Polaris AI",
    short_name: "Polaris",
    description: "Монголын 339 сум, дүүргийн ган гачгийн таамаг, цаг агаарын сэрэмжлүүлэг — малчин, тариаланчдад",
    lang: "mn",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    id: "/",
    display: "standalone",
    background_color: "#eaf4ec",
    theme_color: "#587960",
    categories: ["weather", "utilities", "education"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
