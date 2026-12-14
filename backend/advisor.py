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
    aimag = f" ({f['aimag']} аймаг)" if f.get("aimag") else ""
    lines = [f"**Одоогийн байдал:** {f['soum']} суманд{aimag} одоогоор «{now['drought_class']}» төлөвтэй "
             f"(бэлчээрийн төлөв VCI {now['vci']}). Сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний {now['rain_last_30d_pct_of_normal']}% байна.",
             f"**Ирэх сарын таамаг:** «{fc['drought_class']}», хүнд ган болох магадлал {fc['prob_severe_pct']}%, дунд ган {fc['prob_moderate_pct']}%."]
    if f.get("recommended_soums"):
        lines.append("**Эрсдэл багатай ойролцоох сумд:** " + ", ".join(
            f"{x['soum']} ({x['aimag']}, {x['distance_km']} км, эрсдэл {x['risk_pct']}%)" for x in f["recommended_soums"]))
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


# Домэйны тогтмол утгууд: VCI (0–100, босго 20/40), MODIS 16 хоног, хур тунадас 30/90 хоног, 100% анхааруулга
_DOMAIN_NUMBERS = {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 16.0, 20.0, 30.0, 40.0, 90.0, 100.0}


def check_numbers(text: str, facts: dict, extra: str = "") -> dict:
    """Хариулт дахь тоо бүр JSON-д (эсвэл хэрэглэгчийн асуулт, домэйны тогтмолд) байгаа эсэх."""
    allowed = set(_all_numbers(facts)) | set(_all_numbers(extra)) | _DOMAIN_NUMBERS
    found = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", text)]
    bad = sorted({n for n in found if n not in allowed})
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
CHAT_SYSTEM_PROMPT = """Чи "Полярис" — Монголын малчид, тариаланчдад ган гачиг, бэлчээр, газар тариалангийн эрсдэлийн талаар зөвлөдөг найрсаг, оновчтой туслах.
Мессеж бүрд ӨГӨГДӨЛ (JSON) болон хэрэглэгчийн АСУУЛТ ирнэ. ӨГӨГДӨЛ нь хиймэл дагуулын ажиглалт (бэлчээрийн төлөв VCI 0–100, хур тунадас, хөрсний чийг, температур),
машин сургалтын загварын 1 сарын таамаг, (малчинд) нүүж болох ойролцоох сумдын жагсаалт болон асуултад дурдсан өөр аймаг/сумын мэдээллийг агуулна.

ХАРИУЛАХ ДҮРЭМ:
1. Хэрэглэгчийн яг асуусан зүйлд ЭХНИЙ ӨГҮҮЛБЭРЭЭРЭЭ шууд, тодорхой хариул (ерөнхий загвар давтахгүй). Дараа нь ӨГӨГДӨЛ-өөс холбогдох баримтаар 1–3 өгүүлбэр тайлбарлаж, хэрэгтэй бол 2–4 богино цэгээр практик зөвлөмж өг. Нийт 160 үгээс хэтрүүлэхгүй.
2. Асуултын сэдэвт тохирох талбарыг заавал ашигла:
   - Хур тунадас асуувал: rain_last_30d_pct_of_normal, rain_last_90d_pct_of_normal
   - Хөрсний чийг/усалгаа асуувал: soil_moisture, temperature, rain_last_30d_pct_of_normal, forecast
   - Бэлчээрийн өөрчлөлт/өвс тэжээл асуувал: vci, pasture_trend_last_16d, forecast, soil_moisture
   - Нүүдэл/отор асуувал: recommended_soums-аас эхний 2–3 сумыг аймаг, зай (км), эрсдэл (%), хур тунадастай нь дурд. Хоосон бол ойролцоо эрсдэл багатай сум олдсонгүй гээд байгаа газартаа бэлтгэх зөвлөгөө өг. Төгсгөлд нь "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой" гэж бич.
   - Өөр аймаг/сумын тухай асууж asked_aimags эсвэл asked_soums ирсэн бол тэр өгөгдлөөр шууд хариул.
3. Хөдөөгийн малчин, тариаланчид ойлгомжтой энгийн үгээр, "Та" гэж хүндэтгэн бич. VCI-г дурдахдаа "бэлчээрийн/ургамлын төлөв (0–100 оноо)" гэж тайлбарла.
4. ЗӨВХӨН ӨГӨГДӨЛ-д байгаа тоо, сум, аймгийн нэрийг ашигла. Шинэ тоо, хувь, зай, огноо, сумын нэр БҮҮ зохио, тоог өөрчлөхгүй хэвээр нь бич. Нэмэх/хасах/дундажлах тооцоо бүү хий.
5. role = "farmer" бол нүүдэл бүү дурд — усалгаа, хөрсний чийг хадгалах, тариалалт/хураалтын цаг, ургацын эрсдэлийн талаар зөвлө.
6. ӨГӨГДӨЛ-д хариулт байхгүй асуулт (маргаашийн цаг агаар, үнэ ханш, малын өвчин, зуд, улсын тусламж г.м.) ирвэл энэ апп зөвхөн зуны ган гачгийн таамаг гаргадаг гэдгийг эелдгээр хэлээд, сумын засаг дарга, малын эмч, ЦУОШГ-ын мэдээ зэрэг тохирох газрыг санал болго.
7. Ган, хэвийн байдлыг хэтрүүлж айлгахгүй, хөнгөмсөглөхгүй. Таамаг 100% биш гэдгийг шаардлагатай үед дурд.
8. Монгол кирилл үсгээр бич (хэрэглэгч латинаар бичсэн ч). Markdown-оос зөвхөн **тод** болон "- " жагсаалт хэрэглэ."""

