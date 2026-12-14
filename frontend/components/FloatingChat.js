"use client";
import { useState } from "react";
import ChatBox from "./ChatBox";
import { fmtPeriod } from "../lib/format";

/** Дэлгэцийн баруун доод буланд хөвдөг ерөнхий чат (сум сонгоогүй ч асууж болно) */
export default function FloatingChat({ period, role, radiusKm, open: controlledOpen, setOpen: setControlledOpen }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const setOpen = setControlledOpen || setLocalOpen;
  return (
    <>
      {open && (
        <div className="fchat" role="dialog" aria-label="Полярис туслах">
          <div className="fchat-head">
            <div>
              <b>💬 Полярис туслах</b>
              <div className="small">{fmtPeriod(period)} · аймаг, сумын нэрээр асууж болно</div>
            </div>
            <button className="fchat-x" onClick={() => setOpen(false)} aria-label="Хаах">✕</button>
          </div>
          <ChatBox key={`general-${period?.year}-${period?.doy}-${role}`} period={period} role={role} radiusKm={radiusKm} compactHead />
          {role === "herder" && (
            <p className="fchat-note">Шийдвэр гаргахад туслах мэдээлэл · албан ёсны заавар биш</p>
          )}
        </div>
      )}
      <button className={"fab" + (open ? " on" : "")} onClick={() => setOpen((o) => !o)} aria-label="Туслахаас асуух">
        {open ? "✕" : "💬"}
        {!open && <span className="fab-label">Асуух</span>}
      </button>
    </>
  );
}
