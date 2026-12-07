import { classInfo, fmtDate } from "../lib/format";

/** Тухайн оны VCI-ийн явц: 20 ба 40-ийн босго шугамтай энгийн SVG график */
export default function VciChart({ history, currentDoy }) {
  const pts = (history || []).filter((h) => h.vci !== null && h.vci !== undefined);
  if (pts.length < 2) return <p className="muted small">Энэ оны түүх хангалтгүй байна.</p>;

  const W = 320, H = 140, L = 30, R = 8, T = 10, B = 24;
  const doys = pts.map((p) => p.doy);
  const x0 = Math.min(...doys), x1 = Math.max(...doys);
  const x = (d) => L + ((d - x0) / Math.max(x1 - x0, 1)) * (W - L - R);
  const y = (v) => T + (1 - v / 100) * (H - T - B);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.doy).toFixed(1)},${y(p.vci).toFixed(1)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="VCI-ийн явц">
      <rect x={L} y={y(20)} width={W - L - R} height={y(0) - y(20)} fill={classInfo(2).soft} />
      <rect x={L} y={y(40)} width={W - L - R} height={y(20) - y(40)} fill={classInfo(1).soft} />
      {[0, 20, 40, 100].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#d7dbe0" strokeWidth="0.8" />
          <text x={L - 5} y={y(v) + 3} textAnchor="end" className="axis">{v}</text>
        </g>
      ))}
      <path d={path} fill="none" stroke="#1f2937" strokeWidth="2" />
      {pts.map((p) => (
        <circle
          key={p.doy}
          cx={x(p.doy)}
          cy={y(p.vci)}
          r={p.doy === currentDoy ? 5 : 3}
          fill={classInfo(p.class_now).color}
          stroke="#fff"
          strokeWidth="1.2"
        >
          <title>{`${fmtDate(p.date)}: VCI ${Math.round(p.vci)}`}</title>
        </circle>
      ))}
      <text x={L} y={H - 6} className="axis">{fmtDate(pts[0].date)}</text>
      <text x={W - R} y={H - 6} textAnchor="end" className="axis">{fmtDate(pts[pts.length - 1].date)}</text>
    </svg>
  );
}
