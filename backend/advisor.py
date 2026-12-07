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


def _trend(history):
    v = [h["vci"] for h in (history or []) if h.get("vci") is not None]
    if len(v) < 2:
        return None
    d = v[-1] - v[-2]
    return "сайжирч байна" if d > 5 else "муудаж байна" if d < -5 else "тогтвортой"


def build_facts(origin: dict, recs: list, role: str, history=None, n_recs: int = 3) -> dict:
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
    if history:
        upto = [h for h in history if h.get("doy", 0) <= origin.get("doy", 999)]
        trend = _trend(upto)
        if trend:
            facts["now"]["pasture_trend_last_16d"] = trend
    if role == "herder":
        facts["recommended_soums"] = [
            {"soum": x["soum_name"], "aimag": x.get("aimag_name"), "distance_km": x["distance_km"],
             "forecast_class": CLASS_MN.get(x.get("pred_class")), "risk_pct": x["risk_pct"],
             "rain_last_30d_pct_of_normal": x.get("rain_pct_of_normal")}
            for x in recs[:n_recs]]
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


def _gemini(system: str, contents: list, max_tokens: int = 800) -> str:
    key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": max_tokens},
    }
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(req, timeout=40) as r:
        data = json.loads(r.read())
    return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"]).strip()


def call_gemini(facts: dict) -> str:
    return _gemini(SYSTEM_PROMPT, [{"role": "user", "parts": [{"text": json.dumps(facts, ensure_ascii=False)}]}])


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


def check_numbers(text: str, facts: dict, extra: str = "") -> dict:
    """Хариулт дахь тоо бүр JSON-д (эсвэл хэрэглэгчийн асуултад) байгаа эсэх. 1–5 (жагсаалтын дугаар) зөвшөөрнө."""
    allowed = set(_all_numbers(facts)) | set(_all_numbers(extra))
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


# ----------------------------------------------------------------------------- ЧАТ
CHAT_SYSTEM_PROMPT = """Чи "Полярис" — Монголын малчид, тариаланчдад ган гачиг, бэлчээрийн талаар зөвлөдөг найрсаг туслах.
Мессеж бүрд ӨГӨГДӨЛ (JSON) болон хэрэглэгчийн АСУУЛТ ирнэ. ӨГӨГДӨЛ нь сонгосон сумын хиймэл дагуулын
ажиглалт, машин сургалтын загварын 1 сарын таамаг, (малчинд) нүүж болох ойролцоох сумдын жагсаалт.

ХАРИУЛАХ ДҮРЭМ:
1. Эхний өгүүлбэрээрээ асуултад ШУУД хариул. Дараа нь 1–3 өгүүлбэрээр шалтгааныг тайлбарла, хэрэгтэй бол 2–4 богино цэгтэй жагсаалтаар практик алхам өг.
   Нийт 120 үгээс хэтрүүлэхгүй.
2. Хөдөөгийн малчин, тариаланчид ойлгомжтой энгийн үгээр, "Та" гэж хүндэтгэн бич. Англи үг, техникийн нэр томьёо бүү хэрэглэ:
   VCI → "бэлчээрийн/ургамлын төлөв (0–100 оноо)", магадлал → "... хувийн магадлалтай".
3. ЗӨВХӨН ӨГӨГДӨЛ-д байгаа тоо, сум, аймгийн нэрийг ашигла. Шинэ тоо, хувь, зай, огноо, сумын нэр БҮҮ зохио, тоог өөрчлөхгүй хэвээр нь бич.
   Тооцоо (нэмэх, хасах, дундажлах) бүү хий.
4. Хэрэглэгч хаашаа нүүх талаар асуувал recommended_soums-аас эхний 2–3-ыг зай, таамагласан эрсдэл, хур тунадастай нь дурдаж, яагаад тохиромжтойг тайлбарла.
   recommended_soums хоосон бол ойролцоо эрсдэл багатай сум олдсонгүй гэж хэлээд, байгаа газартаа бэлтгэх зөвлөгөө өг.
   Нүүдлийн зөвлөгөөний төгсгөлд "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой" гэх утгатай нэг богино өгүүлбэр нэм.
5. role = "farmer" бол нүүдэл бүү дурд — усалгаа, хөрсний чийг хадгалах, тариалалт/хураалтын цаг, ургацын эрсдэлийн талаар зөвлө.
6. ӨГӨГДӨЛ-д хариулт байхгүй асуулт (маргаашийн цаг агаар, үнэ ханш, малын өвчин, зуд, улсын тусламж г.м.) ирвэл энэ апп зөвхөн
   зуны ган гачгийн таамаг гаргадаг гэдгийг эелдгээр хэлээд, сумын засаг дарга, малын эмч, ЦУОШГ-ын мэдээ зэрэг тохирох газрыг санал болго.
7. Ган, хэвийн байдлыг хэтрүүлж айлгахгүй, хөнгөмсөглөхгүй. Таамаг 100% биш гэдгийг шаардлагатай үед дурд.
8. Монгол кирилл үсгээр бич (хэрэглэгч латинаар бичсэн ч). Markdown-оос зөвхөн **тод** болон "- " жагсаалт хэрэглэ."""

