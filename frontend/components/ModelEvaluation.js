import report from "../lib/modelEvaluation.json";

const metrics = [
  ["accuracy", "Accuracy", "Нийт зөв ангилсан хувь"],
  ["macro_f1", "Macro-F1", "3 ангиллын дундаж F1"],
  ["severe_recall", "Хүнд гангийн Recall", "Бодит хүнд ганг илрүүлсэн хувь"],
  ["severe_precision", "Хүнд гангийн Precision", "Хүнд гэж таамагласнаас зөв байсан хувь"],
];
const classes = ["Хэвийн", "Дунд ган", "Хүнд ган"];
const percent = v => `${(v * 100).toFixed(1)}%`;
const showMetric = (key, v) => key === "macro_f1" ? v.toFixed(3) : percent(v);
function periodTitle(period) {
  return period.replace(/^Test /, "Тест · ").replace(/^Holdout /, "Тусдаа шалгалт · ");
}

function ResultTable({ evaluation: e }) {
  return (
    <div className="eval-period">
      <h4>{periodTitle(e.period)}</h4>
      <p className="eval-caption">{e.rows.toLocaleString("en-US")} сум–үеийн бичлэг</p>
      <table className="eval-table">
        <thead><tr><th scope="col">Үзүүлэлт</th><th scope="col">Сонгосон загвар</th><th scope="col">Baseline</th></tr></thead>
        <tbody>{metrics.map(([key, name, help]) => <tr key={key}>
          <th scope="row">{name}<small>{help}</small></th><td>{showMetric(key, e.model[key])}</td><td>{showMetric(key, e.baseline[key])}</td>
        </tr>)}</tbody>
      </table>
    </div>
  );
}
function ConfusionMatrix({ evaluation: e }) {
  return (
    <div className="eval-period">
      <h4>{periodTitle(e.period)}</h4>
      <table className="eval-table eval-matrix">
        <thead><tr><th scope="col">Бодит / Таамаг</th>{classes.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{e.matrix.map((row, i) => <tr key={i}>
          <th scope="row">{classes[i]}</th>{row.map((n, j) => <td key={j} className={i === j ? "eval-diagonal" : ""}>{n.toLocaleString("en-US")}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  );
}

export default function ModelEvaluation() {
  return (
    <details className="model-evaluation">
      <summary><span>Загварын үнэлгээ, туршилтын үр дүн</span><span className="explain-chevron" aria-hidden="true">▾</span></summary>
      <div className="eval-body">
        <p className="eval-lead"><b>Сонгосон загвар: {report.selectedModel}</b>{report.severeThreshold !== null && <> · Хүнд гангийн босго {percent(report.severeThreshold)}</>}</p>
        <p className="eval-caption">2001–2019: сургалт · 2020–2022: загварын сонголт (дараа нь сургалттай нэгтгэсэн) · 2023–2025: тест · 2026: тусдаа шалгалт.</p>
        <div className="eval-periods">{report.evaluations.map(e => <ResultTable key={e.period} evaluation={e}/>)}</div>
        <p className="eval-caption">Baseline: ойрын сарын ангилал ажиглалтын үеийнхтэй ижил байна гэж үзсэн энгийн таамаг. Macro-F1 болон хүнд гангийн Recall-ийг голчлон харьцуулсан. Accuracy өндөр байх нь хүнд ганг сайн илрүүлнэ гэсэн үг биш. Эдгээр нь өмнөх өгөгдлийн туршилтын үр дүн; шинэ таамгийн баталгаа биш.</p>
        <details className="eval-more">
          <summary>Ангиллын алдааны хүснэгт (Confusion matrix)</summary>
          <p className="eval-caption">Мөр: бодит ангилал · Багана: таамагласан ангилал · Ногоон нүд: зөв ангилсан бичлэг.</p>
          <div className="eval-periods">{report.evaluations.map(e => <ConfusionMatrix key={e.period} evaluation={e}/>)}</div>
        </details>
        <details className="eval-more">
          <summary>Random Forest / XGBoost загваруудын харьцуулалт</summary>
          <p className="eval-caption">{report.validationPeriod}. Эдгээр нь сонголтын үр дүн бөгөөд тестийн үр дүн биш.</p>
          <div className="eval-table-wrap">
            <table className="eval-table">
              <thead><tr><th scope="col">Загвар</th><th scope="col">Macro-F1</th><th scope="col">Recall (хүнд)</th><th scope="col">Precision (хүнд)</th><th scope="col">Accuracy</th></tr></thead>
              <tbody>{report.validation.map(m => <tr key={m.model}><th scope="row">{m.model}</th>{["macro_f1", "severe_recall", "severe_precision", "accuracy"].map(k => <td key={k}>{showMetric(k, m[k])}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>
        <p className="eval-caption">Эх сурвалж: <a href="https://github.com/aamii92/polaris-ai/blob/main/reports/metrics.md" target="_blank" rel="noreferrer">сургалтын тайлан (reports/metrics.md)</a>.</p>
      </div>
    </details>
  );
}
