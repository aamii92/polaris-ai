"use client";
import { useEffect, useState } from "react";
import ChatBox from "./ChatBox";
import { fmtPeriod, isCapital } from "../lib/format";

/** Нэг AI туслах: сум сонгосон бол тэр сумын өгөгдлөөр, сонгоогүй бол улсын хэмжээнд хариулна.
 *  (Сумын самбар доторх тусдаа чатыг хассан — давхардахгүй.) */
export default function FloatingChat({ period, role, radiusKm, soum, open: controlledOpen, setOpen: setControlledOpen }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : localOpen;
  const setOpen = setControlledOpen || setLocalOpen;
  // Сум сонгосон ч хэрэглэгч улсын хэмжээний асуулт руу шилжиж болно
  const [scope, setScope] = useState("soum");
  useEffect(() => { setScope("soum"); }, [soum?.soum_id]);
  const useSoum = !!soum && scope === "soum";
  const unit = soum && isCapital(soum.aimag_name) ? "дүүргийн" : "сумын";

  return (
    <>
      {open && (
        <div className="fchat" role="dialog" aria-label="Polaris AI туслах">
          <div className="fchat-head">
            <div>
              <b>💬 Polaris AI туслах</b>
              <div className="small">
                {useSoum ? `📍 ${soum.soum_name} ${unit} мэдээллээр хариулна` : `${fmtPeriod(period)} · аймаг, сумын нэрээр асууж болно`}
              </div>
            </div>
            <button className="fchat-x" onClick={() => setOpen(false)} aria-label="Хаах">✕</button>
          </div>
          {soum && (
            <div className="fchat-scope" role="tablist" aria-label="Асуултын хүрээ">
              <button type="button" role="tab" aria-selected={useSoum} className={useSoum ? "on" : ""} onClick={() => setScope("soum")}>
                📍 {soum.soum_name}
              </button>
              <button type="button" role="tab" aria-selected={!useSoum} className={!useSoum ? "on" : ""} onClick={() => setScope("general")}>
                🗺 Улсын хэмжээнд
              </button>
            </div>
          )}
          {useSoum ? (
            <ChatBox key={`soum-${soum.soum_id}-${soum.year}-${soum.doy}-${role}`} soum={soum} role={role} radiusKm={radiusKm} compactHead />
          ) : (
            <ChatBox key={`general-${period?.year}-${period?.doy}-${role}`} period={period} role={role} radiusKm={radiusKm} compactHead />
          )}
          {role === "herder" && (
            <p className="fchat-note">Шийдвэр гаргахад туслах мэдээлэл · албан ёсны заавар биш</p>
          )}
        </div>
      )}
      <button className={"fab" + (open ? " on" : "")} onClick={() => setOpen((o) => !o)}
        aria-label={soum ? `${soum.soum_name}-ийн талаар AI туслахаас асуух` : "AI туслахаас асуух"}>
        {open ? "✕" : "💬"}
        {!open && <span className="fab-label">Асуух</span>}
      </button>
    </>
  );
}
