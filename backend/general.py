"""
Ерөнхий чат: сум сонгоогүй үед улсын/аймгийн тойм, асуултад гарсан аймаг, сумын нэрийг
таньж тэдгээрийн өгөгдлийг JSON болгоно. Нэрийг кирилл, латин (транслит) аль алинаар нь танина.
"""
import re

from advisor import CLASS_MN, CHAT_SYSTEM_PROMPT, build_facts, admin_terms, _fallback_text
from recommend import recommend, risk_score

# --- Нэр таних: кирилл, латин бичвэрийг нэг "бүдүүвч латин" хэлбэрт шилжүүлж харьцуулна ---
_CYR = {"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "j", "з": "z", "и": "i",
        "й": "i", "к": "k", "л": "l", "м": "m", "н": "n", "о": "u", "ө": "u", "п": "p", "р": "r", "с": "s",
        "т": "t", "у": "u", "ү": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "",
        "ы": "i", "ь": "i", "э": "e", "ю": "yu", "я": "ya"}


def coarse(text: str) -> str:
    t = (text or "").lower()
    t = "".join(_CYR.get(ch, ch) for ch in t)
    t = t.replace("kh", "h").replace("zh", "j").replace("w", "v").replace("q", "k")
    t = t.replace("ö", "u").replace("ü", "u").replace("o", "u").replace("gubi", "guvi")
    t = re.sub(r"[^a-z]", "", t)
    return re.sub(r"(.)\1+", r"\1", t)          # "ii", "aa" → нэг үсэг


def _coarse_tokens(text: str) -> list[str]:
    return [coarse(w) for w in re.split(r"[\s,.;:!?()\"'«»\-]+", text or "") if w.strip()]


def find_mentions(question: str, rows: list):
    q = coarse(question)
    tokens = _coarse_tokens(question)
    aimags = sorted({r.get("aimag_name") for r in rows if r.get("aimag_name")}, key=lambda a: -len(a))
    hit_aimags = []
    q_soum = q                                   # сум хайхдаа аймгийн нэрийг хасна ("Архангай" дотор "Хангай" гэх мэт)
    for a in aimags:
        c = coarse(a)
        found = (
            (len(c) >= 4 and c in q)
            or (c == "tuv" and ("tuvaimag" in q or any(t == "tuv" or t.startswith("tuviin") for t in tokens)))
            or (c == "ulanbatar" and any(t in ("ub", "ulanbatar") for t in tokens))
        )
        if not found:
            continue
        # "Булган сум" гэвэл сум гэж үзнэ — нэр бүрийн ард "sum" бичигдсэн бол аймаг биш
        if len(c) >= 4 and c in q and all(q[m.end():m.end() + 3] == "sum" for m in re.finditer(re.escape(c), q)):
            continue
        hit_aimags.append(a)
        q_soum = q_soum.replace(c + "aimag", "#").replace(c, "#")
    by_name = {}
    for r in rows:
        by_name.setdefault(r["soum_name"], []).append(r)
    hit_soums = []
    # урт нэрийг түрүүлж таниад тэр хэсгийг хасна ("Бүрэгхангай" дотор "Хангай" давхар тоологдохгүй)
    for name in sorted(by_name, key=lambda n: -len(coarse(n))):
        c = coarse(name)
        if len(c) < 3:
            continue
        if name in hit_aimags:               # аймагтай ижил нэртэй сум: "… сум" гэж бичсэн бол л тоолно
            if (c + "sum") in q:
                hit_soums += by_name[name]
            continue
        if len(c) == 3:                      # богино нэртэй сум ("Тэс" г.м.): бүтэн үгээр нь тааруулна
            if any(t == c or t.startswith(c + "in") or t.startswith(c + "d") or t.startswith(c + "t") for t in tokens):
                hit_soums += by_name[name]
            continue
        if c in q_soum:
            hit_soums += by_name[name]
            q_soum = q_soum.replace(c, "#")
    if hit_aimags and len(hit_soums) > 1:      # ижил нэртэй сумдаас дурдсан аймгийнхыг нь сонгоно
        same = [r for r in hit_soums if r.get("aimag_name") in hit_aimags]
        hit_soums = same or hit_soums
    hit_soums.sort(key=lambda r: -len(r["soum_name"]))
    return hit_aimags[:2], hit_soums[:3]


