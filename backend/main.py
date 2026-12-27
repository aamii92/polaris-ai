"""
Polaris AI — FastAPI backend.
Локал:   cd backend && uvicorn main:app --reload      → http://127.0.0.1:8000/docs
Vercel:  backend хавтсыг Root Directory болгон deploy хийнэ (main.py дахь `app`-ийг автоматаар танина).
"""
import os

from env import load_env
load_env()

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from data import get_store, DataSourceError
from livestock import get as livestock_get
from recommend import recommend, DEFAULT_RADIUS_KM, risk_score
from context import build_context
from advisor import advise, chat, run_chat, build_facts, CLASS_MN, SUGGESTED_QUESTIONS
from push import PushError, public_key as push_public_key, subscribe as push_subscribe, unsubscribe as push_unsubscribe
from general import general_facts, general_fallback, find_mentions, GENERAL_PROMPT, GENERAL_SUGGESTIONS

from voice import router as voice_router
from nomad import router as nomad_router

app = FastAPI(title="Polaris AI API", version="0.1")
app.include_router(voice_router)
app.include_router(nomad_router)
app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"], allow_headers=["*"],
)

@app.exception_handler(DataSourceError)
def data_source_error(_, exc: DataSourceError):
    print("DataSourceError:", exc)
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(PushError)
def push_error(_, exc: PushError):
    return JSONResponse(status_code=exc.status, content={"detail": str(exc)})


MAP_FIELDS = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "vci", "class_now",
              "pred_class", "p_severe", "p_moderate", "p30_pct_of_normal", "low_reliability", "target_date"]


def _find(year: int, doy: int, soum_id: str):
    rows = get_store().period(year, doy)
    origin = next((r for r in rows if r["soum_id"] == soum_id), None)
    if origin is None:
        raise HTTPException(404, "Энэ сум/үеийн өгөгдөл олдсонгүй")
    return origin, rows


@app.get("/api/health")
def health(check_gemini: bool = False):
    """check_gemini=true бол Gemini-г богино туршилтаар шалгана (key хэзээ ч харагдахгүй)"""
    from advisor import GEMINI_STATUS, gemini_selftest
    out = {"ok": True,
           "gemini": {"key_set": bool(os.getenv("GEMINI_API_KEY")),
                      "model": os.getenv("GEMINI_MODEL", "gemini-flash-latest"),
                      "last_ok": GEMINI_STATUS["last_ok"], "last_error": GEMINI_STATUS["last_error"]}}
    if check_gemini:
        out["gemini"]["selftest"] = gemini_selftest()
    return out


@app.get("/api/periods")
def periods(response: Response):
    """Сонгох боломжтой бүх (он, үе) — апп-ын гулсуурт"""
    response.headers["Cache-Control"] = "public, max-age=3600"
    return get_store().periods()


@app.get("/api/map")
def map_layer(year: int, doy: int, response: Response):
    """Тухайн үеийн бүх сумын одоогийн ба таамагласан ангилал — газрын зургийг будахад"""
    response.headers["Cache-Control"] = "public, max-age=3600"
    rows = get_store().period(year, doy)
    return {"classes": CLASS_MN, "soums": [{k: r.get(k) for k in MAP_FIELDS} for r in rows]}


@app.get("/api/soum/{soum_id}")
def soum_detail(soum_id: str, year: int, doy: int, response: Response,
                radius_km: float = Query(DEFAULT_RADIUS_KM, ge=30, le=500)):
    response.headers["Cache-Control"] = "public, max-age=3600"
    origin, rows = _find(year, doy, soum_id)
    return {
        "soum": origin,
        "history": [{k: h.get(k) for k in ("doy", "date", "vci", "class_now", "pred_class", "p_severe")}
                    for h in get_store().soum_history(soum_id, year)],
        "recommendations": recommend(origin, rows, radius_km),
        "livestock": livestock_get(soum_id),
    }


class AdviceRequest(BaseModel):
    soum_id: str
    year: int
    doy: int
    role: str = "herder"          # herder | farmer
    radius_km: float = DEFAULT_RADIUS_KM


