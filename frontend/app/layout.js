import "./globals.css";
import "./dashboard.css";
import PwaSetup from "../components/PwaSetup";

export const metadata = {
  title: "Polaris AI — Ган гачгийн эрт сэрэмжлүүлэг",
  description: "Монголын 339 сумын ургалтын улирлын ган гачгийн эрсдэлийг 1 сарын өмнө таамаглах, малчид тариаланчдад зөвлөх апп",
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Polaris AI", statusBarStyle: "default" },
};

export const viewport = { themeColor: "#587960", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="mn">
      <body>
        <PwaSetup />
        {children}
      </body>
    </html>
  );
}
