"""
Нүүдлийн оноо — дүрэмд суурилсан (багшийн зөвлөмжийн дагуу).
  оноо = 0.5 × (1 − таамагласан эрсдэл) + 0.3 × хур тунадас (хэвийнтэй харьцуулсан) + 0.2 × ойрын байдал
Таамагласан эрсдэл = P(Дунд)×0.5 + P(Хүнд)×1.0  (0 = эрсдэлгүй, 1 = Хүнд ган гарах нь тодорхой)
Нүүдэл бэлтгэхэд хугацаа шаардлагатай тул ОДООГИЙН биш, t+2 үеийн ТААМАГЛАЛЫГ ашиглана.
"""
import math

WEIGHTS = {"safety": 0.5, "rain": 0.3, "near": 0.2}
DEFAULT_RADIUS_KM = 200


def haversine_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(a))


def risk_score(r: dict) -> float:
    if r.get("p_severe") is not None:
        return 0.5 * (r.get("p_moderate") or 0) + 1.0 * r["p_severe"]
    return {0: 0.0, 1: 0.5, 2: 1.0}.get(r.get("pred_class"), 0.5)


def recommend(origin: dict, period_rows: list, radius_km: float = DEFAULT_RADIUS_KM, top: int = 5):
    if origin.get("center_lat") is None:
        return []
    own_risk = risk_score(origin)
    seen_ids = {origin["soum_id"]}
    seen_pairs = {(origin.get("soum_name"), origin.get("aimag_name"))}
    out = []
    for r in period_rows:
        sid = r.get("soum_id")
        pair = (r.get("soum_name"), r.get("aimag_name"))
        if not sid or sid in seen_ids or pair in seen_pairs or r.get("center_lat") is None or r.get("low_reliability") == 1:
            continue
        seen_ids.add(sid)
        seen_pairs.add(pair)
        d = haversine_km(origin["center_lat"], origin["center_lon"], r["center_lat"], r["center_lon"])
        if d > radius_km:
            continue
        risk = risk_score(r)
        if risk > own_risk:          # одоогийн сумаас муу газрыг санал болгохгүй
            continue
        rain = min(max((r.get("p30_pct_of_normal") or 100) / 200, 0), 1)   # 200% → 1.0
        score = (WEIGHTS["safety"] * (1 - risk) + WEIGHTS["rain"] * rain
                 + WEIGHTS["near"] * (1 - d / radius_km))
        out.append({
            "soum_id": sid, "soum_name": r["soum_name"], "aimag_name": r.get("aimag_name"),
            "center_lat": r["center_lat"], "center_lon": r["center_lon"],
            "distance_km": round(d), "pred_class": r.get("pred_class"),
            "risk_pct": round(risk * 100), "vci_now": None if r.get("vci") is None else round(r["vci"]),
            "rain_pct_of_normal": None if r.get("p30_pct_of_normal") is None else round(r["p30_pct_of_normal"]),
            "score": round(score * 100),
        })
    return sorted(out, key=lambda x: -x["score"])[:top]
