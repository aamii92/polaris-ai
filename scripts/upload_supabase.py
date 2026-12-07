"""
data/processed/predictions.csv → Supabase `predictions` хүснэгт.
Эхлээд supabase/schema.sql-ийг SQL Editor дээр ажиллуулсан байх ёстой.

Ажиллуулах:  python scripts/upload_supabase.py
backend/.env дотор SUPABASE_URL, SUPABASE_SERVICE_KEY байх шаардлагатай
(service key нь бичих эрхтэй — зөвхөн өөрийн компьютер дээр ашигла, апп-д бүү оруул).
"""
import csv
import json
import math
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from data import COLUMNS, _clean  # noqa: E402


def load_env(path: Path):
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


def main():
    load_env(ROOT / "backend" / ".env")
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not key:
        sys.exit("backend/.env дотор SUPABASE_URL болон SUPABASE_SERVICE_KEY-г бөглөнө үү")

    with open(ROOT / "data" / "processed" / "predictions.csv", encoding="utf-8") as f:
        rows = [_clean(r) for r in csv.DictReader(f)]
    for r in rows:
        for k, v in list(r.items()):
            if isinstance(v, float) and math.isnan(v):
                r[k] = None
        for k in COLUMNS:
            r.setdefault(k, None)
    print(f"{len(rows):,} мөр upload хийнэ…")

    endpoint = url.rstrip("/") + "/rest/v1/predictions"
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json",
               "Prefer": "resolution=merge-duplicates,return=minimal"}
    batch = 1000
    for i in range(0, len(rows), batch):
        body = json.dumps(rows[i:i + batch], ensure_ascii=False).encode()
        req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
        try:
            urllib.request.urlopen(req, timeout=60).close()
        except urllib.error.HTTPError as e:
            sys.exit(f"Алдаа ({e.code}): {e.read().decode()[:500]}")
        print(f"  {min(i + batch, len(rows)):,} / {len(rows):,}")
    print("Дууслаа ✓")


if __name__ == "__main__":
    main()
