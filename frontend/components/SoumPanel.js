"use client";
import { classInfo, fmtDate, pct, regionLabel, regionShort, isCapital } from "../lib/format";
import VciChart from "./VciChart";
import ChatBox from "./ChatBox";
import WeatherCard from "./WeatherCard";
import FarmerInsights, { FieldPlanner } from "./FarmerInsights";
import RiskExplanation from "./RiskExplanation";
import { droughtTiming, fmtDateTimeMn, MAX_SAVED } from "../lib/offlineDb";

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

const LIVESTOCK = [["sheep", "🐑", "Хонь"], ["goat", "🐐", "Ямаа"], ["horse", "🐴", "Адуу"], ["cattle", "🐄", "Үхэр"], ["camel", "🐫", "Тэмээ"]];
const nfmt = (v) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("mn-MN").replace(/,/g, " "));
const LOAD_COLOR = { бага: "#2f9e5b", дунд: "#b7791f", их: "#d1433f" };

/** Сумын малын тоо (ҮСХ-ны жил бүрийн тооллого) ба бэлчээрийн ачаалал */
function LivestockCard({ ls }) {
  if (!ls) return <p className="muted small">Энэ сумын малын тооны мэдээлэл алга.</p>;
  return (
    <div className="ls">
      <div className="ls-grid">
        {LIVESTOCK.map(([k, ic, name]) => (
          <div key={k} className="ls-item">
            <span className="ls-ic" aria-hidden="true">{ic}</span>
            <b>{nfmt(ls[k])}</b>
            <span>{name}</span>
          </div>
        ))}
      </div>
      {ls.yak ? <div className="ls-yak">Үүнээс сарлаг: <b>{nfmt(ls.yak)}</b> (үхэрт багтсан)</div> : null}
      <div className="ls-sum">
        <span>Нийт <b>{nfmt(ls.total)}</b> толгой</span>
        {ls.settlement && (
          <span className="muted">Аймгийн төв / хот суурин тул бэлчээрийн ачааллыг тооцоогүй — мал нь ойр орчмын сумдад бэлчдэг.</span>
        )}
        {ls.density != null && (
          <span title="Хонин толгойд шилжүүлсэн малын тоог сумын талбайд хуваасан. Бага байх тусам бэлчээрийн ачаалал бага.">
            Бэлчээрийн ачаалал: <b style={{ color: LOAD_COLOR[ls.level] }}>{ls.level}</b> · {nfmt(Math.round(ls.density))} хонин толгой/км²
          </span>
        )}
      </div>
      <div className="ls-src">ҮСХ, {ls.year} оны жилийн эцсийн тооллого · зуны отор нүүдлийг тусгаагүй</div>
    </div>
  );
}

/** Интернэтгүй үед харахаар хадгалах / шинэчлэх / устгах */
function OfflineControls({ s, saved, busy, msg, onSave, onDelete }) {
  if (!onSave) return null;
  return (
    <div className={"offline-ctl" + (saved ? " on" : "")}>
      {saved ? (
        <>
          <div className="offline-ctl-text">
            <b>✓ Offline хадгалсан</b>
            <span>Шинэчилсэн: {fmtDateTimeMn(saved.updated_at)}</span>
          </div>
          <div className="offline-ctl-btns">
            <button type="button" onClick={() => onSave(s)} disabled={busy}>{busy ? "…" : "🔄 Шинэчлэх"}</button>
            <button type="button" className="danger" onClick={() => onDelete(s)} disabled={busy}>🗑 Устгах</button>
          </div>
        </>
      ) : (
        <>
          <button type="button" className="offline-save" onClick={() => onSave(s)} disabled={busy}>
            {busy ? "Хадгалж байна…" : "📥 Интернэтгүй үед харахаар хадгалах"}
          </button>
          <span className="offline-ctl-hint">Хамгийн сүүлийн таамаг, цаг агаар, зөвлөмж хадгалагдана · {MAX_SAVED} хүртэл сум</span>
        </>
      )}
      {msg && <div className={"offline-msg" + (msg.ok ? " ok" : " err")}>{msg.text}</div>}
    </div>
  );
}

