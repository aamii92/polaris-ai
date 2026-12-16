"use client";
import { classInfo, fmtDate, pct, regionLabel, regionShort, isCapital } from "../lib/format";
import VciChart from "./VciChart";
import ChatBox from "./ChatBox";
import WeatherCard from "./WeatherCard";

function Badge({ cls, big }) {
  const c = classInfo(cls);
  return (
    <span className={"badge" + (big ? " big" : "")} style={{ background: c.soft, color: c.color, borderColor: c.color }}>
      {c.name}
    </span>
  );
}

export default function SoumPanel({ detail, loading, role, radiusKm, setRadiusKm, onSelect }) {
  if (loading && !detail) return <div className="panel-empty">Ачаалж байна…</div>;
  if (!detail)
    return (
      <div className="panel-empty">
        <h3>Нутгаа сонгоно уу</h3>
        <p className="muted">Дээрх хайлтаар эсвэл газрын зураг дээрх сум, дүүрэг дээр дарж ган гачгийн эрсдэл, ирэх сарын таамаг, өнөөдрийн цаг агаар
          {role === "herder" ? ", нүүж болох ойролцоох сумдыг" : ""} харна.</p>
        <p className="muted small">💡 «📍 Миний байршил» товчоор хамгийн ойр сумаа шууд олж болно.</p>
      </div>
    );

  const s = detail.soum;
  const recs = [];
  const seenRecIds = new Set();
  for (const r of detail.recommendations || []) {
    if (!r?.soum_id || seenRecIds.has(r.soum_id)) continue;
    seenRecIds.add(r.soum_id);
    recs.push(r);
  }

  return (
    <div className="panel-body">
      <div className="soum-head">
        <div>
          <h2>{s.soum_name}</h2>
          <div className="muted">{regionLabel(s.aimag_name)}</div>
        </div>
        {s.low_reliability === 1 && <span className="warn-chip" title="Ургамал маш сийрэг тул VCI найдвар багатай">Говь · найдвар бага</span>}
      </div>

      <div className="cards">
        <div className="card">
          <div className="card-label">Одоо · {fmtDate(s.date)}</div>
          <Badge cls={s.class_now} big />
          <div className="metric"><span>VCI</span><b>{s.vci == null ? "—" : Math.round(s.vci)}</b></div>
          <div className="metric"><span>30 хоногийн хур</span><b>{pct(s.p30_pct_of_normal)}</b></div>
          <div className="metric-hint">хэвийн хэмжээтэй харьцуулахад</div>
        </div>
        <div className="card highlight">
          <div className="card-label">Таамаг · {fmtDate(s.target_date)}</div>
          <Badge cls={s.pred_class} big />
          <div className="metric"><span>Хүнд ган</span><b>{pct((s.p_severe ?? 0) * 100)}</b></div>
          <div className="metric"><span>Дунд ган</span><b>{pct((s.p_moderate ?? 0) * 100)}</b></div>
          <div className="metric-hint">магадлал</div>
        </div>
      </div>

      <WeatherCard lat={s.center_lat} lon={s.center_lon} name={s.soum_name} />

      <h4>Ургамлын төлөв (VCI) — {s.year} он</h4>
      <VciChart history={detail.history} currentDoy={s.doy} />
      <p className="muted small">VCI 0–100: олон жилийн хамгийн муу үеэс хамгийн сайн үе хүртэлх байршил. 40-өөс доош бол ган.</p>

      {role === "herder" && (
        <>
          <div className="row-between">
            <h4>Нүүж болох ойролцоох {isCapital(s.aimag_name) ? "сум, дүүрэг" : "сумд"}</h4>
            <label className="radius">
              {radiusKm} км
              <input type="range" min="50" max="400" step="25" value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} />
            </label>
          </div>
          {recs.length === 0 ? (
            <p className="muted small">{radiusKm} км дотор эрсдэл нь энээс бага сум, дүүрэг олдсонгүй.</p>
          ) : (
            <ol className="recs">
              {recs.map((r) => (
                <li key={r.soum_id} onClick={() => onSelect(r.soum_id)}>
                  <div>
                    <b>{r.soum_name}</b> <span className="muted">· {regionShort(r.aimag_name)}</span>
                    <div className="small muted">{r.distance_km} км · эрсдэл {r.risk_pct}% · хур {pct(r.rain_pct_of_normal)}</div>
                  </div>
                  <div className="rec-right">
                    <Badge cls={r.pred_class} />
                    <span className="score" title="Нүүдлийн оноо (0–100)">{r.score}</span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      <ChatBox key={`${s.soum_id}-${s.year}-${s.doy}-${role}`} soum={s} role={role} radiusKm={radiusKm} />
      {role === "herder" && (
        <p className="disclaimer">⚠ Энэ нь шийдвэр гаргахад туслах мэдээлэл бөгөөд албан ёсны зөвшөөрөл, заавар биш.
          Отор нүүдэл хийхээс өмнө орон нутгийн засаг захиргаа, бэлчээрийн даацыг заавал тодруулна уу.</p>
      )}
    </div>
  );
}
