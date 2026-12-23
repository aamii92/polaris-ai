"""
Сум бүрийн малын тоо (ҮСХ-ны жил бүрийн тооллого, 1212.mn).
Өгөгдөл: backend/livestock.json — scripts/update_livestock.py үүсгэнэ (жилд нэг удаа шинэчилнэ).
Файл байхгүй бол бүх функц None буцааж, нүүдлийн оноо хуучин 3 хүчин зүйлээрээ бодогдоно.

Бэлчээрийн ачаалал = хонин толгой / км² (бод: тэмээ 5, адуу 7, үхэр 6, хонь 1, ямаа 0.9).
Сарлаг нь ҮСХ-ны "үхэр"-т багтдаг тул хонин толгойд давхар тооцохгүй.
"""
import json
from functools import lru_cache
from pathlib import Path

PATH = Path(__file__).resolve().parent / "livestock.json"
SHEEP_UNITS = {"camel": 5, "horse": 7, "cattle": 6, "sheep": 1, "goat": 0.9}


@lru_cache(maxsize=1)
def _load():
    try:
        with open(PATH, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d.get("soums"), dict) and d["soums"] else None
    except (OSError, ValueError):
        return None


def available() -> bool:
    return _load() is not None


def meta():
    d = _load()
    return None if d is None else {"year": d.get("year"), "source": d.get("source")}


def level(pct):
    """Улсын бусад сумтай харьцуулсан ачаалал: доод 1/3 → бага, дээд 1/3 → их"""
    if pct is None:
        return None
    return "бага" if pct < 1 / 3 else "их" if pct > 2 / 3 else "дунд"


def get(soum_id: str):
    d = _load()
    if d is None:
        return None
    s = d["soums"].get(soum_id)
    if not s:
        return None
    return {**s, "year": d.get("year"), "level": level(s.get("density_pct")), "source": d.get("source")}