@app.post("/api/advice")
def advice(req: AdviceRequest):
    if req.role not in ("herder", "farmer"):
        raise HTTPException(400, "role нь herder эсвэл farmer байна")
    origin, rows = _find(req.year, req.doy, req.soum_id)
    return advise(origin, recommend(origin, rows, req.radius_km), req.role)


class ChatMessage(BaseModel):
    role: str          # user | assistant
    text: str


class ChatRequest(BaseModel):
    soum_id: str | None = None      # хоосон бол ерөнхий (улсын) горим
    year: int
    doy: int
    role: str = "herder"
    question: str
    history: list[ChatMessage] = []
    radius_km: float = DEFAULT_RADIUS_KM


@app.get("/api/chat/suggestions")
def chat_suggestions(role: str = "herder", general: bool = False):
    src = GENERAL_SUGGESTIONS if general else SUGGESTED_QUESTIONS
    return src.get(role, src["herder"])


@app.post("/api/chat")
def chat_endpoint(req: ChatRequest):
    q = req.question.strip()
    if not q:
        raise HTTPException(400, "Асуултаа бичнэ үү")
    if len(q) > 500:
        raise HTTPException(400, "Асуулт хэт урт байна (500 тэмдэгтээс бага)")
    if req.role not in ("herder", "farmer"):
        raise HTTPException(400, "role нь herder эсвэл farmer байна")
    history = [m.model_dump() for m in req.history[-6:]]
    if not req.soum_id:
        rows = get_store().period(req.year, req.doy)
        if not rows:
            raise HTTPException(404, "Энэ үеийн өгөгдөл олдсонгүй")
        facts = general_facts(rows, q, req.role, req.radius_km, get_store().soum_history)
        res = run_chat(GENERAL_PROMPT, facts, q, history, general_fallback)
        res.pop("facts", None)
        return res
    origin, rows = _find(req.year, req.doy, req.soum_id)
    recs = recommend(origin, rows, req.radius_km) if req.role == "herder" else []
    hist = get_store().soum_history(req.soum_id, req.year)
    # Хэрэглэгч сонгосон сумаасаа өөр аймаг/сумын талаар асуусан бол нэмэлт өгөгдөл хавсаргана
    extra = {}
    try:
        extra.update(build_context(origin, rows, hist, req.role, req.radius_km))
    except Exception as e:      # нэмэлт контекст алдаатай болсон ч чат зогсохгүй
        print("context error:", e)
    hit_aimags, hit_soums = find_mentions(q, rows)
    other_soums = [r for r in hit_soums if r["soum_id"] != req.soum_id]
    if other_soums:
        extra["asked_soums"] = [
            build_facts(r, recommend(r, rows, req.radius_km) if req.role == "herder" else [], req.role, n_recs=3)
            for r in other_soums[:2]
        ]
    other_aimags = [a for a in hit_aimags if a != origin.get("aimag_name")]
    if other_aimags:
        extra["asked_aimags"] = [{
            "aimag": a,
            "soums": [{"soum": r["soum_name"], "forecast_class": CLASS_MN.get(r.get("pred_class")),
                       "risk_pct": round(risk_score(r) * 100)}
                      for r in sorted([x for x in rows if x.get("aimag_name") == a], key=risk_score, reverse=True)[:10]],
        } for a in other_aimags[:1]]
    res = chat(origin, recs, req.role, q, history, hist, extra_facts=extra or None)
    res.pop("facts", None)
    return res


# ---------------- Утасны мэдэгдэл (Web Push) ----------------
class PushSubscribeRequest(BaseModel):
    subscription: dict
    soum_id: str
    drought: bool = True
    weather: bool = True
    role: str = "herder"


class PushUnsubscribeRequest(BaseModel):
    endpoint: str


@app.get("/api/push/key")
def push_key():
    return {"public_key": push_public_key()}


@app.post("/api/push/subscribe")
def push_subscribe_endpoint(req: PushSubscribeRequest):
    return push_subscribe(req.subscription, req.soum_id, req.drought, req.weather, req.role)


@app.post("/api/push/unsubscribe")
def push_unsubscribe_endpoint(req: PushUnsubscribeRequest):
    return push_unsubscribe(req.endpoint)
