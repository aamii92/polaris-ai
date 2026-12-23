"""
Сум бүрийн малын тоог ҮСХ-ны нээлттэй API-аас (data.1212.mn, PxWeb) татаж backend/livestock.json үүсгэнэ.
Жил бүрийн 12-р сарын тооллогын дараа дахин ажиллуулна. Зөвхөн Python-ий стандарт сан.

  python scripts/update_livestock.py               # хамгийн сүүлийн он
  python scripts/update_livestock.py --year 2025   # тодорхой он
  python scripts/update_livestock.py --check       # юу татахыг л харуулна (файл бичихгүй)

Хүснэгтүүд (Мал аж ахуй):
  DT_NSO_1001_021V1 — МАЛЫН ТОО, малын төрөл, баг, хороо, жилээр (адуу, үхэр, тэмээ, хонь, ямаа)
  DT_NSO_1001_052V2 — САРЛАГИЙН ТОО, баг, хороо, жилээр (сарлаг нь "үхэр"-т багтдаг)
Сумын хил, талбай: frontend/public/soums.geojson (339 сум, дүүрэг).
Эх сурвалж: Үндэсний статистикийн хороо, www.1212.mn
"""
import argparse
import json
import math
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEOJSON = ROOT / "frontend" / "public" / "soums.geojson"
OUT = ROOT / "backend" / "livestock.json"
BASE = "https://data.1212.mn/api/v1/mn/NSO/Industry, service/Livestock/"
TABLE_MAIN = "DT_NSO_1001_021V1.px"
TABLE_YAK = "DT_NSO_1001_052V2.px"
SHEEP_UNITS = {"camel": 5, "horse": 7, "cattle": 6, "sheep": 1, "goat": 0.9}
# Аймгийн төв, хот суурин: хил нь зөвхөн хотын жижиг нутаг тул бүртгэлтэй мал нь ойр орчмын сумдад бэлчдэг →
# нягтшилыг тооцохгүй (жишээ нь Зуунмод 18 км², Мөрөн 102 км², Хэрлэн 286 км²)
SETTLEMENT_MAX_KM2 = 300
TYPE_NAMES = {"адуу": "horse", "үхэр": "cattle", "тэмээ": "camel", "хонь": "sheep", "ямаа": "goat"}

# ҮСХ болон хилийн өгөгдлийн нэр зөрвөл энд нэмнэ: (аймаг, ҮСХ-ны сумын нэр) → манай сумын нэр
ALIASES = {
    ("Увс", "Өмнөговь"): "Өмнөгөвь",   # хилийн өгөгдөлд "Өмнөгөвь" гэж бичигдсэн
}


# ---------------- HTTP ----------------
def _url(table=""):
    return urllib.parse.quote(BASE + table, safe=":/")


def _ssl_context():
    """SSL гэрчилгээг үйлдлийн системийн сангаар шалгана (Windows дээр data.1212.mn-ийн
    дунд шатны гэрчилгээг Python өөрөө олдоггүй). Шалгалтыг хэзээ ч унтраахгүй."""
    try:
        import truststore                      # pip install truststore — Windows/macOS-ийн гэрчилгээний сан
        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except ImportError:
        pass
    try:
        import certifi                         # pip install certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


SSL_CTX = _ssl_context()


def http_json(url, body=None, tries=4):
    data = None if body is None else json.dumps(body).encode()
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, method="POST" if data else "GET",
                                         headers={"Content-Type": "application/json", "User-Agent": "polaris-ai"})
            with urllib.request.urlopen(req, timeout=90, context=SSL_CTX) as r:
                return json.loads(r.read().decode("utf-8-sig"))
        except urllib.error.URLError as e:
            if isinstance(getattr(e, "reason", None), ssl.SSLCertVerificationError):
                raise SystemExit("SSL гэрчилгээ баталгаажсангүй. Эхлээд ингэж суулгана уу:\n"
                                 "    pip install truststore\nдараа нь скриптээ дахин ажиллуулна.")
            if i == tries - 1:
                raise SystemExit(f"ҮСХ-ны API-тай холбогдож чадсангүй ({url}): {e}")
            time.sleep(3 * (i + 1))
        except (urllib.error.HTTPError, TimeoutError) as e:
            # ҮСХ-ны сервер заримдаа 500 буцаадаг — түр хүлээгээд дахин оролдоно
            if i == tries - 1:
                raise SystemExit(f"ҮСХ-ны API-тай холбогдож чадсангүй ({url}): {e}")
            time.sleep(3 * (i + 1))


