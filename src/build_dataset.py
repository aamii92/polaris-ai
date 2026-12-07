"""
GEE-ээс татсан data/raw/polaris_*.csv файлуудыг нэгтгэж, VCI шошго болон
feature-уудыг үүсгэнэ → data/processed/dataset.csv

Ажиллуулах:  python src/build_dataset.py
"""
from pathlib import Path
import glob
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "processed"
OUT.mkdir(parents=True, exist_ok=True)

TRAIN_YEARS = range(2001, 2020)      # VCI-ийн min/max болон дунджийг ЗӨВХӨН эдгээр оноор тооцно
HORIZON = 2                          # t+2 үе (~1 сарын дараа)
TARGET_DOY_MIN, TARGET_DOY_MAX = 129, 257   # 5/9 – 9/29 хооронд эхэлсэн үе = ургалтын улирал
MIN_VALID_FRAC = 0.05                # бэлчээрийн пиксел 5%-аас бага бол маскгүй NDVI-г ашиглана
LOW_RANGE = 0.05                     # p95 − p5 үүнээс бага бол VCI найдвартай бус

ID_CANDIDATES = ["ADM2_PCODE", "ADM2_CODE", "shapeID", "GID_2"]
# HDX-ийн 2025 оны шинэ хувилбарт талбарууд жижиг үсгээр: adm2_pcode, adm2_name (en), adm2_name1 (mn)
NAME_CANDIDATES = ["ADM2_MN", "ADM2_NAME1", "ADM2_EN", "ADM2_NAME", "shapeName", "NAME_2"]
AIMAG_CANDIDATES = ["ADM1_MN", "ADM1_NAME1", "ADM1_EN", "ADM1_NAME", "NAME_1"]


def pick(cols, candidates, required=True):
    lower = {c.lower(): c for c in cols}          # том/жижиг үсэг ялгахгүй
    for c in candidates:
        if c.lower() in lower:
            return lower[c.lower()]
    if required:
        raise ValueError(f"Эдгээр баганаас аль нь ч олдсонгүй: {candidates}. Байгаа баганууд: {list(cols)}")
    return None


def load_raw() -> pd.DataFrame:
    files = sorted(glob.glob(str(RAW / "polaris_*.csv")))
    if not files:
        raise SystemExit(f"{RAW} дотор polaris_*.csv файл алга. Google Drive-аас татаж энд хуулна уу.")
    df = pd.concat([pd.read_csv(f) for f in files], ignore_index=True)
    print(f"{len(files)} файл, {len(df):,} мөр уншлаа")

    id_col = pick(df.columns, ID_CANDIDATES)
    name_col = pick(df.columns, NAME_CANDIDATES, required=False)
    aimag_col = pick(df.columns, AIMAG_CANDIDATES, required=False)
    df = df.rename(columns={id_col: "soum_id"})
    df["soum_name"] = df[name_col] if name_col else df["soum_id"]
    df["aimag_name"] = df[aimag_col] if aimag_col else ""
    keep = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "area_sqkm", "year", "doy", "date",
            "ndvi", "ndvi_all", "valid_frac", "p30", "p60", "p90", "t2m", "swvl1"]
    df = df[[c for c in keep if c in df.columns]].copy()
    df["soum_id"] = df["soum_id"].astype(str)
    df["year"] = df["year"].astype(int)
    df["doy"] = df["doy"].astype(int)
    return df.drop_duplicates(["soum_id", "year", "doy"]).sort_values(["soum_id", "year", "doy"])


def add_vci(df: pd.DataFrame) -> pd.DataFrame:
    # Бэлчээрийн пиксел хангалтгүй (говь) бол маскгүй NDVI-г ашиглана
    use_all = df["ndvi"].isna() | (df["valid_frac"].fillna(0) < MIN_VALID_FRAC)
    df["ndvi_used"] = np.where(use_all, df["ndvi_all"], df["ndvi"])
    df["used_unmasked"] = use_all.astype(int)

    # Сум × DOY бүрийн олон жилийн p5 / p95 — ЗӨВХӨН train онуудаар (leakage-ээс сэргийлнэ)
    tr = df[df["year"].isin(TRAIN_YEARS)]
    clim = (tr.groupby(["soum_id", "doy"])["ndvi_used"]
              .quantile([0.05, 0.95]).unstack()
              .rename(columns={0.05: "ndvi_p5", 0.95: "ndvi_p95"}).reset_index())
    df = df.merge(clim, on=["soum_id", "doy"], how="left")
    rng = df["ndvi_p95"] - df["ndvi_p5"]
    df["vci"] = ((df["ndvi_used"] - df["ndvi_p5"]) / rng.where(rng > 0) * 100).clip(0, 100)

    # Сумын түвшинд найдвартай байдлын тэмдэглэгээ
    soum_range = df.groupby("soum_id")["ndvi_p95"].mean() - df.groupby("soum_id")["ndvi_p5"].mean()
    df["low_reliability"] = df["soum_id"].map((soum_range < LOW_RANGE).astype(int))
    return df


