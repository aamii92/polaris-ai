"""
Чатботод өгөх нэмэлт, үнэ цэнтэй өгөгдөл (бүгд JSON дахь тоо тул hallucination шалгалтанд тэнцнэ):
  • өнөөдрийн бодит цаг агаар + 5 хоногийн таамаг (Open-Meteo)
  • улсын хэмжээний эрсдэлийн эрэмбэ, аймгийн дүн, ойролцоох сумдын таамаг
  • VCI-ийн сүүлийн хэдэн үеийн хандлага
  • улирлын ажлын чиглэл (малчин / тариаланч)
"""
import json
import time
import urllib.request
from datetime import date as _date

from recommend import haversine_km, risk_score

CLASS_MN = {0: "Хэвийн", 1: "Дунд ган", 2: "Хүнд ган"}
_WEATHER_CACHE: dict = {}
_TTL = 1800  # 30 минут


def precip_type(mm, snow_cm, tmax):
    """Хур тунадасны төрөл: хүйтэнд цас, дулаанд бороо"""
    if not mm and not snow_cm:
        return None
    if snow_cm and snow_cm > 0:
        return "цас" if tmax <= 3 else "бороо, цас"
    return "цас" if tmax <= 0 else "бороо"


def weather_alerts(days: list) -> list:
    """16 хоногийн сэрэмжлүүлэг (frontend-ийн WeatherCard-тай ижил дүрэм).
    Цасан шуурга: цас ≥ 1 см + салхи/шуурга ≥ 15 м/с (≥ 20 бол аюултай)."""
    out = []
    for i, d in enumerate(days):
        snow, gust = d.get("snow_cm") or 0, max(d.get("gust_max_ms") or 0, d.get("wind_max_ms") or 0)
        base = {"date": d["date"], "reliable": i < 10}
        if snow >= 1 and gust >= 15:
            out.append({**base, "type": "цасан шуурга", "level": "аюултай" if gust >= 20 else "анхаар",
                        "snow_cm": snow, "wind_ms": gust})
        elif snow >= 5:
            out.append({**base, "type": "их цас", "level": "анхаар", "snow_cm": snow})
        if d["min_c"] <= -30:
            out.append({**base, "type": "хүйтний эрч", "level": "аюултай" if d["min_c"] <= -35 else "анхаар",
                        "min_c": d["min_c"]})
        if snow < 1 and gust >= 20:
            out.append({**base, "type": "хүчтэй салхи", "level": "анхаар", "wind_ms": gust})
        if d["max_c"] >= 35:
            out.append({**base, "type": "халуун", "level": "анхаар", "max_c": d["max_c"]})
        if (d.get("precip_mm") or 0) >= 20 and snow < 1:
            out.append({**base, "type": "их бороо", "level": "анхаар", "precip_mm": d["precip_mm"]})
    return out


