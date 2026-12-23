"use client";
import { useState } from "react";
import { SEASONS, fmtPeriod, seasonOfMonth } from "../lib/format";

/**
 * Өнөөдрийн улирлын онцлог (малчин / тариаланч тус бүрд) + ургалтын улиралтай холбоотой тэмдэглэл.
 * Өвөл бол "бороо" биш "цас" гэж харуулна.
 */
export default function SeasonBanner({ role, period }) {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const month = Number(new Intl.DateTimeFormat("en", { month: "numeric", timeZone: "Asia/Ulaanbaatar" }).format(now));
  const key = seasonOfMonth(month);
  const s = SEASONS[key];
  const growing = month >= 5 && month <= 9;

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
      {!growing && (
        <div className="season-note" role="note">
          Ургалтын улирал (5–9-р сар) биш тул гангийн таамаг шинэчлэгдэхгүй.
          {period && <> Зураг дээр <b>{fmtPeriod(period)}</b>{pSeason ? ` (${pSeason.name})` : ""}-ийн мэдээлэл байна.</>}
        </div>
      )}
      {open && (
        <div className="season-body">
          <ul>{s[role].map((t) => <li key={t}>{t}</li>)}</ul>
          {growing && <div className="season-note">Ургалтын улирал (5–9-р сар) идэвхтэй.</div>}
        </div>
      )}
    </section>
  );
}
