"""python -m unittest tests/test_livestock.py — сүлжээгүй, хуурамч ҮСХ-ны хариугаар"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "backend"))
import update_livestock as ul  # noqa: E402

META = {"variables": [
    {"code": "Малын төрөл", "values": ["0", "1", "2", "3", "4", "5"], "valueTexts": ["Бүгд", "Адуу", "Үхэр", "Тэмээ", "Хонь", "Ямаа"]},
    {"code": "Бүс", "values": ["0", "4", "421", "42104", "4210451", "421", "2", "211", "21125"] + [f"9{i:04d}" for i in range(120)],
     "valueTexts": ["Улсын дүн", "Хангайн бүс", "Архангай", "Тариат", "1-р баг", "Архангай", "Зүүн бүс", "Хэнтий", "Бор-Өндөр"] + ["x"] * 120},
    {"code": "Он", "values": ["0", "1", "2"], "valueTexts": ["2025", "2024", "2023"]},
]}


def jsonstat(region_codes, types, values):
    return {"id": ["Бүс", "Он", "Малын төрөл"], "size": [len(region_codes), 1, len(types)],
            "dimension": {"Бүс": {"category": {"index": {c: i for i, c in enumerate(region_codes)}}},
                          "Он": {"category": {"index": {"0": 0}, "label": {"0": "2025"}}},
                          "Малын төрөл": {"category": {"index": {t: i for i, (t, _) in enumerate(types)},
                                                       "label": dict(types)}}},
            "value": values}


class T(unittest.TestCase):
    def test_vars_codes_year(self):
        region, year, others = ul.find_vars(META)
        self.assertEqual(region["code"], "Бүс")
        self.assertEqual(ul.pick_year(year), ("0", "2025"))
        self.assertEqual(ul.pick_year(year, 2023), ("2", "2023"))
        codes = ul.soum_codes(region)
        self.assertEqual(codes["42104"], {"soum": "Тариат", "aimag": "Архангай"})
        self.assertEqual(codes["21125"]["aimag"], "Хэнтий")
        self.assertNotIn("4210451", codes)  # баг биш

    def test_match_and_build(self):
        ours = [s for s in ul.load_soums() if s["soum_name"] in ("Тариат", "Бор-Өндөр")]
        nso = {"42104": {"soum": "Тариат", "aimag": "Архангай"}, "21125": {"soum": "Бор-Өндөр", "aimag": "Хэнтий"}}
        mapping, missing = ul.match(ours, nso)
        self.assertEqual(len(mapping), 2, missing)
        types = [("0", "Бүгд"), ("1", "Адуу"), ("2", "Үхэр"), ("3", "Тэмээ"), ("4", "Хонь"), ("5", "Ямаа")]
        js = jsonstat(["42104", "21125"], types, [100, 10, 20, 0, 50, 20, 200, 30, 10, 5, 100, 55])
        rows = ul.jsonstat_rows(js)
        self.assertEqual(rows[1]["Малын төрөл"], ("1", "Адуу"))
        counts = {}
        for r in rows:
            k = ul.TYPE_NAMES.get(r["Малын төрөл"][1].lower())
            if k:
                counts.setdefault(r["Бүс"][0], {})[k] = r["value"]
        soums = ul.build(ours, mapping, counts, {"42104": 7})
        tariat = next(v for k, v in soums.items() if v["nso_code"] == "42104")
        self.assertEqual(tariat["total"], 100)
        self.assertEqual(tariat["yak"], 7)
        self.assertEqual(tariat["sheep_units"], round(10 * 7 + 20 * 6 + 0 * 5 + 50 + 20 * 0.9))
        self.assertGreater(tariat["area_km2"], 1000)
        bor = next(v for v in soums.values() if v["nso_code"] == "21125")
        self.assertTrue(bor["settlement"])            # Бор-Өндөр 149 км² → суурин
        self.assertIsNone(bor["density"])
        self.assertIsNone(bor["density_pct"])
        self.assertFalse(tariat["settlement"])
        self.assertEqual(tariat["density_pct"], 0.5)  # ганцаараа эрэмбэлэгдсэн

    def test_scale(self):
        self.assertEqual(ul.detect_scale({"a": {"sheep": 30000.5, "goat": 25000}})[0], 1000)   # мянган толгой
        self.assertEqual(ul.detect_scale({"a": {"sheep": 30_000_000, "goat": 25_000_000}})[0], 1)
        ours = [{"soum_id": "X", "soum_name": "X", "aimag_name": "A", "area_km2": 100.0}]
        r = ul.build(ours, {"X": "1"}, {"1": {"sheep": 3.25, "goat": 1.5, "horse": 0.4, "cattle": 0.3, "camel": 0}}, {"1": 0.05}, 1000)["X"]
        self.assertEqual((r["sheep"], r["goat"], r["horse"], r["yak"], r["total"]), (3250, 1500, 400, 50, 5450))

    def test_area(self):
        total = sum(s["area_km2"] for s in ul.load_soums())
        self.assertTrue(1_450_000 < total < 1_700_000, total)  # Монгол ≈ 1.56 сая км²

    def test_backend_scoring(self):
        import importlib, livestock, recommend
        importlib.reload(livestock)
        data = {"year": 2025, "source": "test", "soums": {
            "A": {"total": 1000, "density": 50, "density_pct": 1.0},
            "B": {"total": 100, "density": 5, "density_pct": 0.0}}}
        tmp = ROOT / "tests" / "_ls.json"
        tmp.write_text(json.dumps(data), encoding="utf-8")
        livestock.PATH = tmp
        livestock._load.cache_clear()
        origin = {"soum_id": "O", "soum_name": "O", "center_lat": 47, "center_lon": 105, "p_severe": 0.5, "p_moderate": 0.2}
        base = {"center_lat": 47.1, "center_lon": 105.1, "p_severe": 0.1, "p_moderate": 0.1, "p30_pct_of_normal": 100}
        rows = [{**base, "soum_id": "A", "soum_name": "A"}, {**base, "soum_id": "B", "soum_name": "B"}]
        recs = recommend.recommend(origin, rows, 200)
        self.assertEqual(recs[0]["soum_id"], "B")              # бусад нь адил бол мал цөөн нь түрүүлнэ
        self.assertEqual(recs[0]["livestock_level"], "бага")
        self.assertEqual(recs[1]["livestock_level"], "их")
        self.assertEqual(recs[0]["score"] - recs[1]["score"], 20)
        tmp.unlink()
        livestock.PATH = tmp.with_name("missing.json")
        livestock._load.cache_clear()
        recs = recommend.recommend(origin, rows, 200)           # өгөгдөлгүй бол анхны томьёо
        self.assertEqual(recs[0]["score"], recs[1]["score"])
        self.assertIsNone(recs[0]["livestock_level"])


if __name__ == "__main__":
    unittest.main()
