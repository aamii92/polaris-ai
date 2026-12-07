"""
GenAI зөвлөгөө: ML загварын тоон гаралтыг цэвэр JSON болгон Gemini-д өгч, малчин /
тариаланчид ойлгомжтой монгол хэлээр тайлбар гаргуулна (RAG / pgvector шаардлагагүй).
GEMINI_API_KEY байхгүй бол загварт суурилсан энгийн текст буцаана — апп зогсохгүй.
Hallucination шалгалт: хариултад орсон тоо бүр JSON дахь утгатай таарах ёстой.
"""
import json
import os
import re
import urllib.request

CLASS_MN = {0: "Хэвийн", 1: "Дунд ган", 2: "Хүнд ган"}
DISCLAIMER = ("Энэ нь шийдвэр гаргахад туслах мэдээлэл бөгөөд албан ёсны зөвшөөрөл, заавар биш. "
              "Отор нүүдэл хийхээс өмнө орон нутгийн засаг захиргаа, бэлчээрийн даацыг заавал тодруулна уу.")

SYSTEM_PROMPT = """Чи Монголын малчид, тариаланчдад ган гачгийн эрсдэлийн талаар зөвлөдөг туслах.
Хэрэглэгч JSON өгөгдөл илгээнэ. ДҮРЭМ:
1. ЗӨВХӨН JSON-д байгаа тоо, нэрийг ашигла. Шинэ тоо, огноо, хувь бүү зохио. Тоог өөрчлөхгүй, бүхэлчилсэн хэвээр нь бич.
2. Энгийн, ойлгомжтой монгол хэлээр, хүндэтгэлтэй бич. Техникийн нэр томьёо (VCI, NDVI) хэрэглэвэл хаалтад тайлбарла.
3. Бүтэц: **Одоогийн байдал** (1-2 өгүүлбэр) → **Ирэх сарын таамаг** (1-2 өгүүлбэр) → **Зөвлөгөө** (3-4 богино цэг).
4. role = "herder" бол: бэлчээр, отор нүүдэл, өвс тэжээлийн нөөц, худаг усны талаар. recommended_soums байвал тэдгээрийг зай, эрсдэлтэй нь дурд.
   role = "farmer" бол: усалгаа, хөрсний чийг хадгалах, ургацын эрсдэл, тариалалт/хураалтын цаг хугацааны талаар. Нүүдэл дурдахгүй.
5. Нийт 150 үгээс хэтрүүлэхгүй. Эцэст нь анхааруулга бүү бич (апп өөрөө харуулна)."""


def build_facts(origin: dict, recs: list, role: str) -> dict:
    def r(v):
        return None if v is None else round(v)
    facts = {
        "role": role,
        "soum": origin["soum_name"], "aimag": origin.get("aimag_name"),
        "date_now": origin.get("date"), "forecast_for_date": origin.get("target_date"),
        "now": {"drought_class": CLASS_MN.get(origin.get("class_now")),
                "vci": r(origin.get("vci")),
                "rain_last_30d_pct_of_normal": r(origin.get("p30_pct_of_normal")),
                "rain_last_90d_pct_of_normal": r(origin.get("p90_pct_of_normal"))},
        "forecast": {"drought_class": CLASS_MN.get(origin.get("pred_class")),
                     "prob_severe_pct": r((origin.get("p_severe") or 0) * 100),
                     "prob_moderate_pct": r((origin.get("p_moderate") or 0) * 100)},
        "soil_moisture": ("хэвийнээс бага" if (origin.get("swvl1_z") or 0) < -0.5 else
                          "хэвийнээс их" if (origin.get("swvl1_z") or 0) > 0.5 else "хэвийн"),
        "temperature": ("хэвийнээс халуун" if (origin.get("t2m_z") or 0) > 0.5 else
                        "хэвийнээс сэрүүн" if (origin.get("t2m_z") or 0) < -0.5 else "хэвийн"),
    }
    if role == "herder":
        facts["recommended_soums"] = [
            {"soum": x["soum_name"], "aimag": x.get("aimag_name"), "distance_km": x["distance_km"],
             "forecast_class": CLASS_MN.get(x.get("pred_class")), "risk_pct": x["risk_pct"]}
            for x in recs[:3]]
    return facts


def _fallback_text(f: dict) -> str:
    now, fc = f["now"], f["forecast"]
    lines = [f"**Одоогийн байдал:** {f['soum']} суманд одоогоор «{now['drought_class']}» төлөвтэй "
             f"(VCI {now['vci']}). Сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний {now['rain_last_30d_pct_of_normal']}% байна.",
             f"**Ирэх сарын таамаг:** «{fc['drought_class']}», хүнд ган болох магадлал {fc['prob_severe_pct']}%."]
    if f.get("recommended_soums"):
        lines.append("**Эрсдэл багатай ойролцоох сумд:** " + ", ".join(
            f"{x['soum']} ({x['distance_km']} км, эрсдэл {x['risk_pct']}%)" for x in f["recommended_soums"]))
    return "\n\n".join(lines)


def call_gemini(facts: dict) -> str:
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": json.dumps(facts, ensure_ascii=False)}]}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 800},
    }
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(req, timeout=40) as r:
        data = json.loads(r.read())
    return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])


def _all_numbers(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from _all_numbers(k)          # "rain_last_30d" → 30 хоног гэж бичихийг зөвшөөрнө
            yield from _all_numbers(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _all_numbers(v)
    elif isinstance(obj, bool):
        return
    elif isinstance(obj, (int, float)):
        yield float(obj)
    elif isinstance(obj, str):
        for m in re.findall(r"\d+(?:\.\d+)?", obj):     # огноо гэх мэт текст доторх тоо
            yield float(m)


def check_numbers(text: str, facts: dict) -> dict:
    """Хариулт дахь тоо бүр JSON-д байгаа эсэх. 1–5 (жагсаалтын дугаар) зөвшөөрнө."""
    allowed = set(_all_numbers(facts))
    found = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", text)]
    bad = sorted({n for n in found if n not in allowed and not (n.is_integer() and 1 <= n <= 5)})
    return {"numbers_in_text": len(found), "unmatched": bad, "ok": not bad}


def advise(origin: dict, recs: list, role: str) -> dict:
    facts = build_facts(origin, recs, role)
    source = "fallback"
    text = None
    if os.getenv("GEMINI_API_KEY"):
        try:
            text, source = call_gemini(facts), "gemini"
        except Exception as e:               # сүлжээ/квотын алдаа гарвал апп зогсохгүй
            print("Gemini error:", e)
    if text is None:
        text = _fallback_text(facts)
    check = check_numbers(text, facts)
    if not check["ok"] and source == "gemini":   # тоо зохиосон бол найдвартай текстээр солино
        text, source = _fallback_text(facts), "fallback_after_check"
        check = check_numbers(text, facts)
    return {"text": text, "source": source, "facts": facts, "check": check, "disclaimer": DISCLAIMER}
