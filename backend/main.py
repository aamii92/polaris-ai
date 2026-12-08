"""
Polaris AI — FastAPI backend.
Локал:   cd backend && uvicorn main:app --reload      → http://127.0.0.1:8000/docs
Vercel:  backend хавтсыг Root Directory болгон deploy хийнэ (main.py дахь `app`-ийг автоматаар танина).
"""
import os

from env import load_env
load_env()

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from data import get_store, DataSourceError
from recommend import recommend, DEFAULT_RADIUS_KM
from advisor import advise, chat, run_chat, CLASS_MN, SUGGESTED_QUESTIONS
from general import general_facts, general_fallback, GENERAL_PROMPT, GENERAL_SUGGESTIONS

app = FastAPI(title="Polaris AI API", version="0.1")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"], allow_headers=["*"],
)

@app.exception_handler(DataSourceError)
def data_source_error(_, exc: DataSourceError):
    print("DataSourceError:", exc)
    return JSONResponse(status_code=503, content={"detail": str(exc)})


MAP_FIELDS = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "vci", "class_now",
              "pred_class", "p_severe", "p_moderate", "p30_pct_of_normal", "low_reliability", "target_date"]


def _find(year: int, doy: int, soum_id: str):
    rows = get_store().period(year, doy)
    origin = next((r for r in rows if r["soum_id"] == soum_id), None)
    if origin is None:
        raise HTTPException(404, "Энэ сум/үеийн өгөгдөл олдсонгүй")
    return origin, rows


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/periods")
def periods():
    """Сонгох боломжтой бүх (он, үе) — апп-ын гулсуурт"""
    return get_store().periods()


@app.get("/api/map")
def map_layer(year: int, doy: int):
    """Тухайн үеийн бүх сумын одоогийн ба таамагласан ангилал — газрын зургийг будахад"""
    rows = get_store().period(year, doy)
    return {"classes": CLASS_MN, "soums": [{k: r.get(k) for k in MAP_FIELDS} for r in rows]}


@app.get("/api/soum/{soum_id}")
def soum_detail(soum_id: str, year: int, doy: int,
                radius_km: float = Query(DEFAULT_RADIUS_KM, ge=30, le=500)):
    origin, rows = _find(year, doy, soum_id)
    return {
        "soum": origin,
        "history": [{k: h.get(k) for k in ("doy", "date", "vci", "class_now", "pred_class", "p_severe")}
                    for h in get_store().soum_history(soum_id, year)],
        "recommendations": recommend(origin, rows, radius_km),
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
    res = chat(origin, recs, req.role, q, history, hist)
    res.pop("facts", None)
    return res
