"use client";
import { useEffect, useState } from "react";

// navigator.onLine-д дангаар найдахгүй: API хүсэлт бодитоор амжилттай/амжилтгүй болсон эсэхийг
// lib/api.js "polaris:net" event-ээр мэдэгдэнэ.
export function reportNet(ok) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("polaris:net", { detail: { ok } }));
}

export function isNetworkError(e) {
  return e?.name === "TypeError" || e?.name === "TimeoutError" || /Failed to fetch|NetworkError|Load failed|network/i.test(e?.message || "");
}

/** true = онлайн, false = интернэтгүй */
export default function useNetStatus() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) setOnline(false);
    const onNet = (e) => setOnline(!!e.detail?.ok);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("polaris:net", onNet);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("polaris:net", onNet);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
