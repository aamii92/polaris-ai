"""
Өгөгдлийн эх сурвалж: SUPABASE_URL тохируулсан бол Supabase-ээс, үгүй бол
data/processed/predictions.csv-ээс уншина (локал хөгжүүлэлтэд).
Зөвхөн стандарт сан ашиглана — Vercel дээр хөнгөн ажиллана.
"""
import csv
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from functools import lru_cache
from pathlib import Path

NUM_FIELDS = ["center_lat", "center_lon", "year", "doy", "target_doy", "vci", "class_now",
              "p30_pct_of_normal", "p90_pct_of_normal", "swvl1_z", "t2m_z", "low_reliability",
              "y_vci", "y_class", "pred_class", "p_normal", "p_moderate", "p_severe", "pred_vci"]
COLUMNS = ["soum_id", "soum_name", "aimag_name", "date", "target_date", "split"] + NUM_FIELDS


def _num(v):
    if v is None or v == "" or v == "nan":
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return v
    return int(f) if f.is_integer() and abs(f) < 1e6 else f


def _clean(row: dict) -> dict:
    return {k: (_num(v) if k in NUM_FIELDS else v) for k, v in row.items() if k in COLUMNS}


class CsvStore:
    def __init__(self, path: Path):
        with open(path, encoding="utf-8") as f:
            self.rows = [_clean(r) for r in csv.DictReader(f)]
        self.by_period, self.by_soum = {}, {}
        for r in self.rows:
            self.by_period.setdefault((r["year"], r["doy"]), []).append(r)
            self.by_soum.setdefault(r["soum_id"], []).append(r)

    def periods(self):
        seen = {(r["year"], r["doy"]): r["date"] for r in self.rows}
        return [{"year": y, "doy": d, "date": seen[(y, d)]} for (y, d) in sorted(seen)]

    def period(self, year: int, doy: int):
        return self.by_period.get((year, doy), [])

    def soum_history(self, soum_id: str, year: int):
        return sorted([r for r in self.by_soum.get(soum_id, []) if r["year"] == year], key=lambda r: r["doy"])


class DataSourceError(RuntimeError):
    """Өгөгдлийн эх сурвалжтай (Supabase) холбогдож чадаагүй"""


def supabase_headers(key: str) -> dict:
    """Шинэ (sb_publishable_/sb_secret_) key-г зөвхөн apikey толгойд, хуучин JWT key-г хоёуланд нь"""
    h = {"apikey": key}
    if not key.startswith("sb_"):
        h["Authorization"] = f"Bearer {key}"
    return h


class SupabaseStore:
    def __init__(self, url: str, key: str):
        self.base = url.rstrip("/") + "/rest/v1/"
        self.headers = supabase_headers(key)
        self._periods_cached = lru_cache(maxsize=1)(self._fetch_periods)
        self._period_cached = lru_cache(maxsize=64)(self._fetch_period)
        self._history_cached = lru_cache(maxsize=256)(self._fetch_history)

    def _get(self, table: str, params: dict):
        q = urllib.parse.urlencode(params)
        req = urllib.request.Request(self.base + table + "?" + q, headers=self.headers)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return [_clean(x) for x in json.loads(r.read())]
        except urllib.error.HTTPError as e:
            raise DataSourceError(f"Supabase {e.code} алдаа: {e.read().decode(errors='ignore')[:200]}") from e
        except urllib.error.URLError as e:
            host = urllib.parse.urlparse(self.base).hostname
            raise DataSourceError(f"Supabase ({host}) руу холбогдож чадсангүй: {e.reason}. "
                                  "SUPABASE_URL зөв эсэх, интернэт холболтоо шалгана уу.") from e

    def _fetch_periods(self):
        return self._get("periods", {"select": "year,doy,date", "order": "year,doy"})

    def _fetch_period(self, year: int, doy: int):
        return self._get("predictions", {"select": "*", "year": f"eq.{year}", "doy": f"eq.{doy}"})

    def _fetch_history(self, soum_id: str, year: int):
        return self._get("predictions", {"select": "*", "soum_id": f"eq.{soum_id}",
                                         "year": f"eq.{year}", "order": "doy"})

    def periods(self):
        return self._periods_cached()

    def period(self, year: int, doy: int):
        return self._period_cached(year, doy)

    def soum_history(self, soum_id: str, year: int):
        return self._history_cached(soum_id, year)


@lru_cache
def get_store():
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_ANON_KEY")
    if url and key:
        return SupabaseStore(url, key)
    default = Path(__file__).resolve().parents[1] / "data" / "processed" / "predictions.csv"
    return CsvStore(Path(os.getenv("PREDICTIONS_CSV", default)))