# ---------------- PxWeb / JSON-stat2 ----------------
def find_vars(meta):
    """Бүс (сум), он, бусад (малын төрөл) хувьсагчийг олно"""
    region = year = None
    others = []
    for v in meta["variables"]:
        texts = v.get("valueTexts", [])
        if texts and all(re.fullmatch(r"\d{4}", t.strip()) for t in texts):
            year = v
        elif any(len(str(c)) == 5 for c in v["values"]) and len(v["values"]) > 100:
            region = v
        else:
            others.append(v)
    if not region or not year:
        raise SystemExit("Хүснэгтийн бүтэц өөрчлөгдсөн байна (бүс эсвэл он олдсонгүй).")
    return region, year, others


def soum_codes(region):
    """5 оронтой код = сум/дүүрэг, эхний 3 орон = аймаг/нийслэл"""
    names = dict(zip(region["values"], region["valueTexts"]))
    out = {}
    for code, name in names.items():
        c = str(code)
        if len(c) == 5 and c[:3] in names:
            out[c] = {"soum": name.strip(), "aimag": names[c[:3]].strip()}
    return out


def pick_year(year_var, wanted=None):
    pairs = list(zip(year_var["values"], [t.strip() for t in year_var["valueTexts"]]))
    if wanted:
        for code, txt in pairs:
            if txt == str(wanted):
                return code, txt
        raise SystemExit(f"{wanted} оны өгөгдөл энэ хүснэгтэд алга. Боломжтой: {pairs[0][1]}–{pairs[-1][1]}")
    return max(pairs, key=lambda p: int(p[1]))


def fetch_table(table, codes, year_code, region, year_var, others, first_only=False):
    """first_only=True бол бусад хувьсагчийн зөвхөн эхний утгыг (ихэвчлэн "Бүгд") авна"""
    query = [
        {"code": region["code"], "selection": {"filter": "item", "values": list(codes)}},
        {"code": year_var["code"], "selection": {"filter": "item", "values": [year_code]}},
    ] + [{"code": o["code"], "selection": {"filter": "item", "values": o["values"][:1] if first_only else o["values"]}}
         for o in others]
    return http_json(_url(table), {"query": query, "response": {"format": "json-stat2"}})


def jsonstat_rows(js):
    """JSON-stat2 → [{dim_id: category_label/code, ..., "value": v}]"""
    ids, sizes = js["id"], js["size"]
    cats = []
    for d in ids:
        cat = js["dimension"][d]["category"]
        idx = cat["index"]
        order = sorted(idx, key=idx.get) if isinstance(idx, dict) else list(idx)
        labels = cat.get("label", {})
        cats.append([(c, labels.get(c, c)) for c in order])
    values = js["value"]
    get = (lambda i: values.get(str(i))) if isinstance(values, dict) else (lambda i: values[i])
    rows, total = [], math.prod(sizes)
    for i in range(total):
        rem, coord = i, []
        for s in reversed(sizes):
            coord.append(rem % s)
            rem //= s
        coord.reverse()
        row = {"value": get(i)}
        for d, k, c in zip(ids, coord, cats):
            row[d] = c[k]
        rows.append(row)
    return rows


# ---------------- Нэр тааруулах ----------------
def norm(s):
    s = (s or "").lower().replace("ё", "е")
    s = re.sub(r"\(.*?\)", "", s)
    s = re.sub(r"\b(аймаг|сум|дүүрэг|хот|нийслэл)\b", "", s)
    return re.sub(r"[\s\-–.]", "", s)


