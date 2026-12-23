"""
GenAI зөвлөгөө: ML загварын тоон гаралтыг цэвэр JSON болгон Gemini-д өгч, малчин /
тариаланчид ойлгомжтой монгол хэлээр тайлбар гаргуулна (RAG / pgvector шаардлагагүй).
GEMINI_API_KEY байхгүй бол загварт суурилсан энгийн текст буцаана — апп зогсохгүй.
Hallucination шалгалт: хариултад орсон тоо бүр JSON дахь утгатай таарах ёстой.
"""
import json
import os
import re
import urllib.error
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


CAPITAL = "Улаанбаатар"


def admin_terms(aimag):
    """Улаанбаатар нь аймаг биш НИЙСЛЭЛ ХОТ, түүний хэсгүүд нь сум биш ДҮҮРЭГ."""
    if aimag == CAPITAL:
        return {"unit_type": "дүүрэг", "region_type": "хот", "region_name": "Улаанбаатар хот"}
    return {"unit_type": "сум", "region_type": "аймаг", "region_name": f"{aimag} аймаг" if aimag else None}


def _loc(f: dict, case: str = "at") -> str:
    """'Тариат суманд' / 'Баянгол дүүрэгт' / (case='of') 'сумын' / 'дүүргийн'"""
    district = (f.get("admin") or {}).get("unit_type") == "дүүрэг"
    if case == "of":
        return f"{f['soum']} {'дүүргийн' if district else 'сумын'}"
    return f"{f['soum']} {'дүүрэгт' if district else 'суманд'}"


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
        "admin": admin_terms(origin.get("aimag_name")),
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
            {"soum": x["soum_name"], "aimag": x.get("aimag_name"), "admin": admin_terms(x.get("aimag_name")),
             "distance_km": x["distance_km"],
             "forecast_class": CLASS_MN.get(x.get("pred_class")), "risk_pct": x["risk_pct"],
             "rain_last_30d_pct_of_normal": x.get("rain_pct_of_normal"),
             **({"livestock_sheep_units_per_km2": x["livestock_per_km2"], "livestock_load": x.get("livestock_level")}
                if x.get("livestock_per_km2") is not None else {})}
            for x in recs[:n_recs]]
    import livestock
    ls = livestock.get(origin.get("soum_id"))
    if ls:
        facts["livestock"] = {"census_year": ls.get("year"), "total_head": ls.get("total"),
                              "sheep": ls.get("sheep"), "goat": ls.get("goat"), "horse": ls.get("horse"),
                              "cattle": ls.get("cattle"), "camel": ls.get("camel"), "yak": ls.get("yak"),
                              "sheep_units_per_km2": None if ls.get("density") is None else round(ls["density"], 1),
                              "load_vs_other_soums": ls.get("level")}
    return facts


def _weather_line(f: dict) -> str:
    w = f.get("live_weather")
    if not w:
        return ""
    n = w["now"]
    days = w.get("next_5_days") or []
    line = (f"**Өнөөдрийн цаг агаар:** {n['temp_c']}°C (мэдрэгдэх {n['feels_like_c']}°C), чийгшил {n['humidity_pct']}%, "
            f"салхи {n['wind_ms']} м/с.")
    kind = w.get("precip_kind_next_5_days")
    if days and kind and kind != "орохгүй":
        snow = sum(x.get("snow_cm") or 0 for x in days)
        extra = f", нийт {round(snow, 1)} см цас" if snow else ""
        line += f" Ойрын 5 хоногт {kind} орно гэж таамаглаж байна (нийт {w['precip_total_next_5_days_mm']} мм{extra})."
    elif days:
        line += " Ойрын 5 хоногт хур тунадас орохгүй гэж таамаглаж байна."
    alerts = w.get("alerts_next_16_days") or []
    if alerts:
        parts = []
        for a in alerts[:4]:
            m, dd = int(a["date"][5:7]), int(a["date"][8:10])
            detail = (f", {a['snow_cm']} см цас" if a.get("snow_cm") else "") + (f", салхи {a['wind_ms']} м/с" if a.get("wind_ms") else "") \
                + (f", {a['min_c']}°C" if a.get("min_c") is not None else "") + (f", {a['max_c']}°C" if a.get("max_c") is not None else "")
            parts.append(f"{m}-р сарын {dd}: {a['type']}{detail}" + ("" if a["reliable"] else " (өөрчлөгдөж болно)"))
        line += "\n\n**⚠️ Ирэх 16 хоногийн сэрэмжлүүлэг:** " + "; ".join(parts) + ". Албан ёсны мэдээг ЦУОШГ-аас тодруулна уу."
    elif w.get("alerts_next_16_days") is not None:
        line += " Ирэх 16 хоногт цасан шуурга, хүчтэй хүйтрэл таамаглагдаагүй байна."
    return line


