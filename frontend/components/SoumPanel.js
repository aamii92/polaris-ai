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

/** Энгийн үгээр бичсэн товч дүгнэлт: юу болох, юу хийх вэ (малчин / тариаланч тус бүрд) */
const VERDICT = {
  herder: {
    2: ["🔴", "Бэлчээр маш муудах төлөвтэй", "хүнд ган болох магадлал өндөр байна. Өвс тэжээлээ одооноос бэлдэж, доорх эрсдэл багатай ойролцоох нутгийг харна уу."],
    1: ["🟡", "Бэлчээр сийрэгжиж болзошгүй", "дунд зэргийн ган болж болзошгүй. Бэлчээрээ ээлжлэн ашиглаж, ус, өвс тэжээлийн нөөцөө шалгаарай."],
    0: ["🟢", "Бэлчээр хэвийн байх төлөвтэй", "гангийн эрсдэл бага байна. Онцгой арга хэмжээ шаардлагагүй, бэлчээрээ хэвийн ашиглана уу."],
  },
  farmer: {
    2: ["🔴", "Ургацад эрсдэлтэй", "хүнд ган болох магадлал өндөр байна. Усалгааг эрт өглөө эсвэл орой хийж, хөрсний чийгээ хадгалах арга хэмжээ аваарай."],
    1: ["🟡", "Хөрсний чийгийг анхаарах", "дунд зэргийн ган болж болзошгүй. Хөрсний чийгийг ажиглаж, усалгаагаа урьдчилан төлөвлөөрэй."],
    0: ["🟢", "Ургамал өсөхөд таатай", "гангийн эрсдэл бага байна. Ургамлын өсөлтөд таатай нөхцөл хүлээгдэж байна."],
  },
};

/** Нээгддэг/хаагддаг хэсэг — самбарыг богино байлгана */
function Section({ title, defaultOpen = false, extra, children }) {
  return (
    <details className="sec" open={defaultOpen}>
      <summary>
        <span className="sec-title">{title}</span>
        {extra ? <span className="sec-extra" onClick={(e) => e.preventDefault()}>{extra}</span> : null}
        <span className="sec-arrow" aria-hidden="true">▾</span>
      </summary>
      <div className="sec-body">{children}</div>
    </details>
  );
}

function Verdict({ s, role }) {
  const v = VERDICT[role]?.[s.pred_class];
  if (!v) return null;
  const c = classInfo(s.pred_class);
  const sev = s.p_severe == null ? "—" : pct(s.p_severe * 100);
  const today = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Ulaanbaatar", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date());
  const historical = s.target_date && s.target_date < today;
  return (
    <div className="verdict" style={{ background: c.soft, borderColor: c.color }}>
      <div className="verdict-head" style={{ color: c.color }}><span aria-hidden="true">{v[0]}</span>{historical ? `Түүхэн таамаг · ${c.name}` : v[1]}</div>
      <p>
        {historical ? `${s.target_date}-нд ${c.name.toLowerCase()} байхаар таамагласан. Энэ нь өнөөгийн нөхцөл биш.` : `${s.target_date || fmtDate(s.target_date)} гэхэд ${s.soum_name} ${isCapital(s.aimag_name) ? "дүүрэгт" : "суманд"} ${v[2]}`}
      </p>
      <div className="verdict-meta" title={`${s.year} оны ${fmtDate(s.date)}-ний хиймэл дагуулын ажиглалтад суурилсан`}>
        Хүнд гангийн магадлал {sev}{s.low_reliability === 1 ? " · говь тул найдвар бага" : ""}
      </div>
    </div>
  );
}

