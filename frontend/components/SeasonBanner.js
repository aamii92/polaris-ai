"use client";
import { useEffect, useState } from "react";
import { SEASONS, fmtPeriod, seasonOfMonth } from "../lib/format";

/**
 * Өнөөдрийн улирлын онцлог (малчин / тариаланч тус бүрд) + ургалтын улиралтай холбоотой тэмдэглэл.
 * Өвөл бол "бороо" биш "цас" гэж харуулна.
 */
export default function SeasonBanner({ role, period }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) setOpen(false);   // утсанд зай хэмнэнэ
  }, []);
  const now = new Date();
  const key = seasonOfMonth(now.getMonth() + 1);
  const s = SEASONS[key];
  const growing = now.getMonth() + 1 >= 5 && now.getMonth() + 1 <= 9;

  const periodMonth = period?.date ? Number(period.date.split("-")[1]) : null;
  const pSeason = periodMonth ? SEASONS[seasonOfMonth(periodMonth)] : null;

  return (
    <section className={"season season-" + key}>
      <button type="button" className="season-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="season-ico" aria-hidden="true">{s.icon}</span>
        <span className="season-title">
          Одоо <b>{s.name}</b> · {role === "herder" ? "малчдад" : "тариаланчдад"} анхаарах онцлог
        </span>
        <span className="season-precip">Хур тунадас: <b>{s.precip}</b></span>
        <span className="season-toggle">{open ? "Нуух ▴" : "Харах ▾"}</span>
      </button>
      {open && (
        <div className="season-body">
          <ul>
            {s[role].map((t) => <li key={t}>{t}</li>)}
          </ul>
          <div className="season-note">
            {growing ? (
              <>🟢 Ургалтын улирал (5–9-р сар) — ган гачгийн таамаг идэвхтэй.</>
            ) : (
              <>
                ℹ️ Одоо ургалтын улирал (5–9-р сар) биш тул ган гачгийн таамаг шинэчлэгдэхгүй.
                Газрын зураг дээрх мэдээлэл <b>{fmtPeriod(period)}</b>{pSeason ? ` (${pSeason.name})` : ""}-ийн үеийнх.
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