def _fallback_text(f: dict) -> str:
    now, fc = f["now"], f["forecast"]
    region = (f.get("admin") or {}).get("region_name")
    aimag = f" ({region})" if region else ""
    lines = [f"**Одоогийн байдал:** {_loc(f)}{aimag} одоогоор «{now['drought_class']}» төлөвтэй "
             f"(бэлчээрийн төлөв VCI {now['vci']}). Сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний {now['rain_last_30d_pct_of_normal']}% байна.",
             f"**Ирэх сарын таамаг:** «{fc['drought_class']}», хүнд ган болох магадлал {fc['prob_severe_pct']}%, дунд ган {fc['prob_moderate_pct']}%."]
    if f.get("recommended_soums"):
        lines.append("**Эрсдэл багатай ойролцоох сум, дүүрэг:** " + ", ".join(
            f"{x['soum']} ({x['admin']['region_name']}, {x['distance_km']} км, эрсдэл {x['risk_pct']}%)" for x in f["recommended_soums"]))
    wl = _weather_line(f)
    if wl:
        lines.append(wl)
    st = f.get("season_today")
    if st and not st.get("model_covers_today"):
        lines.insert(0, f"**{st['season']}:** Одоо ургалтын улирал (5–9-р сар) биш тул доорх ган гачгийн мэдээлэл өмнөх ургалтын улирлынх. "
                        f"{st['season_note'].split('.')[0]}.")
    return "\n\n".join(lines)


GEMINI_STATUS = {"last_ok": None, "last_error": None, "model_used": None}   # /api/health-д харуулна (key хэзээ ч харагдахгүй)


class GeminiError(RuntimeError):
    pass


# Үндсэн загвар ачаалалтай (503), квот дууссан (429) эсвэл олдохгүй (404) бол дараагийн загвар руу шилжинэ
FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
_RETRY_CODES = {404, 429, 500, 503}


_COOLDOWN_SEC = 600          # 503/429 өгсөн загварыг 10 минут алгасна
_BAD_UNTIL: dict = {}


def _gemini(system: str, contents: list, max_tokens: int = 800) -> str:
    import time as _t
    primary = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
    order = [primary] + [m for m in FALLBACK_MODELS if m != primary]
    last_good = GEMINI_STATUS.get("model_used")
    if last_good in order:                       # сүүлд ажилласан загварыг түрүүлж оролдоно
        order = [last_good] + [m for m in order if m != last_good]
    now = _t.time()
    ready = [m for m in order if _BAD_UNTIL.get(m, 0) <= now] or order
    errors = []
    for model in ready:
        try:
            text = _gemini_once(model, system, contents, max_tokens)
            GEMINI_STATUS["model_used"] = model
            _BAD_UNTIL.pop(model, None)
            return text
        except GeminiError as e:
            errors.append(f"{model}: {e}")
            code = getattr(e, "code", None)
            if code in _RETRY_CODES:
                _BAD_UNTIL[model] = _t.time() + _COOLDOWN_SEC
                continue
            break              # key буруу г.м. — бусад загвар ч ажиллахгүй
    GEMINI_STATUS["last_error"] = " | ".join(errors)[:600]
    raise GeminiError(GEMINI_STATUS["last_error"])