def add_anomalies(df: pd.DataFrame) -> pd.DataFrame:
    tr = df[df["year"].isin(TRAIN_YEARS)]
    for col in ["p30", "p60", "p90", "t2m", "swvl1", "ndvi_used"]:
        stats = tr.groupby(["soum_id", "doy"])[col].agg(["mean", "std"]).reset_index()
        stats.columns = ["soum_id", "doy", f"{col}_mean", f"{col}_std"]
        df = df.merge(stats, on=["soum_id", "doy"], how="left")
        df[f"{col}_z"] = (df[col] - df[f"{col}_mean"]) / df[f"{col}_std"].replace(0, np.nan)
        if col.startswith("p"):   # хур тунадасны хувийн хазайлт — апп/LLM-д ойлгомжтой
            df[f"{col}_pct_of_normal"] = df[col] / df[f"{col}_mean"].replace(0, np.nan) * 100
        df = df.drop(columns=[f"{col}_mean", f"{col}_std"])
    return df


def add_lags_and_target(df: pd.DataFrame) -> pd.DataFrame:
    df = df.sort_values(["soum_id", "year", "doy"])
    g = df.groupby(["soum_id", "year"], sort=False)   # жилийн дотор л lag авна (өвлийн завсар алгасна)
    for k in (1, 2, 3):
        df[f"vci_lag{k}"] = g["vci"].shift(k)
        df[f"ndvi_lag{k}"] = g["ndvi_used"].shift(k)
    df["vci_diff1"] = df["vci"] - df["vci_lag1"]
    df["vci_diff2"] = df["vci"] - df["vci_lag2"]
    df["swvl1_diff1"] = df["swvl1"] - g["swvl1"].shift(1)

    df["target_doy"] = g["doy"].shift(-HORIZON)
    df["target_date"] = g["date"].shift(-HORIZON)
    df["y_vci"] = g["vci"].shift(-HORIZON)
    return df


def vci_to_class(v):
    """Kogan / UN-SPIDER: >40 Хэвийн (0), 20–40 Дунд ган (1), <20 Хүнд ган (2)"""
    return np.select([v < 20, v <= 40], [2, 1], default=0).astype(float)


def main():
    df = load_raw()
    df = add_vci(df)
    df = add_anomalies(df)
    df = add_lags_and_target(df)

    df["class_now"] = np.where(df["vci"].notna(), vci_to_class(df["vci"]), np.nan)
    in_season = df["target_doy"].between(TARGET_DOY_MIN, TARGET_DOY_MAX)
    data = df[in_season & df["y_vci"].notna() & df["vci"].notna()].copy()
    data["y_class"] = vci_to_class(data["y_vci"]).astype(int)
    data["split"] = pd.cut(data["year"], bins=[2000, 2019, 2022, 2025, 2100],
                           labels=["train", "val", "test", "holdout2026"]).astype(str)

    data.to_csv(OUT / "dataset.csv", index=False)
    df.to_csv(OUT / "all_periods.csv", index=False)   # апп-д түүхэн график харуулахад

    print(f"\nЭцсийн өгөгдөл: {len(data):,} мөр, {data['soum_id'].nunique()} сум")
    print("\nХуваалт × ангилал (0 Хэвийн, 1 Дунд, 2 Хүнд):")
    print(pd.crosstab(data["split"], data["y_class"], margins=True))
    print("\nЖил бүрийн Хүнд гангийн хувь (%):")
    print((data.groupby("year")["y_class"].apply(lambda s: (s == 2).mean() * 100)).round(1).to_string())
    miss = data.isna().mean().sort_values(ascending=False)
    print("\nХоосон утга ихтэй баганууд:\n", miss[miss > 0].round(3).head(10).to_string())
    print(f"\nНайдвартай бус (говийн) сум: {data.loc[data.low_reliability == 1, 'soum_id'].nunique()}")


if __name__ == "__main__":
    main()
