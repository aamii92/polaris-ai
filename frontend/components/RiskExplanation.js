import { riskObservationRows, RISK_EXPLANATION_NOTE, classOf } from "../lib/offlineDb";

export default function RiskExplanation({ soum }) {
  const rows = riskObservationRows(soum);
  const cls = classOf(soum.pred_class);
  return (
    <details className="risk-explanation">
      <summary><span className="explain-info" aria-hidden="true">i</span><span>Яагаад ийм эрсдэлтэй байна вэ?</span><span className="explain-chevron" aria-hidden="true">▾</span></summary>
      <div className="explain-body">
        <p><b>Таамаг: {cls.name}</b> · {soum.target_date || "Огноо алга"}</p>
        <p className="explain-muted">Таамагт ашигласан ажиглалтын зарим үзүүлэлт · {soum.date || "Огноо алга"}</p>
        <dl className="explain-factors">
          {rows.map(row => <div key={row.key}>
            <dt>{row.label}</dt><dd><b>{row.value}</b><span>{row.context}</span></dd>
          </div>)}
        </dl>
        {soum.low_reliability === 1 && <p className="explain-muted">Энэ бүсэд ургамал сийрэг тул VCI-ийн найдвар бага.</p>}
        <p className="explain-muted">Хур тунадас: дундаж = 100%. σ: дунджаас зөрсөн стандарт хазайлт.</p>
        <p className="explain-muted">{RISK_EXPLANATION_NOTE}</p>
      </div>
    </details>
  );
}