def _gemini_once(model: str, system: str, contents: list, max_tokens: int) -> str:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise GeminiError("GEMINI_API_KEY тохируулаагүй байна (backend/.env эсвэл Vercel-ийн Environment Variables)")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": max(max_tokens, 4096)},
    }
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            data = json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="ignore")
        try:
            detail = json.loads(detail)["error"]["message"]
        except Exception:
            detail = detail[:300]
        hint = {400: "key буруу эсвэл хүсэлт буруу", 403: "key-д эрх алга / энэ бүсэд хориглосон",
                404: f"'{model}' загвар олдсонгүй — GEMINI_MODEL-ийг шалгана уу",
                429: "үнэгүй хязгаар (квот) дууссан — түр хүлээх эсвэл шинэ key"}.get(e.code, "")
        err = GeminiError(f"HTTP {e.code} {hint}: {detail}")
        err.code = e.code
        raise err from e
    except (urllib.error.URLError, TimeoutError) as e:
        err = GeminiError(f"Gemini руу холбогдож чадсангүй: {getattr(e, 'reason', e)}")
        err.code = 503
        raise err from e
    cand = (data.get("candidates") or [{}])[0]
    parts = (cand.get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        err = GeminiError(f"Gemini хоосон хариу өгсөн (finishReason={cand.get('finishReason')}, block={data.get('promptFeedback')})")
        err.code = 500
        raise err
    import time as _t
    GEMINI_STATUS["last_ok"] = _t.strftime("%Y-%m-%d %H:%M:%S")
    GEMINI_STATUS["last_error"] = None
    return text


def gemini_selftest() -> dict:
    """Богино туршилтын дуудлага — key, загвар, квот зөв эсэхийг шалгана"""
    try:
        t = _gemini("Зөвхөн 'OK' гэж хариул.", [{"role": "user", "parts": [{"text": "Туршилт"}]}], 50)
        return {"ok": True, "reply": t[:40], "model_used": GEMINI_STATUS.get("model_used")}
    except Exception as e:
        return {"ok": False, "error": str(e)}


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
        yield abs(float(obj))          # −22°C → текстэд "22" гэж уншигдана
    elif isinstance(obj, str):
        for m in re.findall(r"\d+(?:\.\d+)?", obj):     # огноо гэх мэт текст доторх тоо
            yield float(m)


# Домэйны тогтмол утгууд: VCI (0–100, босго 20/40), MODIS 16 хоног, хур тунадас 30/90 хоног, 100% анхааруулга
_DOMAIN_NUMBERS = {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 7.0, 10.0, 14.0, 15.0, 16.0, 20.0, 30.0, 32.0, 40.0, 90.0, 100.0}


def _norm_name(s) -> str:
    return re.sub(r"[\s\-]", "", str(s or "").lower())


def _entities(obj, out=None):
    """ӨГӨГДӨЛ доторх {soum, aimag} бүхий хэсэг бүр → (аймаг, сум, тухайн хэсгийн ӨӨРИЙН тоонууд).
    Дотор нь байгаа өөр сумын хэсэг (жишээ нь recommended_soums)-ийг тусад нь тооцно."""
    out = [] if out is None else out
    if isinstance(obj, dict):
        if obj.get("soum") and obj.get("aimag"):
            own = {k: v for k, v in obj.items()
                   if not (isinstance(v, dict) and v.get("soum")) and
                   not (isinstance(v, list) and any(isinstance(x, dict) and x.get("soum") for x in v))}
            out.append((_norm_name(obj["aimag"]), _norm_name(obj["soum"]), set(_all_numbers(own))))
        for v in obj.values():
            _entities(v, out)
    elif isinstance(obj, list):
        for v in obj:
            _entities(v, out)
    return out


_ENTITY_RE = re.compile(r"([А-ЯЁӨҮ][а-яёөү]+(?:-[А-ЯЁӨҮа-яёөү][а-яёөү]+)?)\s+(?:аймгийн|хотын|нийслэлийн)\s+"
                        r"([А-ЯЁӨҮ][а-яёөү]+(?:-[А-ЯЁӨҮа-яёөү][а-яёөү]+)?)")


def _misattributed(text: str, facts: dict, allowed_extra: set) -> list:
    """"X аймгийн Y сум ... <тоо>" — тоо нь өөр сумынх бөгөөд Y-ийнх биш бол алдаа (ижил нэртэй сумдыг андуурах)."""
    ents = _entities(facts)
    if len(ents) < 2:
        return []
    bad = []
    for sentence in re.split(r"(?<=[.!?;\n])", text):
        ms = list(_ENTITY_RE.finditer(sentence))
        for i, m in enumerate(ms):
            a, so = _norm_name(m.group(1)), _norm_name(m.group(2))
            mine = [e for e in ents if a == e[0] and so.startswith(e[1])]
            if not mine:
                continue
            own = set().union(*(e[2] for e in mine))
            others = set().union(*(e[2] for e in ents if e not in mine))
            window = sentence[m.end(): ms[i + 1].start() if i + 1 < len(ms) else len(sentence)]
            for x in re.findall(r"\d+(?:[.,]\d+)?", window):
                n = float(x.replace(",", "."))
                if n in others and n not in own and n not in allowed_extra:
                    bad.append(f"{m.group(1)} аймгийн {m.group(2)}: {x}")
    return bad


def check_numbers(text: str, facts: dict, extra: str = "") -> dict:
    """Хариулт дахь тоо бүр JSON-д (эсвэл хэрэглэгчийн асуулт, домэйны тогтмолд) байгаа эсэх,
    мөн тоо нь зөв сумтайгаа холбогдсон эсэх (ижил нэртэй сумдыг андуурахаас сэргийлнэ)."""
    allowed = set(_all_numbers(facts)) | set(_all_numbers(extra)) | _DOMAIN_NUMBERS
    # мянгатын тусгаарлагч ("152,300", "152 300") → 152300 (малын тоо г.м. том тоо)
    text = re.sub(r"(?<=\d)[,\u00a0\u202f ](?=\d{3}(?!\d))", "", text)
    found = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", text)]
    bad = sorted({n for n in found if n not in allowed})
    wrong = _misattributed(text, facts, set(_all_numbers(extra)) | _DOMAIN_NUMBERS)
    return {"numbers_in_text": len(found), "unmatched": bad, "misattributed": wrong, "ok": not bad and not wrong}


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
1. Хэрэглэгчийн яг асуусан зүйлд ЭХНИЙ ӨГҮҮЛБЭРЭЭРЭЭ шууд, тодорхой хариул (ерөнхий загвар давтахгүй). Дараа нь ӨГӨГДӨЛ-өөс холбогдох баримтаар 1–3 өгүүлбэр тайлбарлаж, хэрэгтэй бол 2–4 богино цэгээр практик зөвлөмж өг. Хариултыг ингэж зохио: (а) шууд хариулт; (б) **Яагаад** — өгөгдлийн 2–3 баримт; (в) **Юу хийх вэ** — 3–4 тодорхой, хэрэгжүүлэхуйц алхам (хэзээ, юуг хийх); (г) шаардлагатай бол нэг өгүүлбэр: таамаг 100% биш. Нийт 220 үгээс хэтрүүлэхгүй, хоосон ерөнхий үг бүү хэл — малчин, тариаланч шууд хэрэгжүүлж болох мэдээлэл өг.
2. Асуултын сэдэвт тохирох талбарыг заавал ашигла:
   - Хур тунадас асуувал: rain_last_30d_pct_of_normal, rain_last_90d_pct_of_normal
   - Хөрсний чийг/усалгаа асуувал: soil_moisture, temperature, rain_last_30d_pct_of_normal, forecast
   - Бэлчээрийн өөрчлөлт/өвс тэжээл асуувал: vci, pasture_trend_last_16d, forecast, soil_moisture
   - Нүүдэл/отор асуувал: recommended_soums-аас эхний 2–3 сумыг аймаг, зай (км), эрсдэл (%), хур тунадастай нь дурд. Хоосон бол ойролцоо эрсдэл багатай сум олдсонгүй гээд байгаа газартаа бэлтгэх зөвлөгөө өг. Төгсгөлд нь "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой" гэж бич.
   - Малын тоо, бэлчээрийн ачаалал асуувал: livestock (ҮСХ-ны census_year оны тооллого). recommended_soums-ийн livestock_load (бага/дунд/их) нь бэлчээрийн ачааллыг харуулна — нүүх газар санал болгохдоо "мал цөөнтэй, бэлчээрийн ачаалал бага" гэж дурдаж болно. Сарлаг нь үхэрт багтдаг.
   - Ижил нэртэй сум олон байвал (жишээ нь Ховд, Баян-Өлгий, Говь-Алтайн Алтай) сум бүрийг АЙМАГТАЙ нь хамт нэрлэ, тоо бүрийг яг өөрийн сумтай нь холбо. "Хамгийн олон/их" гэж харьцуулбал asked_soums_livestock_most_first-ийн дарааллыг ашигла.
   - Өөр аймаг/сумын тухай асууж asked_aimags эсвэл asked_soums ирсэн бол тэр өгөгдлөөр шууд хариул.
2.1. ӨГӨГДӨЛ-д дараах нэмэлт мэдээлэл байж болно, тэдгээрийг ЭРЧМИЙГ ашигла:
   - live_weather.alerts_next_16_days: ирэх 16 хоногийн сэрэмжлүүлэг (цасан шуурга, их цас, хүйтний эрч, хүчтэй салхи, халуун, их бороо).
     Цас, шуурга, хүйтэн, салхи, зуд, отор гарах цагийн талаар асуувал эхлээд үүнийг огноотой нь хэл. Хоосон бол "ирэх 16 хоногт ийм аюул таамаглагдаагүй" гэж хэл.
     reliable = false бол "10 хоногоос хойшх тул өөрчлөгдөж болно" гэж заавал нэм.
   - live_weather: өнөөдрийн бодит цаг агаар ба 5 хоногийн таамаг. Цаг агаар, салхи, халуун, бороо, усалгаа, мал бэлчээх цагийн талаар асуувал үүнийг ашигла. Ган гачгийн таамгаас ТУСДАА гэдгийг ялга. Ойрын 5 хоногт бороо ороход ургамалд ач холбогдол багатай гэдгийг тайлбарлаж болно.
   - country_ranking: улсын хэмжээнд эрсдэлийн эрэмбэ (1 = хамгийн өндөр). aimag_summary: аймгийн бусад сумдын байдал. nearest_soums_forecast: ойролцоох сумдын таамаг.
   - pasture_vci_recent: бэлчээрийн төлөвийн сүүлийн хэдэн үеийн утга — хандлага (сайжирч/муудаж байгаа)-г хэл.
   - seasonal_focus: энэ сарын ажлын чиглэл — зөвлөгөөгөө үүнтэй уяж өг.
   Хэрэв асуулт олон зүйл хамарсан бол хамгийн чухлыг нь түрүүлж хариул.
2.2. ХОТ, ДҮҮРЭГ: admin.unit_type = "дүүрэг" бол Улаанбаатар нь АЙМАГ БИШ, нийслэл ХОТ; Баянгол, Баянзүрх, Сүхбаатар, Хан-Уул, Сонгинохайрхан, Чингэлтэй, Налайх, Багануур, Багахангай нь СУМ БИШ, ДҮҮРЭГ юм.
   Тэдгээрийг "сум", "аймаг" гэж бүү дуудаж, "дүүрэг", "хот" гэж дууд. Бусад нь "сум", "аймаг".
2.3. УЛИРАЛ: season_today (хэрэв байвал) нь өнөөдрийн улирал. Өвөл (12–2-р сар) бол "бороо" гэж хэзээ ч бүү хэл — "цас", "цасан бүрхүүл", "хүйтэн" гэж хэл. Хавар, намар бол "бороо, цас". Зун бол "бороо".
   Ган гачгийн таамаг зөвхөн 5–9-р сард хийгддэг: model_covers_today = false бол өгөгдөл нь өмнөх ургалтын улирлынх гэдгийг товч хэлээд, одоогийн улирлын онцлогт (season_note, seasonal_focus) тохирсон зөвлөгөө өг.
   Зудын эрсдэлийг энэ систем таамагладаггүй. Харин live_weather.alerts_next_16_days-д байгаа цасан шуурга, хүйтний сэрэмжлүүлгийг хэлж болно;
   албан ёсны мэдээг ЦУОШГ-аас тодруулахыг сануул.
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
    at, of_ = _loc(f), _loc(f, "of")
    soum = f["soum"]
    if f.get("live_weather") and any(w in q for w in ("цаг агаар", "цаг уур", "салхи", "хэм", "халуун", "хүйтэн", "цас", "шуурга",
                                                      "зуд", "tsag agaar", "salhi", "tsas", "shuurga")):
        return _weather_line(f)
    if f.get("role") == "herder" and any(w in q for w in ("нүү", "отор", "хаашаа", "хаа", "nuu", "otor")):
        recs = f.get("recommended_soums") or []
        if not recs:
            return ("Ойролцоо эрсдэл багатай сум олдсонгүй. Байгаа газартаа өвс тэжээл, ус бэлтгэх нь зүйтэй.\n\n"
                    "Очих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
        items = "\n".join(f"- **{x['soum']}** ({x['admin']['region_name']}): {x['distance_km']} км, таамагласан эрсдэл {x['risk_pct']}%"
                          for x in recs[:3])
        return (f"Ирэх сард {at} «{fc['drought_class']}» төлөв таамаглагдаж байна. "
                f"Эрсдэл багатай ойролцоох сум, дүүрэг:\n{items}\n\nОчих газрынхаа засаг даргатай урьдчилан тохиролцоорой.")
    if any(w in q for w in ("чийг", "хөрс", "усалгаа", "услах", "chiig", "hurs", "usalgaa")):
        return (f"{of_} хөрсний чийг одоогоор **{f.get('soil_moisture', 'хэвийн')}**, температур **{f.get('temperature', 'хэвийн')}** байна. "
                f"Сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний {now['rain_last_30d_pct_of_normal']}%, "
                f"ирэх сарын таамаг «{fc['drought_class']}» (хүнд гангийн магадлал {fc['prob_severe_pct']}%) байна.")
    if any(w in q for w in ("хур", "бороо", "тунадас", "hur", "boroo")):
        return (f"{at} сүүлийн 30 хоногийн хур тунадас хэвийн хэмжээний **{now['rain_last_30d_pct_of_normal']}%**, "
                f"90 хоногийнх **{now['rain_last_90d_pct_of_normal']}%** байна. Хөрсний чийг {f.get('soil_moisture', 'хэвийн')}.")
    if any(w in q for w in ("өвс", "тэжээл", "бэлд", "uvs", "tejeel")):
        trend = f" Бэлчээрийн төлөв сүүлийн 16 хоногт {now['pasture_trend_last_16d']}." if now.get("pasture_trend_last_16d") else ""
        return (f"{at} ирэх сард «{fc['drought_class']}» таамаглагдаж байна (хүнд ган {fc['prob_severe_pct']}%, дунд ган {fc['prob_moderate_pct']}%).{trend} "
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
            text, source = _gemini(system, contents, 2500), "gemini"
            chk = check_numbers(text, facts, question)
            if not chk["ok"]:          # нэг удаа засуулж дахин асууна
                fix = ""
                if chk["unmatched"]:
                    fix += f"Таны хариултад ӨГӨГДӨЛ-д байхгүй тоо байна: {chk['unmatched']}. "
                if chk.get("misattributed"):
                    fix += (f"Тоог буруу сумтай холбосон байна: {chk['misattributed']}. "
                            "Тоо бүрийг ӨГӨГДӨЛ-д яг тэр аймаг, сумын дор бичигдсэн утгаар нь бич. ")
                fix += "Зөвхөн ӨГӨГДӨЛ-ийн тоог ашиглан хариултаа дахин бич."
                contents += [{"role": "model", "parts": [{"text": text}]},
                             {"role": "user", "parts": [{"text": fix}]}]
                text, source = _gemini(system, contents, 2500), "gemini_retry"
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
