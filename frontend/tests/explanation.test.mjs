import { test } from "node:test";
import assert from "node:assert/strict";
import { riskObservationRows, toDroughtRecord, recordToDetail } from "../public/offline-core.js";

test("Risk explanations reflect the actual observed VCI/rain/soil/temperature, not prediction class", () => {
  const r = riskObservationRows({vci: 19.5, p30_pct_of_normal: 83, swvl1_z: -1.3, t2m_z: .4, pred_class: 0});
  assert.deepEqual(r.map(x => x.value), ["19.5/100", "83%", "-1.3 σ", "+0.4 σ"]);
  assert.deepEqual(r.map(x => x.context), ["Хүнд ган", "Дунджаас бага", "Дунджаас хуурай", "Дунджаас дулаан"]);
});

test("Missing, invalid, or null inputs are not treated as zero", () => {
  for (const input of [null, {}, {vci: -1, p30_pct_of_normal: -1, swvl1_z: NaN, t2m_z: Infinity}]) {
    assert.deepEqual(riskObservationRows(input).map(x => x.value), ["—", "—", "—", "—"]);
  }
});

test("VCI thresholds and genuine zero input are handled correctly", () => {
  for (const [vci, cls] of [[0,"Хүнд ган"],[19.99,"Хүнд ган"],[20,"Дунд ган"],[40,"Дунд ган"],[40.01,"Хэвийн"],[100,"Хэвийн"]]) {
    assert.equal(riskObservationRows({vci})[0].context, cls);
  }
  assert.equal(riskObservationRows({p30_pct_of_normal:0})[1].value,"0%");
});

test("Offline record yields the same explanation", () => {
  const soum = {vci:42, p30_pct_of_normal:120, swvl1_z:0, t2m_z:-1};
  assert.deepEqual(riskObservationRows(recordToDetail(toDroughtRecord({soum})).soum),riskObservationRows(soum));
});
