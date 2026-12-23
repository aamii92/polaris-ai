import { test } from "node:test";
import assert from "node:assert/strict";
import { farmerMetrics, irrigationVolume, parseFarmPlan, toDroughtRecord, recordToDetail } from "../public/offline-core.js";

test("Тариалангийн үзүүлэлтүүд бодит утга, хэмжих нэгжээ хадгална", () => {
  const m = farmerMetrics({p30_pct_of_normal: 0, p90_pct_of_normal: 150, swvl1_z: -1.25, t2m_z: 0.8});
  assert.deepEqual(m.map(x => x.value), ["0%", "150%", "-1.25 σ", "+0.8 σ"]);
  assert.deepEqual(m.map(x => x.context), ["Дунджаас бага", "Дунджаас их", "Дунджаас хуурай", "Дунджаас дулаан"]);
});
test("Байхгүй/буруу мэдээллийг 0 мэт харуулахгүй", () => {
  assert.deepEqual(farmerMetrics({p30_pct_of_normal:null,p90_pct_of_normal:-1,swvl1_z:NaN,t2m_z:Infinity}).map(x => x.value), ["—","—","—","—"]);
  assert.equal(farmerMetrics({swvl1_z:0})[2].value,"0 σ");
});
test("Offline хадгалсан өгөгдөлтэй ижил үзүүлэлт гарна", () => {
  const soum = {soum_id:"A", p30_pct_of_normal:70, p90_pct_of_normal:104, swvl1_z:-0.4, t2m_z:1};
  assert.deepEqual(farmerMetrics(recordToDetail(toDroughtRecord({soum})).soum),farmerMetrics(soum));
});
test("Усны эзлэхүүн = талбай × гүн × 10", () => {
  assert.equal(irrigationVolume(1,1),10);
  assert.equal(irrigationVolume("2.5","12"),300);
  assert.equal(irrigationVolume("1","0"),0);
});
test("Хоосон, буруу, сөрөг ба хэт их утга хүлээж авахгүй", () => {
  for (const [area,depth] of [["",2],[1,""],[0,1],[-1,3],[1,-3],[1,"x"],[1,null],[Infinity,1],[1e308,1e308],[true,1]]) {
    assert.equal(irrigationVolume(area,depth),null);
  }
});
test("Зөвхөн хүчинтэй хадгалсан төлөвлөгөөг сэргээнэ", () => {
  const plan = {crop:"Төмс",area:"2.5",depth:"12"};
  assert.deepEqual(parseFarmPlan(JSON.stringify(plan)),plan);
  assert.equal(parseFarmPlan("not json"),null);
  assert.equal(parseFarmPlan(JSON.stringify({...plan,depth:"-1"})),null);
  assert.equal(parseFarmPlan(JSON.stringify({...plan,crop:"?"})),null);
});