def get_weather(lat, lon):
    """Open-Meteo-оос цаг агаар татна. Холбогдож чадахгүй бол None (чат зогсохгүй)."""
    if lat is None or lon is None:
        return None
    key = (round(lat, 2), round(lon, 2))
    hit = _WEATHER_CACHE.get(key)
    if hit and time.time() - hit[0] < _TTL:
        return hit[1]
    url = ("https://api.open-meteo.com/v1/forecast?"
           f"latitude={lat}&longitude={lon}"
           "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,snowfall,wind_speed_10m"
           "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max"
           "&wind_speed_unit=ms&timezone=Asia%2FUlaanbaatar&forecast_days=16")
    try:
        with urllib.request.urlopen(url, timeout=6) as r:
            j = json.loads(r.read())
        c, d = j["current"], j["daily"]
        days = []
        for i in range(len(d["time"])):
            snow = round(d["snowfall_sum"][i], 1)
            mm = round(d["precipitation_sum"][i], 1)
            days.append({"date": d["time"][i],
                         "max_c": round(d["temperature_2m_max"][i]), "min_c": round(d["temperature_2m_min"][i]),
                         "precip_mm": mm, "snow_cm": snow,
                         "precip_type": precip_type(mm, snow, d["temperature_2m_max"][i]),
                         "wind_max_ms": round(d["wind_speed_10m_max"][i]),
                         "gust_max_ms": round((d.get("wind_gusts_10m_max") or [0] * len(d["time"]))[i] or 0)})
        alerts = weather_alerts(days)
        days = days[:5]
        total = round(sum(x["precip_mm"] for x in days), 1)
        kinds = {x["precip_type"] for x in days if x["precip_type"]}
        out = {
            "source": "Open-Meteo (өнөөдрийн бодит цаг агаар, ган гачгийн таамгаас тусдаа)",
            "now": {"temp_c": round(c["temperature_2m"]), "feels_like_c": round(c["apparent_temperature"]),
                    "humidity_pct": round(c["relative_humidity_2m"]), "wind_ms": round(c["wind_speed_10m"]),
                    "precip_mm": round(c["precipitation"], 1), "snow_cm": round(c.get("snowfall") or 0, 1)},
            "next_5_days": days,
            "precip_total_next_5_days_mm": total,
            "precip_kind_next_5_days": "бороо, цас" if len(kinds) > 1 else (next(iter(kinds)) if kinds else "орохгүй"),
            "alerts_next_16_days": alerts,
            "alerts_note": "reliable=false бол 10 хоногоос хойшх таамаг — өөрчлөгдөж болно",
        }
    except Exception as e:  # сүлжээ байхгүй г.м.
        print("Weather error:", e)
        out = None
    _WEATHER_CACHE[key] = (time.time(), out)
    return out


SEASON = {
    "herder": {
        5: "Хаваржаа: төл бойжуулалт, өвс ногоо ургаж эхэлж буй үе. Бэлчээрийг хэт эрт сүйтгэхгүй, ус, худгийн байдлыг шалгана.",
        6: "Зуны эхэн: малыг таргалуулах үе. Бэлчээрийн ээлжит ашиглалт, ус хангамж, халууны стрессээс сэргийлэх.",
        7: "Зуны оргил: халуун, хуурайшилтай үе. Малыг өглөө, орой бэлчээж, өдөр сүүдэрт амраана. Худаг, булгийн ус шалгана.",
        8: "Зуны сүүл: өвс тэжээл бэлтгэх хамгийн чухал үе. Намаржаа, өвөлжөөний бэлчээрийг хамгаална.",
        9: "Намрын эхэн: өвс тэжээлийн нөөцөө дүгнэж, намаржаа руу шилжих, мал таргалуулах үе.",
    },
    "farmer": {
        5: "Тариалалтын үе: хөрсний чийг, тариалалтын хугацааг сайн сонгох.",
        6: "Ургамлын өсөлтийн эхэн: хөрсний чийг хадгалах, хогийн ургамал цэвэрлэх, усалгаа төлөвлөх.",
        7: "Ургацын чухал үе: хуурайшил, халуун ургацад хамгийн их нөлөөлнө. Усалгааг эрт өглөө, орой хийнэ.",
        8: "Ургац цувих үе: ган, мөндөр, шөнийн хүйтрэлтээс болгоомжилж, хураалтын бэлтгэл хийх.",
        9: "Хураалтын үе: цаг агаарын цонхыг ашиглан хураалт, хадгалалтыг төлөвлөх.",
    },
}


SEASON_NAMES = {12: "Өвөл", 1: "Өвөл", 2: "Өвөл", 3: "Хавар", 4: "Хавар", 5: "Хавар",
                6: "Зун", 7: "Зун", 8: "Зун", 9: "Намар", 10: "Намар", 11: "Намар"}