SUGGESTED_QUESTIONS = {
    "herder": ["Манайх хаашаа нүүвэл дээр вэ?", "Ирэх сард бэлчээр ямар байх вэ?", "Өвс тэжээлээ одооноос бэлдэх үү?"],
    "farmer": ["Ирэх сард ган болох уу?", "Усалгаагаа яаж төлөвлөх вэ?", "Хөрсний чийг ямар байна?"],
}


def _fallback_answer(question: str, f: dict) -> str:
    """Gemini ашиглах боломжгүй үед асуултын төрлөөр загварт суурилсан хариулт"""
    q = (question or "").lower()
    fc, now = f["forecast"], f["now"]
    if f.get("role") == "herder" and any(w in q for w in ("нүү", "отор", "хаашаа", "хаа", "nuu", "otor")):
        recs = f.get("recommended_soums") or []
        if not recs:
            return ("Ойролцоо эрсдэл багатай сум олдсонгүй. Байгаа газартаа өвс тэжээл, ус бэлтгэх нь зүйтэй.\n\n"
                    "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
        items = "\n".join(f"- **{x['soum']}** ({x['aimag']}): {x['distance_km']} км, таамагласан эрсдэл {x['risk_pct']}%"
                          for x in recs[:3])
        return (f"Ирэх сард {f['soum']} суманд «{fc['drought_class']}» төлөв таамаглагдаж байна. "
                f"Эрсдэл багатай ойролцоох сумд:\n{items}\n\nОчих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
    return _fallback_text(f)


def run_chat(system: str, facts: dict, question: str, history: list, fallback) -> dict:
    """Gemini-ээр хариулуулж, тоог шалгана. Зөрвөл нэг удаа засуулна, бүтэхгүй бол fallback(question, facts)."""
    contents = []
    for m in (history or [])[-6:]:
        contents.append({"role": "model" if m.get("role") == "assistant" else "user",
                         "parts": [{"text": str(m.get("text", ""))[:1500]}]})
    data_block = json.dumps(facts, ensure_ascii=False)
    contents.append({"role": "user", "parts": [{"text": f"ӨГӨГДӨЛ:\n{data_block}\n\nАСУУЛТ: {question}"}]})

    text, source = None, "fallback"
    if os.getenv("GEMINI_API_KEY"):
        try:
            text, source = _gemini(system, contents, 800), "gemini"
            chk = check_numbers(text, facts, question)
            if not chk["ok"]:          # нэг удаа засуулж дахин асууна
                fix = (f"Таны хариултад ӨГӨГДӨЛ-д байхгүй тоо байна: {chk['unmatched']}. "
                       "Зөвхөн ӨГӨГДӨЛ-ийн тоог ашиглан хариултаа дахин бич.")
                contents += [{"role": "model", "parts": [{"text": text}]},
                             {"role": "user", "parts": [{"text": fix}]}]
                text, source = _gemini(system, contents, 800), "gemini_retry"
        except Exception as e:
            print("Gemini error:", e)
            text = None
    if text is None:
        text, source = fallback(question, facts), "fallback"
    check = check_numbers(text, facts, question)
    if not check["ok"] and source.startswith("gemini"):
        text, source = fallback(question, facts), "fallback_after_check"
        check = check_numbers(text, facts, question)
    return {"text": text, "source": source, "check": check, "facts": facts}


def chat(origin: dict, recs: list, role: str, question: str, history: list, soum_history=None) -> dict:
    facts = build_facts(origin, recs, role, history=soum_history, n_recs=5)
    return run_chat(CHAT_SYSTEM_PROMPT, facts, question, history, _fallback_answer)
