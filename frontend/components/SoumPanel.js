"use client";
import { classInfo, fmtDate, miniMarkdown, pct } from "../lib/format";
import VciChart from "./VciChart";

function Badge({ cls, big }) {
  const c = classInfo(cls);
  return (
    <span className={"badge" + (big ? " big" : "")} style={{ background: c.soft, color: c.color, borderColor: c.color }}>
      {c.name}
    </span>
  );
}

export default function SoumPanel({ detail, loading, role, radiusKm, setRadiusKm, advice, adviceLoading, onAdvice, onSelect }) {
  if (loading && !detail) return <div className="panel-empty">Ачаалж байна…</div>;
  if (!detail)
    return (
      <div className="panel-empty">
        <h3>Сумаа сонгоно уу</h3>
        <p className="muted">Газрын зураг дээрх сум дээр дарж ган гачгийн эрсдэл, ирэх сарын таамаг
          {role === "herder" ? ", нүүж болох ойролцоох сумдыг" : ""} харна.</p>
      </div>
    );

  const s = detail.soum;
  const recs = detail.recommendations || [];

  return (
    <div className="panel-body">
      <div className="soum-head">
        <div>
          <h2>{s.soum_name}</h2>
          <div className="muted">{s.aimag_name} аймаг</div>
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

      <h4>Ургамлын төлөв (VCI) — {s.year} он</h4>
      <VciChart history={detail.history} currentDoy={s.doy} />
      <p className="muted small">VCI 0–100: олон жилийн хамгийн муу үеэс хамгийн сайн үе хүртэлх байршил. 40-өөс доош бол ган.</p>

      {role === "herder" && (
        <>
          <div className="row-between">
            <h4>Нүүж болох ойролцоох сумд</h4>
            <label className="radius">
              {radiusKm} км
              <input type="range" min="50" max="400" step="25" value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} />
            </label>
          </div>
          {recs.length === 0 ? (
            <p className="muted small">{radiusKm} км дотор эрсдэл нь энэ сумаас бага сум олдсонгүй.</p>
          ) : (
            <ol className="recs">
              {recs.map((r) => (
                <li key={r.soum_id} onClick={() => onSelect(r.soum_id)}>
                  <div>
                    <b>{r.soum_name}</b> <span className="muted">· {r.aimag_name}</span>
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

      <div className="advice">
        <button className="primary" onClick={onAdvice} disabled={adviceLoading}>
          {adviceLoading ? "Зөвлөгөө бэлдэж байна…" : `✨ ${role === "herder" ? "Малчинд" : "Тариаланчид"} зориулсан зөвлөгөө`}
        </button>
        {advice && (
          <div className="advice-box">
            <div dangerouslySetInnerHTML={{ __html: miniMarkdown(advice.text) }} />
            <div className="advice-meta">
              <span className={advice.check?.ok ? "ok" : "bad"}>
                {advice.check?.ok ? "✓ Бүх тоо загварын өгөгдөлтэй таарсан" : "⚠ Тоо таараагүй"}
              </span>
              <span>{advice.source === "gemini" ? "Gemini AI" : "Загварт суурилсан текст"}</span>
            </div>
          </div>
        )}
        {role === "herder" && <p className="disclaimer">⚠ {advice?.disclaimer ||
          "Энэ нь шийдвэр гаргахад туслах мэдээлэл бөгөөд албан ёсны зөвшөөрөл, заавар биш. Отор нүүдэл хийхээс өмнө орон нутгийн засаг захиргаа, бэлчээрийн даацыг заавал тодруулна уу."}</p>}
      </div>
    </div>
  );
}
