// Ажиллуулах: cd frontend && node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeWeather, weatherView, toDroughtRecord, recordToDetail, droughtTiming,
  todayUB, addDays, pctText, numText, alertsForDay, fmtDateTimeMn,
} from "../public/offline-core.js";

const om = {
  latitude: 47.3, longitude: 110.6,
  current: { time: "2026-12-23T11:00", temperature_2m: -22.4, apparent_temperature: -29, relative_humidity_2m: 70, wind_speed_10m: 6, precipitation: 0, snowfall: 0, weather_code: 3 },
  daily: {
    time: Array.from({ length: 16 }, (_, i) => addDays("2026-12-23", i)),
    weather_code: Array(16).fill(71),
    temperature_2m_max: Array(16).fill(-15),
    temperature_2m_min: [-25, -31, -36, ...Array(13).fill(-20)],
    precipitation_sum: Array(16).fill(1), snowfall_sum: [0, 2, 0, ...Array(13).fill(0)],
    wind_speed_10m_max: [5, 16, 5, ...Array(13).fill(5)], wind_gusts_10m_max: [8, 17, 8, ...Array(13).fill(8)],
  },
};

test("Open-Meteo-г 16 хоногоор хадгалах бүтэц болгоно, сэрэмжлүүлэг тооцно", () => {
  const r = normalizeWeather(om, { soum_id: "MN2352", soum_name: "Бор-Өндөр", aimag_name: "Хэнтий" }, "2026-12-23T03:00:00Z");
  assert.equal(r.daily.length, 16);
  assert.equal(r.current.temperature_c, -22.4);
  assert.equal(r.soum_id, "MN2352");
  assert.equal(r.latitude, 47.3);
  const types = r.alerts.map((a) => a.date + ":" + a.level);
  assert.ok(types.includes("2026-12-24:1")); // цасан шуурга болж болзошгүй + хүйтний эрч
  assert.ok(types.includes("2026-12-25:2")); // −36 хүчтэй хүйтрэл
});

test("Хадгалсан цаг агаарт өнгөрсөн өдрийг өнөөдөр мэт харуулахгүй", () => {
  const r = normalizeWeather(om, { soum_id: "A" }, "2026-12-23T03:00:00Z");
  const v = weatherView(r, "2026-12-26");
  assert.equal(v.days[0].date, "2026-12-26");
  assert.equal(v.days.length, 13);
  assert.ok(v.alerts.every((a) => a.date >= "2026-12-26")); // өнгөрсөн сэрэмжлүүлэг үлдэхгүй
  assert.equal(v.fetchedToday, false);
  assert.equal(v.ageDays, 3);
  assert.equal(v.expired, false);
});

test("16 хоног өнгөрсөн бол хугацаа дууссан", () => {
  const r = normalizeWeather(om, { soum_id: "A" }, "2026-12-23T03:00:00Z");
  const v = weatherView(r, "2027-01-20");
  assert.equal(v.expired, true);
  assert.equal(v.days.length, 0);
  assert.equal(v.alerts.length, 0);
});

test("Эвдэрсэн цаг агаарын бичлэгийг аюулгүй зохицуулна", () => {
  assert.equal(weatherView(null).expired, true);
  assert.equal(weatherView({ soum_id: "x", daily: "bad" }).days.length, 0);
});

test("Гангийн бичлэг: байхгүй утга null хэвээр (0 биш)", () => {
  const rec = toDroughtRecord({ soum: { soum_id: "A", soum_name: "Тест", p_severe: 0, p_moderate: undefined, vci: null, extra: 5 }, history: [{ doy: 129 }] }, "2026-09-01T00:00:00Z");
  assert.equal(rec.p_severe, 0);
  assert.equal(rec.p_moderate, null);
  assert.equal(rec.vci, null);
  assert.equal(rec.extra, undefined); // зөвхөн баталгаатай талбарууд
  assert.deepEqual(rec.recommendations, []);
  const d = recordToDetail(rec);
  assert.equal(d.offline, true);
  assert.equal(d.soum.soum_name, "Тест");
  assert.equal(pctText(rec.p_moderate, 100), "—");
  assert.equal(pctText(rec.p_severe, 100), "0%");
  assert.equal(numText(undefined), "—");
});

test("Хуучин таамгийг одоогийн мэт харуулахгүй, ургалтын бус улирлыг мэдэгдэнэ", () => {
  const rec = { date: "2026-08-29", target_date: "2026-09-30" };
  const winter = droughtTiming(rec, "2026-12-23");
  assert.equal(winter.expired, true);
  assert.equal(winter.growing, false);
  assert.match(winter.note, /Ургалтын бус улирал/);
  const summer = droughtTiming({ date: "2026-06-10", target_date: "2026-07-12" }, "2026-07-20");
  assert.equal(summer.expired, true);
  assert.match(summer.note, /хугацаа/);
  const fresh = droughtTiming({ date: "2026-07-12", target_date: "2026-08-13" }, "2026-07-20");
  assert.equal(fresh.expired, false);
  assert.equal(fresh.note, null);
});

test("Огноо ба сэрэмжлүүлгийн дүрэм", () => {
  assert.equal(todayUB(new Date("2026-12-23T17:30:00Z")), "2026-12-24"); // УБ = UTC+8
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.match(fmtDateTimeMn("2026-12-23T03:05:00Z"), /2026 оны 12-р сарын 23, 11:05/);
  assert.equal(alertsForDay({ snow_cm: 3, gust_max_ms: 22, wind_max_ms: 10, min_c: -10, max_c: -2, precip_mm: 3 })[0].level, 2);
  assert.equal(alertsForDay({ snow_cm: null, gust_max_ms: null, wind_max_ms: null, min_c: null, max_c: null, precip_mm: null }).length, 0);
});
