import "./globals.css";

export const metadata = {
  title: "Polaris AI — Ган гачгийн эрт сэрэмжлүүлэг",
  description: "Монголын 339 сумын ургалтын улирлын ган гачгийн эрсдэлийг 1 сарын өмнө таамаглах, малчид тариаланчдад зөвлөх апп",
};

export default function RootLayout({ children }) {
  return (
    <html lang="mn">
      <body>{children}</body>
    </html>
  );
}
