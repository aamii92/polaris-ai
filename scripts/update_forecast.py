"""
Шинэ ургалтын улирлын таамгийг шинэчлэх (16 хоног тутам ажиллуулна).

Урьдчилсан алхам:
  1) GEE Code Editor дээр gee/01_gee_export.js-ийг START_YEAR = END_YEAR = <он> гэж тохируулж экспортлох
  2) Гарсан polaris_<он>.csv-г data/raw/ руу хуулах
  3) python src/build_dataset.py      ← олон жилийн дунджийг 2001–2019 оноор тооцсон хэвээр, дахин сургахгүй

Дараа нь:
  python scripts/update_forecast.py               # хамгийн сүүлийн оны таамгийг гаргаж predictions.csv-д нэмнэ
  python scripts/update_forecast.py --upload      # мөн Supabase руу оруулна
  python scripts/update_forecast.py --year 2027 --upload

Train.py нь зөвхөн бодит үр дүн нь мэдэгдэж буй үеүүдийг таамагладаг. Энэ скрипт харин
ХАМГИЙН СҮҮЛИЙН үеүүдийг (ирээдүй нь хараахан болоогүй) хадгалсан загвараар таамаглана —
энэ нь апп дээрх бодит "ирэх сарын таамаг" юм.
"""
import argparse
import json
import math
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "backend"))
from train import apply_threshold, vci_to_class  # noqa: E402

HORIZON_DAYS = 32                       # t+2 үе = 2 × 16 хоног
TARGET_DOY_MIN, TARGET_DOY_MAX = 129, 257
OUT_COLS = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "year", "doy", "date",
            "target_doy", "target_date", "vci", "class_now", "p30_pct_of_normal", "p90_pct_of_normal",
            "swvl1_z", "t2m_z", "low_reliability", "y_vci", "y_class", "split",
            "pred_class", "p_normal", "p_moderate", "p_severe", "pred_vci"]


def predict_rows(df: pd.DataFrame, bundle: dict) -> pd.DataFrame:
    model, kind, tau, feats = bundle["model"], bundle["kind"], bundle["tau"], bundle["features"]
    X = df.reindex(columns=feats)
    out = df.copy()
    if kind == "clf":
        proba = model.predict_proba(X)
        out["pred_class"] = apply_threshold(proba, tau) if tau is not None else proba.argmax(1)
        out[["p_normal", "p_moderate", "p_severe"]] = proba.round(3)
    else:
        vci = np.clip(model.predict(X), 0, 100)
        out["pred_class"] = vci_to_class(vci)
        out["pred_vci"] = vci.round(1)
    return out


def build_rows(year: int | None) -> pd.DataFrame:
    path = ROOT / "data" / "processed" / "all_periods.csv"
    if not path.exists():
        sys.exit("data/processed/all_periods.csv алга — эхлээд python src/build_dataset.py ажиллуулна уу")
    df = pd.read_csv(path, dtype={"soum_id": str})
    year = year or int(df["year"].max())
    df = df[(df["year"] == year) & df["vci"].notna()].copy()
    if df.empty:
        sys.exit(f"{year} оны өгөгдөл алга — GEE экспорт болон build_dataset.py-г шалгана уу")

    # Сүүлийн үеүүдэд target_doy хоосон байдаг (ирээдүй) — 32 хоногоор тооцоолно
    dates = pd.to_datetime(df["date"])
    df["target_doy"] = df["target_doy"].fillna(df["doy"] + HORIZON_DAYS)
    df["target_date"] = df["target_date"].fillna((dates + pd.Timedelta(days=HORIZON_DAYS)).dt.strftime("%Y-%m-%d"))
    df = df[df["target_doy"].between(TARGET_DOY_MIN, TARGET_DOY_MAX)]
    df["split"] = f"live{year}"
    return df


def merge_local(new: pd.DataFrame):
    path = ROOT / "data" / "processed" / "predictions.csv"
    keep = [c for c in OUT_COLS if c in new.columns]
    new = new[keep]
    if path.exists():
        old = pd.read_csv(path, dtype={"soum_id": str})
        key = ["soum_id", "year", "doy"]
        old = old.merge(new[key], on=key, how="left", indicator=True)
        old = old[old["_merge"] == "left_only"].drop(columns="_merge")
        new = pd.concat([old, new], ignore_index=True)
    new.sort_values(["year", "doy", "soum_id"]).to_csv(path, index=False)
    return path


def upload(rows: pd.DataFrame):
    from env import load_env
    from data import supabase_headers
    load_env()
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not key:
        sys.exit("backend/.env дотор SUPABASE_URL болон SUPABASE_SERVICE_KEY-г бөглөнө үү")
    recs = []
    for r in rows.reindex(columns=OUT_COLS).to_dict("records"):
        recs.append({k: (None if isinstance(v, float) and math.isnan(v) else
                         int(v) if isinstance(v, (np.integer,)) else
                         float(v) if isinstance(v, (np.floating,)) else v) for k, v in r.items()})
    endpoint = url.rstrip("/") + "/rest/v1/predictions"
    headers = {**supabase_headers(key), "Content-Type": "application/json",
               "Prefer": "resolution=merge-duplicates,return=minimal"}
    for i in range(0, len(recs), 1000):
        req = urllib.request.Request(endpoint, data=json.dumps(recs[i:i + 1000], ensure_ascii=False).encode(),
                                     headers=headers, method="POST")
        try:
            urllib.request.urlopen(req, timeout=60).close()
        except urllib.error.HTTPError as e:
            sys.exit(f"Supabase алдаа ({e.code}): {e.read().decode()[:400]}")
    print(f"Supabase: {len(recs):,} мөр шинэчлэгдлээ ✓")


def main():
    ap = argparse.ArgumentParser(description="Хамгийн сүүлийн ургалтын улирлын таамгийг шинэчлэх")
    ap.add_argument("--year", type=int, help="Аль оныг (default: өгөгдөлд байгаа хамгийн сүүлийн он)")
    ap.add_argument("--upload", action="store_true", help="Supabase руу оруулах")
    args = ap.parse_args()

    bundle = joblib.load(ROOT / "models" / "best_model.joblib")
    rows = predict_rows(build_rows(args.year), bundle)
    path = merge_local(rows)

    last = rows.sort_values("doy").iloc[-1]
    counts = rows[rows["doy"] == last["doy"]]["pred_class"].value_counts().to_dict()
    print(f"{int(last['year'])} он: {rows['doy'].nunique()} үе × {rows['soum_id'].nunique()} сум таамаглагдлаа → {path.name}")
    print(f"Хамгийн сүүлийн үе {last['date']} → таамаг {last['target_date']}: "
          f"Хэвийн {counts.get(0, 0)}, Дунд ган {counts.get(1, 0)}, Хүнд ган {counts.get(2, 0)}")
    if args.upload:
        upload(rows)
    else:
        print("Supabase руу оруулах бол --upload нэмж ажиллуулна уу")


if __name__ == "__main__":
    main()