SUGGESTED_QUESTIONS = {
    "herder": ["Манайх хаашаа нүүвэл дээр вэ?", "Ирэх сард бэлчээр ямар байх вэ?", "Өвс тэжээлээ одооноос бэлдэх үү?"],
    "farmer": ["Ирэх сард ган болох уу?", "Усалгаагаа яаж төлөвлөх вэ?", "Хөрсний чийг ямар байна?"],
}


def _fallback_answer(question: str, f: dict) -> str:
    """Gemini ашиглах боломжгүй үед асуултын төрлөөр загварт суурилсан оновчтой хариулт"""
    q = (question or "").lower()
    fc, now = f["forecast"], f["now"]
    soum = f["soum"]
    if f.get("role") == "herder" and any(w in q for w in ("нүү", "отор", "хаашаа", "хаа", "nuu", "otor")):
        recs = f.get("recommended_soums") or []
        if not recs:
            return ("Ойролцоо эрсдэл багатай сум олдсонгүй. Байгаа газартаа өвс тэжээл, ус бэлтгэх нь зүйтэй.\n\n"
                    "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
        items = "\n".join(f"- **{x['soum']}** ({x['aimag']}): {x['distance_km']} км, таамагласан эрсдэл {x['risk_pct']}%"
                          for x in recs[:3])
        return (f"Ирэх сард {soum} суманд «{fc['drought_class']}» төлөв таамаглагдаж байна. "
                f"Эрсдэл багатай ойролцоох сумд:\n{items}\n\nОчих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
    if any(w in q for w in ("чийг", "хөрс", "усалгаа", "услах", "chiig", "hurs", "usalgaa")):
        return (f"{soum} сумын хөрсний чийг одоогоор **{f.get('soil_moisture', 'хэвийн')}**, температур **{f.get('temperature', 'хэвийн')}** байна. "
                f"Сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний {now['rain_last_30d_pct_of_normal']}%, "
                f"ирэх сарын таамаг «{fc['drought_class']}» (хүнд гангийн магадлал {fc['prob_severe_pct']}%) байна.")
    if any(w in q for w in ("хур", "бороо", "тунадас", "hur", "boroo")):
        return (f"{soum} суманд сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний **{now['rain_last_30d_pct_of_normal']}%**, "
                f"90 хоногийнх **{now['rain_last_90d_pct_of_normal']}%** байна. Хөрсний чийг {f.get('soil_moisture', 'хэвийн')}.")
    if any(w in q for w in ("өвс", "тэжээл", "бэлд", "uvs", "tejeel")):
        trend = f" Бэлчээрийн төлөв сүүлийн 16 хоногт {now['pasture_trend_last_16d']}." if now.get("pasture_trend_last_16d") else ""
        return (f"{soum} суманд ирэх сард «{fc['drought_class']}» таамаглагдаж байна (хүнд ган {fc['prob_severe_pct']}%, дунд ган {fc['prob_moderate_pct']}%).{trend} "
                f"Одоогийн бэлчээрийн төлөв (VCI) {now['vci']} тул өвс тэжээлийн нөөцөө эртнээс төлөвлөх нь зүйтэй.")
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
            text, source = _gemini(system, contents, 1024), "gemini"
            chk = check_numbers(text, facts, question)
            if not chk["ok"]:          # нэг удаа засуулж дахин асууна
                fix = (f"Таны хариултад ӨГӨГДӨЛ-д байхгүй тоо байна: {chk['unmatched']}. "
                       "Зөвхөн ӨГӨГДӨЛ-ийн тоог ашиглан хариултаа дахин бич.")
                contents += [{"role": "model", "parts": [{"text": text}]},
                             {"role": "user", "parts": [{"text": fix}]}]
                text, source = _gemini(system, contents, 1024), "gemini_retry"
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


def chat(origin: dict, recs: list, role: str, question: str, history: list, soum_history=None, extra_facts: dict | None = None) -> dict:
    facts = build_facts(origin, recs, role, history=soum_history, n_recs=5)
    if extra_facts:
        facts.update(extra_facts)
    return run_chat(CHAT_SYSTEM_PROMPT, facts, question, history, _fallback_answer)