export default function SoumPanel({ detail, loading, role, radiusKm, recommendationsLoading, setRadiusKm, onSelect, homeId, onToggleHome, onOpenNotifications }) {
  if (loading && !detail) return <div className="panel-empty">Ачаалж байна…</div>;
  if (!detail)
    return (
      <div className="panel-empty">
        <span className="empty-pin" aria-hidden="true">⌖</span>
        <h3>Нутгийн мэдээлэл</h3>
        <p className="muted">Дээрх хайлтаар эсвэл газрын зураг дээрх сум, дүүрэг дээр дарж ган гачгийн эрсдэл, сонгосон үеийн таамаг, өнөөдрийн цаг агаар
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
        <div className="head-right">
          {onToggleHome && (
            <button type="button" className={"home-btn" + (homeId === s.soum_id ? " on" : "")} onClick={() => onToggleHome(s)}
              title={homeId === s.soum_id ? "Дарж хасах" : "Дараа нээхэд энэ сум шууд гарна"}>
              {homeId === s.soum_id ? "★ Миний нутаг" : <>☆ <span className="lbl-long">Миний нутаг болгох</span><span className="lbl-short">Нутгаа болгох</span></>}
            </button>
          )}
          {s.low_reliability === 1 && <span className="warn-chip" title="Ургамал маш сийрэг тул VCI найдвар багатай">Говь · найдвар бага</span>}
        </div>
      </div>

      <Verdict s={s} role={role} />

      <div className="cards">
        <div className="card">
          <div className="card-label" title="Сонгосон өдрийн хиймэл дагуулын ажиглалт">Ажиглалт · {s.date || "—"}</div>
          <Badge cls={s.class_now} big />
          <div className="metric" title="VCI — 0 бол түүхэн хамгийн муу, 100 бол хамгийн сайн. 40-өөс доош бол ган."><span>Бэлчээрийн төлөв</span><b>{s.vci == null ? "—" : `${Math.round(s.vci)}/100`}</b></div>
          <div className="metric" title="Сүүлийн 30 хоногийн хур тунадас, олон жилийн дундажтай харьцуулахад"><span>Хур тунадас</span><b>{pct(s.p30_pct_of_normal)}</b></div>
        </div>
        <div className="card highlight">
          <div className="card-label" title="Машин сургалтын загварын ~1 сарын дараах таамаг">Таамаг · {s.target_date || "—"}</div>
          <Badge cls={s.pred_class} big />
          <div className="metric" title="Хүнд ган болох магадлал"><span>Хүнд ган</span><b>{s.p_severe == null ? "—" : pct(s.p_severe * 100)}</b></div>
          <div className="metric" title="Дунд ган болох магадлал"><span>Дунд ган</span><b>{s.p_moderate == null ? "—" : pct(s.p_moderate * 100)}</b></div>
        </div>
      </div>

      <Section title="🌤 Цаг агаар ба сэрэмжлүүлэг" defaultOpen>
        <WeatherCard lat={s.center_lat} lon={s.center_lon} name={s.soum_name} hideTitle />
      </Section>

      <button type="button" className="panel-notify" onClick={onOpenNotifications}>
        <span className="bell-icon" aria-hidden="true" /> Мэдэгдлийн тохиргоо <span aria-hidden="true">›</span>
      </button>

      <Section title={`📈 Бэлчээрийн төлөвийн явц · ${s.year}`}>
        <VciChart history={detail.history} currentDoy={s.doy} />
      </Section>

      {role === "herder" && (
        <Section
          title={`🐑 Нүүж болох ойролцоох ${isCapital(s.aimag_name) ? "сум, дүүрэг" : "сумд"}`}
          defaultOpen
          extra={
            <label className="radius" title="Хайх радиус">
              {radiusKm} км
              <input type="range" min="50" max="400" step="25" value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} />
            </label>
          }
        >
          {recommendationsLoading ? (
            <p className="muted small" role="status">Ойролцоох нутгийг тооцоолж байна…</p>
          ) : recs.length === 0 ? (
            <p className="muted small">{radiusKm} км дотор эрсдэл нь энээс бага сум, дүүрэг олдсонгүй.</p>
          ) : (
            <ol className="recs">
              {recs.map((r) => (
                <li key={r.soum_id} onClick={() => onSelect(r.soum_id)}
                  title={`Хур тунадас хэвийн хэмжээний ${pct(r.rain_pct_of_normal)}`}>
                  <div className="rec-main">
                    <b>{r.soum_name}</b>
                    <div className="small muted">{regionShort(r.aimag_name)} · {r.distance_km} км · эрсдэл {r.risk_pct}%</div>
                  </div>
                  <div className="rec-right">
                    <Badge cls={r.pred_class} />
                    <span className="score" title="Нүүдлийн оноо (0–100): эрсдэл бага, хур тунадас их, зай ойр байх тусам өндөр">{r.score}<small> оноо</small></span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}

      <Section title={`💬 Энэ ${isCapital(s.aimag_name) ? "дүүргийн" : "сумын"} талаар Polaris AI-аас асуух`}>
        <ChatBox key={`${s.soum_id}-${s.year}-${s.doy}-${role}`} soum={s} role={role} radiusKm={radiusKm} compactHead />
      </Section>
      {role === "herder" && (
        <p className="disclaimer">⚠ Шийдвэр гаргахад туслах мэдээлэл. Отор нүүдлээс өмнө засаг захиргаа, бэлчээрийн даацыг тодруулна уу.</p>
      )}
    </div>
  );
}
