"""Nomad prototype: Gemini may rank known demo activities, not invent venues."""
import json
import os
from typing import Literal
from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from advisor import _gemini_once

router = APIRouter()

CATALOG = {
    "Архангай": [("ark-dairy", "food", True), ("ark-ger", "life", True), ("ark-pasture", "life", False)],
    "Өвөрхангай": [("uv-felt", "craft", True), ("uv-ger", "life", True), ("uv-steppe", "life", False)],
    "Хөвсгөл": [("kh-story", "life", True), ("kh-craft", "craft", True), ("kh-dairy", "food", True)],
}

class NomadRequest(BaseModel):
    region: Literal["Архангай", "Өвөрхангай", "Хөвсгөл"]
    days: int = Field(ge=1, le=3)
    interest: Literal["all", "food", "craft", "life"]
    conditions: Literal["unknown", "normal", "caution"]


def rank_plan(req: NomadRequest, gemini=None):
    candidates = [dict(id=i, category=t, indoor=inside) for i,t,inside in CATALOG[req.region]
                  if req.conditions != "caution" or inside]
    candidates.sort(key=lambda c: (c["category"] != req.interest, req.conditions == "unknown" and not c["indoor"]))
    ids = [c["id"] for c in candidates]
    fallback = {"source": "rules", "ids": ids}
    if not ids or len(ids) < 2 or (gemini is None and not os.getenv("GEMINI_API_KEY")):
        return fallback
    try:
        facts = {**req.model_dump(), "candidates": candidates}
        payload = [{"role": "user", "parts": [{"text": json.dumps(facts, ensure_ascii=False)}]}]
        prompt = ("Rank these demo cultural activities for a culturally respectful itinerary. "
                  "Prefer the stated interest, indoor activities if conditions are unknown, and variety. "
                  "Return a JSON array of all candidate IDs in suggested order only. "
                  "Do not invent places, availability, forecasts, prices, or activities.")
        call = gemini or (lambda system, contents: _gemini_once(
            os.getenv("GEMINI_MODEL", "gemini-flash-latest"), system, contents, 100))
        raw = call(prompt, payload).strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        ordered = json.loads(raw)
        if isinstance(ordered, list) and all(isinstance(i, str) for i in ordered) and len(ordered) == len(ids) and set(ordered) == set(ids):
            return {"source": "gemini", "ids": ordered}
    except Exception:
        pass
    return fallback


@router.post("/api/nomad/plan")
def plan(req: NomadRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return rank_plan(req)