PRECIP_WORD = {"Өвөл": "цас", "Хавар": "бороо, цас", "Зун": "бороо", "Намар": "бороо, цас"}
SEASON_NOTE = {
    "Өвөл": "Цас ордог, хүйтэн улирал. 'Бороо' гэж бүү хэл — 'цас' гэж хэл. Мал өвөлжинө, тариалан амарна.",
    "Хавар": "Цас хайлж, өвс ногоо цухуйх, төл мал төллөх үе. Салхи, хяруу, хавар хүйтэн ихэсдэг.",
    "Зун": "Бороо орж ургамал ургах, мал таргалах үе. Халуун, ган, хээрийн түймэр, мөндөр, аянга эрсдэлтэй.",
    "Намар": "Өвс тэжээл, ургац хураалт, өвөлжилтөд бэлтгэх үе. Сүүлчээр цас орж, хүйтэрнэ.",
}


def season_today():
    today = _date.today()
    name = SEASON_NAMES[today.month]
    growing = 5 <= today.month <= 9
    return {
        "today": today.isoformat(), "season": name, "precipitation_word": PRECIP_WORD[name],
        "season_note": SEASON_NOTE[name],
        "model_covers_today": growing,
        "model_scope_note": ("Ган гачгийн таамаг зөвхөн 5–9-р сарын ургалтын улиралд зориулагдсан. "
                             "Одоо тэр улирал биш тул газрын зургийн мэдээлэл өмнөх ургалтын улирлынх гэдгийг хэл."
                             if not growing else "Одоо ургалтын улирал — таамаг идэвхтэй."),
    }


def seasonal_focus(role: str, date: str | None):
    try:
        month = int((date or "")[5:7])
    except ValueError:
        return None
    table = SEASON.get(role, SEASON["herder"])
    return {"month": month, "focus": table.get(month, "Ургалтын улирлын гадуурх үе — ган гачгийн таамаг хязгаарлагдмал.")}


def build_context(origin: dict, rows: list, hist: list, role: str, radius_km: float = 200) -> dict:
    ctx: dict = {}
    w = get_weather(origin.get("center_lat"), origin.get("center_lon"))
    if w:
        ctx["live_weather"] = w

    ranked = sorted(rows, key=risk_score, reverse=True)
    ids = [r["soum_id"] for r in ranked]
    if origin["soum_id"] in ids:
        ctx["country_ranking"] = {
            "risk_rank": ids.index(origin["soum_id"]) + 1, "of_soums": len(rows),
            "note": "1 = улсын хэмжээнд гангийн эрсдэл хамгийн өндөр сум",
        }

    same = [r for r in rows if r.get("aimag_name") and r.get("aimag_name") == origin.get("aimag_name")]
    if same:
        ctx["aimag_summary"] = {
            "aimag": origin.get("aimag_name"), "soums": len(same),
            "forecast_severe": sum(1 for r in same if r.get("pred_class") == 2),
            "forecast_moderate": sum(1 for r in same if r.get("pred_class") == 1),
            "forecast_normal": sum(1 for r in same if r.get("pred_class") == 0),
        }

    if origin.get("center_lat") is not None:
        near = []
        for r in rows:
            if r["soum_id"] == origin["soum_id"] or r.get("center_lat") is None:
                continue
            near.append((haversine_km(origin["center_lat"], origin["center_lon"], r["center_lat"], r["center_lon"]), r))
        near.sort(key=lambda x: x[0])
        ctx["nearest_soums_forecast"] = [
            {"soum": r["soum_name"], "aimag": r.get("aimag_name"), "distance_km": round(d),
             "forecast_class": CLASS_MN.get(r.get("pred_class")), "risk_pct": round(risk_score(r) * 100)}
            for d, r in near[:4]]

    upto = [h for h in (hist or []) if h.get("vci") is not None and h.get("doy", 0) <= origin.get("doy", 999)]
    if upto:
        ctx["pasture_vci_recent"] = [{"date": h.get("date"), "vci": round(h["vci"])} for h in upto[-6:]]

    sf = seasonal_focus(role, origin.get("date"))
    if sf:
        ctx["seasonal_focus"] = sf
    ctx["season_today"] = season_today()
    return ctx
