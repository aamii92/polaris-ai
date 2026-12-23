"use client";
import { useEffect, useState } from "react";
import { classInfo } from "../lib/format";
import RiskExplanation from "./RiskExplanation";
import { farmerMetrics, todayUB, FARM_CROPS, FARM_PLAN_KEY, irrigationVolume, parseFarmPlan, formatVolume } from "../lib/offlineDb";

const textColors = { 0: "#176436", 1: "#855800", 2: "#a12622" };
function RiskStatus({ cls }) {
  const c = classInfo(cls);
  return <span className="farm-risk-status" style={{ color: textColors[cls] || "#56615b", background: c.soft }}><i style={{ background: c.color }} />{c.name}</span>;
}
function probability(p) {
  return typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1 ? `${Math.round(p * 100)}%` : "—";
}
export default function FarmerInsights({ soum: s }) {
  const expired = s.target_date && s.target_date < todayUB();
  const observed = typeof s.vci === "number" && Number.isFinite(s.vci) && s.vci >= 0 && s.vci <= 100;
  return (
    <section className="farm-insights" aria-label="Тариалангийн нөхцөл">
      <h3>Тариалангийн нөхцөл</h3>
      <div className="farm-duo">
        <div className="farm-tile">
          <span className="farm-label">Ажиглалт</span>
          <time>{s.date || "—"}</time>
          <RiskStatus cls={s.class_now} />
          <div className="farm-vci"><span>Ургамлын төлөв (VCI)</span><b>{observed ? `${Math.round(s.vci)}/100` : "—"}</b></div>
          {observed && <div className="farm-track" role="progressbar" aria-label="Ургамлын төлөвийн индекс" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.vci}><span style={{ width: `${s.vci}%`, background: classInfo(s.class_now).color }} /></div>}
        </div>
        <div className="farm-tile farm-forecast">
          <span className="farm-label">{expired ? "Түүхэн таамаг" : "1 сарын таамаг"}</span>
          <time>{s.target_date || "—"}</time>
          <RiskStatus cls={s.pred_class} />
          {[[2, "Хүнд ган", s.p_severe], [1, "Дунд ган", s.p_moderate], [0, "Хэвийн", s.p_normal]].map(([cls, label, p]) => (
            <div key={cls} className="farm-prob"><span><i style={{ background: classInfo(cls).color }} />{label}</span><b>{probability(p)}</b></div>
          ))}
        </div>
      </div>
      <RiskExplanation key={`${s.soum_id}-${s.date}`} soum={s} />
      <h4>Хөрс ба цаг уурын ажиглалт</h4>
      <div className="farm-duo">
        {farmerMetrics(s).map((m) => (
          <div key={m.key} className="farm-tile farm-metric">
            <span className="farm-label">{m.label}</span>
            <strong>{m.value}</strong>
            <span className="farm-context">{m.context}</span>
          </div>
        ))}
      </div>
      <p className="farm-help">Хур тунадас: олон жилийн дундаж = 100%. Хөрсний чийг, температур: дунджаас зөрсөн стандарт хазайлт (σ), чийгийн хувь эсвэл °C биш.</p>
      <div className="farm-note">
        <b>{expired ? "Өнгөрсөн үеийн мэдээлэл" : "Тариалангаа төлөвлөхдөө"}</b>
        <p>{expired ? "Энэ таамаг өнөөдрийн нөхцөлийг илэрхийлэхгүй." : "Талбайн бодит хөрсний чийг болон шинэ цаг агаарын мэдээг шалгаж шийдвэр гаргаарай."} Сумын түвшний үзүүлэлт нь тухайн талбайн хэмжилт, ургацын таамаг биш.</p>
      </div>
    </section>
  );
}

export function FieldPlanner({ soumId }) {
  const [crop, setCrop] = useState(FARM_CROPS[0]);
  const [area, setArea] = useState("");
  const [depth, setDepth] = useState("");
  const [message, setMessage] = useState(null);
  const volume = irrigationVolume(area, depth);
  useEffect(() => {
    try {
      const p = parseFarmPlan(localStorage.getItem(FARM_PLAN_KEY + soumId));
      if (p) { setCrop(p.crop); setArea(p.area); setDepth(p.depth); }
    } catch {}
  }, [soumId]);
  function save(e) {
    e.preventDefault();
    if (volume === null) return;
    try {
      localStorage.setItem(FARM_PLAN_KEY + soumId, JSON.stringify({ crop, area, depth }));
      setMessage({ ok: true, text: "Төлөвлөгөөг энэ төхөөрөмжид хадгаллаа." });
    } catch {
      setMessage({ ok: false, text: "Хадгалж чадсангүй. Хөтчийн хадгалалтын тохиргоог шалгана уу." });
    }
  }
  return (
    <form className="farm-planner" onSubmit={save} onChange={() => setMessage(null)}>
      <p className="farm-help">Өөрийн төлөвлөсөн усалгааны гүн, талбайн хэмжээг оруулж шаардлагатай усны эзлэхүүнийг тооцно.</p>
      <label className="farm-field">Таримлын төрөл
        <select value={crop} onChange={(e) => setCrop(e.target.value)}>{FARM_CROPS.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <div className="farm-duo">
        <label className="farm-field">Талбай (га)
          <input type="number" inputMode="decimal" min="0" step="any" required placeholder="Ж: 2.5" value={area} onChange={(e) => setArea(e.target.value)} />
        </label>
        <label className="farm-field">Усалгааны гүн (мм)
          <input type="number" inputMode="decimal" min="0" step="any" required placeholder="Ж: 10" value={depth} onChange={(e) => setDepth(e.target.value)} />
        </label>
      </div>
      <div className="farm-result" aria-live="polite">
        <span>Тооцоолсон усны эзлэхүүн</span>
        <strong>{volume === null ? "—" : formatVolume(volume)} <small>м³</small></strong>
        <span>1 га × 1 мм = 10 м³</span>
      </div>
      <p className="farm-help">Энэ нь усны алдагдал тооцоогүй онолын хэмжээ. Усалгааны гүнийг систем санал болгохгүй; таримлын төрөл нь төлөвлөгөөг тэмдэглэх зориулалттай.</p>
      <button className="farm-save" type="submit" disabled={volume === null}>Төлөвлөгөө хадгалах</button>
      {message && <p role="status" className={message.ok ? "farm-saved" : "farm-error"}>{message.text}</p>}
    </form>
  );
}