def general_facts(rows: list, question: str, role: str, radius_km: float, history_fn=None) -> dict:
    if not rows:
        return {"role": role, "error": "өгөгдөл алга"}
    cls = lambda r: CLASS_MN.get(r.get("pred_class"))
    first = rows[0]
    facts = {
        "role": role,
        "mode": "улсын ерөнхий тойм",
        "date_now": first.get("date"), "forecast_for_date": first.get("target_date"),
        "soums_total": len(rows),
        "forecast_counts": {n: sum(1 for r in rows if r.get("pred_class") == k) for k, n in CLASS_MN.items()},
        "now_counts": {n: sum(1 for r in rows if r.get("class_now") == k) for k, n in CLASS_MN.items()},
    }
    by_aimag = {}
    for r in rows:
        by_aimag.setdefault(r.get("aimag_name") or "?", []).append(r)
    aimag_list = []
    for a, rs in by_aimag.items():
        aimag_list.append({"aimag": a, "admin": admin_terms(a), "soums": len(rs),
                           "forecast_severe_soums": sum(1 for r in rs if r.get("pred_class") == 2),
                           "forecast_moderate_soums": sum(1 for r in rs if r.get("pred_class") == 1),
                           "forecast_normal_soums": sum(1 for r in rs if r.get("pred_class") == 0)})
    aimag_list.sort(key=lambda x: -(2 * x["forecast_severe_soums"] + x["forecast_moderate_soums"]) / max(x["soums"], 1))
    facts["aimags_most_risk_first"] = aimag_list

    ranked = sorted(rows, key=risk_score, reverse=True)
    facts["highest_risk_soums"] = [{"soum": r["soum_name"], "aimag": r.get("aimag_name"), "admin": admin_terms(r.get("aimag_name")), "forecast_class": cls(r),
                                    "risk_pct": round(risk_score(r) * 100)} for r in ranked[:8]]
    safe = [r for r in reversed(ranked) if r.get("low_reliability") != 1][:8]
    facts["lowest_risk_soums"] = [{"soum": r["soum_name"], "aimag": r.get("aimag_name"), "admin": admin_terms(r.get("aimag_name")), "forecast_class": cls(r),
                                   "risk_pct": round(risk_score(r) * 100)} for r in safe]

    try:
        from context import season_today
        facts["season_today"] = season_today()
    except Exception:
        pass
    hit_aimags, hit_soums = find_mentions(question, rows)
    if hit_aimags:
        facts["asked_aimags"] = [{
            "aimag": a,
            "soums": [{"soum": r["soum_name"], "forecast_class": cls(r), "risk_pct": round(risk_score(r) * 100)}
                      for r in sorted(by_aimag.get(a, []), key=risk_score, reverse=True)],
        } for a in hit_aimags]
    if hit_soums:
        facts["asked_soums"] = []
        for r in hit_soums:
            recs = recommend(r, rows, radius_km) if role == "herder" else []
            hist = history_fn(r["soum_id"], r["year"]) if history_fn else None
            facts["asked_soums"].append(build_facts(r, recs, role, history=hist, n_recs=3))
        # Олон сум асуусан бол малын тоогоор эрэмбэлсэн жагсаалт (харьцуулахдаа андуурахгүйн тулд)
        with_ls = [f for f in facts["asked_soums"] if f.get("livestock", {}).get("total_head") is not None]
        if len(with_ls) > 1:
            facts["asked_soums_livestock_most_first"] = [
                {"soum": f["soum"], "aimag": f["aimag"], "total_head": f["livestock"]["total_head"]}
                for f in sorted(with_ls, key=lambda f: -f["livestock"]["total_head"])]
    return facts


GENERAL_PROMPT = CHAT_SYSTEM_PROMPT + """

ЕРӨНХИЙ ГОРИМ (хэрэглэгч газрын зураг дээр сум сонгоогүй):
- ӨГӨГДӨЛ-д улсын тойм (forecast_counts), аймаг бүрийн гангийн сумдын тоо (aimags_most_risk_first — эрсдэл ихээс нь эрэмбэлсэн),
  эрсдэл хамгийн их/бага сумд, мөн асуултад дурдагдсан аймаг (asked_aimags), сум (asked_soums) байж болно.
- asked_soums байвал тэр сумын өгөгдлөөр нь хариул. asked_aimags байвал тэр аймгийн сумдаар хариул.
- Хэрэглэгч тодорхой сум асуусан боловч asked_soums хоосон бол сумын нэрийг бүтнээр нь бичих, эсвэл газрын зураг дээр сумаа дарахыг эелдгээр санал болго.
- Хувь, нийлбэр бүү тооцоол — зөвхөн ӨГӨГДӨЛ-д бичигдсэн тоог ашигла."""

GENERAL_SUGGESTIONS = {
    "herder": ["Энэ сард аль аймгуудад ган их байна?", "Бэлчээр сайтай бүс нутаг хаана байна?",
               "Говь-Алтай аймагт байдал ямар байна?"],
    "farmer": ["Тариалангийн бүс болох Сэлэнгэ аймагт ган болох уу?", "Ирэх сард ган хаана их байх вэ?",
               "Төв аймагт байдал ямар байна?"],
}


def general_fallback(question: str, f: dict) -> str:
    if f.get("asked_soums"):
        return "\n\n".join(_fallback_text(x) for x in f["asked_soums"])
    fc = f.get("forecast_counts", {})
    lines = [f"Ирэх сард нийт {f.get('soums_total')} сумаас «Хүнд ган» {fc.get('Хүнд ган')}, "
             f"«Дунд ган» {fc.get('Дунд ган')}, «Хэвийн» {fc.get('Хэвийн')} сум байхаар таамаглагдаж байна."]
    if f.get("asked_aimags"):
        for a in f["asked_aimags"]:
            risky = [s for s in a["soums"] if s["forecast_class"] != "Хэвийн"][:5]
            lines.append(f"**{admin_terms(a['aimag'])['region_name']}:** " + (", ".join(f"{s['soum']} ({s['forecast_class']})" for s in risky)
                                                  if risky else "ган таамаглагдсан сум алга."))
    else:
        top = f.get("aimags_most_risk_first", [])[:3]
        lines.append("Эрсдэл хамгийн их аймаг, хотууд: " + ", ".join(
            f"{admin_terms(a['aimag'])['region_name']} ({a['forecast_severe_soums']} {admin_terms(a['aimag'])['unit_type']} хүнд, {a['forecast_moderate_soums']} {admin_terms(a['aimag'])['unit_type']} дунд ган)" for a in top))
    return "\n\n".join(lines)