def ring_area_km2(ring):
    """Бөмбөрцөг дээрх олон өнцөгтийн талбай (км²)"""
    R = 6371.0088
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += math.radians(x2 - x1) * (2 + math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
    return abs(a) * R * R / 2


def geom_area(g):
    if g["type"] == "Polygon":
        rings = g["coordinates"]
        return ring_area_km2(rings[0]) - sum(ring_area_km2(r) for r in rings[1:])
    if g["type"] == "MultiPolygon":
        return sum(geom_area({"type": "Polygon", "coordinates": p}) for p in g["coordinates"])
    if g["type"] == "GeometryCollection":
        return sum(geom_area(x) for x in g["geometries"])
    return 0.0


def load_soums():
    g = json.loads(GEOJSON.read_text(encoding="utf-8"))
    out = []
    for f in g["features"]:
        p = f["properties"]
        out.append({"soum_id": p["soum_id"], "soum_name": p["soum_name"], "aimag_name": p["aimag_name"],
                    "area_km2": round(geom_area(f["geometry"]), 1)})
    return out


def match(ours, nso):
    """ours: [{soum_id, soum_name, aimag_name}], nso: {code: {soum, aimag}} → {soum_id: code}, unmatched"""
    by_key = {}
    for code, x in nso.items():
        by_key.setdefault((norm(x["aimag"]), norm(x["soum"])), code)
    alias = {(norm(a), norm(s)): norm(t) for (a, s), t in ALIASES.items()}
    rev_alias = {(a, t): s for (a, s), t in alias.items()}
    res, missing = {}, []
    for s in ours:
        k = (norm(s["aimag_name"]), norm(s["soum_name"]))
        code = by_key.get(k) or by_key.get((k[0], rev_alias.get(k, "")))
        if code is None:   # аймгийн нэр зөрвөл зөвхөн сумын нэрээр, давхцалгүй бол
            cands = [c for (a, n), c in by_key.items() if n == k[1]]
            code = cands[0] if len(cands) == 1 else None
        if code:
            res[s["soum_id"]] = code
        else:
            missing.append(f"{s['aimag_name']} · {s['soum_name']} ({s['soum_id']})")
    return res, missing


def percentile_ranks(values: dict):
    items = sorted((v, k) for k, v in values.items() if v is not None)
    n = len(items)
    return {k: (i / (n - 1) if n > 1 else 0.5) for i, (v, k) in enumerate(items)}


def detect_scale(counts):
    """ҮСХ-ны зарим хүснэгт МЯНГАН толгойгоор байдаг. Улсын нийт мал ~60 сая тул
    нийлбэр нь 2 саяас бага бол мянгаар үржүүлнэ."""
    total = sum(v or 0 for c in counts.values() for v in c.values())
    return (1000, total) if 0 < total < 2_000_000 else (1, total)


def build(ours, mapping, counts, yaks, scale=1, yak_scale=None):
    yak_scale = scale if yak_scale is None else yak_scale
    soums = {}
    for s in ours:
        code = mapping.get(s["soum_id"])
        c = counts.get(code) if code else None
        if not c:
            continue
        rec = {k: (round(c[k] * scale) if c.get(k) is not None else None) for k in SHEEP_UNITS}
        rec["yak"] = None if yaks.get(code) is None else round(yaks[code] * yak_scale)
        rec["total"] = sum(v for k, v in rec.items() if k in SHEEP_UNITS and v)
        su = sum((rec[k] or 0) * w for k, w in SHEEP_UNITS.items())
        rec["sheep_units"] = round(su)
        rec["area_km2"] = s["area_km2"]
        settlement = s["aimag_name"] == "Улаанбаатар" or s["area_km2"] < SETTLEMENT_MAX_KM2
        rec["settlement"] = settlement
        rec["density"] = None if settlement or s["area_km2"] <= 0 else round(su / s["area_km2"], 2)
        rec["nso_code"] = code
        soums[s["soum_id"]] = rec
    ranks = percentile_ranks({k: v["density"] for k, v in soums.items()})
    for k, v in soums.items():
        v["density_pct"] = None if k not in ranks else round(ranks[k], 3)
    return soums


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int)
    ap.add_argument("--check", action="store_true", help="файл бичихгүй")
    args = ap.parse_args()

    ours = load_soums()
    print(f"Сумын хил: {len(ours)} сум, дүүрэг")
    meta = http_json(_url(TABLE_MAIN))
    region, year_var, others = find_vars(meta)
    nso = soum_codes(region)
    year_code, year = pick_year(year_var, args.year)
    print(f"ҮСХ: {len(nso)} сум, дүүрэг · он {year}")
    mapping, missing = match(ours, nso)
    print(f"Тааруулсан: {len(mapping)} / {len(ours)}")
    if missing:
        print("Тааруулж чадаагүй (ALIASES-д нэмнэ үү):\n  " + "\n  ".join(missing))

    codes = sorted(set(mapping.values()))
    rows = jsonstat_rows(fetch_table(TABLE_MAIN, codes, year_code, region, year_var, others))
    type_dim = next(o["code"] for o in others)
    counts = {}
    for r in rows:
        code, _ = r[region["code"]]
        _, tname = r[type_dim]
        key = TYPE_NAMES.get(tname.strip().lower())
        if key:
            counts.setdefault(code, {})[key] = r["value"]

    yaks = {}
    try:
        ymeta = http_json(_url(TABLE_YAK))
        yr, yy, yo = find_vars(ymeta)
        ycode = next((c for c, t in zip(yy["values"], yy["valueTexts"]) if t.strip() == year), None)
        if ycode:
            ycodes = [c for c in codes if c in set(map(str, yr["values"]))]
            for r in jsonstat_rows(fetch_table(TABLE_YAK, ycodes, ycode, yr, yy, yo, first_only=True)):
                code, _ = r[yr["code"]]
                if r["value"] is not None:
                    yaks[code] = r["value"]
        else:
            print(f"Сарлагийн хүснэгтэд {year} он алга — сарлагийг алгасав")
    except SystemExit as e:
        print("Сарлагийн тоо татагдсангүй:", e)

    scale, raw_total = detect_scale(counts)
    yak_scale, _ = detect_scale({k: {"y": v} for k, v in yaks.items()}) if yaks else (scale, 0)
    if yaks and sum(yaks.values()) * yak_scale > 5_000_000:   # сарлаг улсад ~1 сая орчим
        yak_scale = 1
    if scale != 1:
        print("Хүснэгт мянган толгойгоор байна → 1000-аар үржүүлэв")
    soums = build(ours, mapping, counts, yaks, scale, yak_scale)
    nat = sum(v["total"] for v in soums.values())
    print(f"Малын тоотой сум: {len(soums)} · улсын нийт ≈ {nat:,} толгой (ҮСХ-ны улсын дүнтэй тулгаж шалгана уу)".replace(",", " "))
    if not 30_000_000 < nat < 120_000_000:
        print("⚠ Улсын нийт мал хэвийн хүрээнээс (30–120 сая) гадуур байна — нэгжийг шалгана уу.")
    if soums:
        top = sorted(soums.items(), key=lambda kv: -(kv[1]["density"] or 0))[:3]
        names = {s["soum_id"]: s["soum_name"] for s in ours}
        print("Хамгийн их ачаалалтай:", ", ".join(f"{names[k]} {v['density']:.0f} хонин толгой/км²" for k, v in top))
        ds = sorted(v["density"] for v in soums.values() if v["density"] is not None)
        med = ds[len(ds) // 2]
        print(f"Суурин (аймгийн төв, дүүрэг) — нягтшил тооцоогүй: {sum(v['settlement'] for v in soums.values())}")
        print(f"Дундаж (медиан) сум: {med:.0f} хонин толгой/км²")
        for sid in ("MN2352", "MN6525"):   # Бор-Өндөр, Тариат — жишээ
            if sid in soums:
                v = soums[sid]
                print(f"  {names[sid]}: хонь {v['sheep']}, ямаа {v['goat']}, адуу {v['horse']}, үхэр {v['cattle']}, "
                      f"тэмээ {v['camel']}, сарлаг {v['yak']} · {v['area_km2']:.0f} км² · "
                      + ("суурин" if v["density"] is None else f"{v['density']:.0f}/км²"))
    if args.check:
        return
    if len(soums) < 250:
        sys.exit(f"Зөвхөн {len(soums)} сумын өгөгдөл олдсон — тааруулалтаа шалгана уу (файл бичсэнгүй).")
    out = {
        "year": int(year),
        "source": "Үндэсний статистикийн хороо, www.1212.mn (DT_NSO_1001_021V1, DT_NSO_1001_052V2)",
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "units": {"density": "хонин толгой / км²", "sheep_units": SHEEP_UNITS,
                  "note": "Сарлаг нь үхэрт багтсан; density_pct = улсын сумдын дунд эзлэх байр (0 = хамгийн бага)"},
        "soums": soums,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"✓ {OUT.relative_to(ROOT)} бичигдлээ ({OUT.stat().st_size // 1024} KB). Backend-ийг дахин эхлүүлнэ үү.")


if __name__ == "__main__":
    main()
