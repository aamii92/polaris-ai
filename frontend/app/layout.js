import "./globals.css";
import "./dashboard.css";

export const metadata = {
  title: "Polaris AI — Ган гачгийн эрт сэрэмжлүүлэг",
  description: "Монголын 339 сумын ургалтын улирлын ган гачгийн эрсдэлийг 1 сарын өмнө таамаглах, малчид тариаланчдад зөвлөх апп",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Polaris AI", statusBarStyle: "default" },
};

export const viewport = { themeColor: "#173f32", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="mn">
      <body>{children}</body>
    </html>
  );
}