export default function SoumPanel({ detail, loading, role, radiusKm, recommendationsLoading, setRadiusKm, onSelect, homeId, onToggleHome, onOpenNotifications,
  savedOffline, offlineBusy, offlineMsg, onSaveOffline, onDeleteOffline }) {
  if (loading && !detail) return <div className="panel-empty">Ачаалж байна…</div>;
  if (!detail)
    return (
      <div className="panel-empty">
        <span className="empty-pin" aria-hidden="true">⌖</span>
        <h3>{role === "farmer" ? "Тариалангийн нутгаа сонгоно уу" : "Нутгийн мэдээлэл"}</h3>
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

      {detail.offline && (
        <div className="offline-banner">
          <b>📴 Интернэт холболтгүй байна. Өмнө хадгалсан мэдээллийг харуулж байна.</b>
          <span>Хамгийн сүүлд шинэчилсэн: {fmtDateTimeMn(detail.fetched_at)}</span>
          <span>Шинэ таамаглал авахад интернэт шаардлагатай.</span>
        </div>
      )}
      {(() => {
        const t = droughtTiming(s);
        return t.note ? <div className="timing-note">ⓘ {t.note}</div> : null;
      })()}

      <OfflineControls s={s} saved={savedOffline} busy={offlineBusy} msg={offlineMsg} onSave={onSaveOffline} onDelete={onDeleteOffline} />

      {role === "farmer" ? <FarmerInsights soum={s} /> : <>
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

      <RiskExplanation key={`${s.soum_id}-${s.date}`} soum={s} />
      </>}

      {role === "herder" && (
        <Section title={`🐄 Малын тоо${detail.livestock?.year ? ` · ${detail.livestock.year}` : ""}`} defaultOpen={role === "herder"}>
          <LivestockCard ls={detail.livestock} />
        </Section>
      )}

      <Section title="🌤 Цаг агаар ба сэрэмжлүүлэг" defaultOpen>
        <WeatherCard soumId={s.soum_id} aimag={s.aimag_name} lat={s.center_lat} lon={s.center_lon} name={s.soum_name} hideTitle />
      </Section>

      {role === "farmer" && (
        <Section title="Усалгааны тооцоолуур" defaultOpen>
          <FieldPlanner key={s.soum_id} soumId={s.soum_id} />
        </Section>
      )}

      <button type="button" className="panel-notify" onClick={onOpenNotifications}>
        <span className="bell-icon" aria-hidden="true" /> Мэдэгдлийн тохиргоо <span aria-hidden="true">›</span>
      </button>

      <Section title={`📈 ${role === "farmer" ? "Ургамлын төлөвийн явц" : "Бэлчээрийн төлөвийн явц"} · ${s.year}`}>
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
                  title={`Хур тунадас хэвийн хэмжээний ${pct(r.rain_pct_of_normal)}${r.livestock_per_km2 != null ? ` · бэлчээрийн ачаалал ${r.livestock_per_km2} хонин толгой/км²` : ""}`}>
                  <div className="rec-main">
                    <b>{r.soum_name}</b>
                    <div className="small muted">{regionShort(r.aimag_name)} · {r.distance_km} км · эрсдэл {r.risk_pct}%</div>
                    {r.livestock_level && (
                      <div className="small rec-ls" title={`Бэлчээрийн ачаалал: ${r.livestock_per_km2} хонин толгой/км² (ҮСХ-ны тооллого)`}>
                        🐑 Мал: <b style={{ color: LOAD_COLOR[r.livestock_level] }}>{r.livestock_level === "бага" ? "цөөн" : r.livestock_level === "их" ? "олон" : "дунд"}</b>
                      </div>
                    )}
                  </div>
                  <div className="rec-right">
                    <Badge cls={r.pred_class} />
                    <span className="score" title="Нүүдлийн оноо (0–100): эрсдэл бага, хур тунадас их, зай ойр, мал цөөн байх тусам өндөр">{r.score}<small> оноо</small></span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}

      {!detail.offline && <Section title={`💬 Энэ ${isCapital(s.aimag_name) ? "дүүргийн" : "сумын"} талаар Polaris AI-аас асуух`}>
        <ChatBox key={`${s.soum_id}-${s.year}-${s.doy}-${role}`} soum={s} role={role} radiusKm={radiusKm} compactHead />
      </Section>}
      {role === "herder" && (
        <p className="disclaimer">⚠ Шийдвэр гаргахад туслах мэдээлэл. Отор нүүдлээс өмнө засаг захиргаа, бэлчээрийн даацыг тодруулна уу.</p>
      )}
    </div>
  );
}
