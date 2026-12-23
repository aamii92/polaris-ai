"use client";
import { useEffect } from "react";

/** Service Worker бүртгэнэ (PWA суулгах, интернэтгүй хуудас, утасны мэдэгдэл).
 *  SW нь Next.js-ийн /_next болон /api хүсэлтийг cache хийдэггүй тул dev горимтой зөрчилдөхгүй. */
export default function PwaSetup() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (!window.isSecureContext) return; // HTTPS эсвэл localhost дээр л ажиллана
    const register = () =>
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          // Апп нээлттэй байх хооронд шинэ хувилбар байгаа эсэхийг 1 цаг тутам шалгана
          const t = setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
          window.addEventListener("pagehide", () => clearInterval(t), { once: true });
        })
        .catch((e) => console.warn("Service Worker бүртгэгдсэнгүй:", e?.message || e));
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
