"""
Гангийн ангиллын загвар сургах, үнэлэх.
  1) Persistence baseline (t+2 үед одоогийнхтой ижил ангилал байна гэж таамаглах)
  2) Random Forest classifier
  3) XGBoost classifier (суусан бол)
  4) Regressor → VCI(t+2) таамаглаад босгоор ангилах
Val (2020–2022) дээр загвар болон "Хүнд ган"-ы босгыг сонгоод, train+val дээр дахин
сургаж, Test (2023–2025) болон 2026 дээр ГАНЦ удаа үнэлнэ.

Ажиллуулах:  python src/train.py
Гаралт:      models/best_model.joblib, reports/metrics.md, data/processed/predictions.csv
"""
from pathlib import Path
import json
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import f1_score, recall_score, precision_score, confusion_matrix, accuracy_score
from sklearn.utils.class_weight import compute_sample_weight

try:
    from xgboost import XGBClassifier, XGBRegressor
    HAS_XGB = True
except ImportError:
    HAS_XGB = False
    print("xgboost суугаагүй тул алгасна (pip install xgboost)")

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "processed" / "dataset.csv"
(ROOT / "models").mkdir(exist_ok=True)
(ROOT / "reports").mkdir(exist_ok=True)

FEATURES = [
    "vci", "vci_lag1", "vci_lag2", "vci_lag3", "vci_diff1", "vci_diff2",
    "ndvi_used", "ndvi_lag1", "ndvi_lag2", "ndvi_lag3", "ndvi_used_z",
    "p30", "p60", "p90", "p30_z", "p60_z", "p90_z",
    "t2m", "t2m_z", "swvl1", "swvl1_z", "swvl1_diff1",
    "doy", "target_doy", "used_unmasked", "low_reliability", "center_lat", "center_lon",
]
CLASSES = ["Хэвийн", "Дунд ган", "Хүнд ган"]
SEED = 42


def vci_to_class(v):
    return np.select([v < 20, v <= 40], [2, 1], default=0)


def metrics(y, p):
    return {
        "macro_f1": f1_score(y, p, average="macro", labels=[0, 1, 2], zero_division=0),
        "severe_recall": recall_score(y, p, labels=[2], average="macro", zero_division=0),
        "severe_precision": precision_score(y, p, labels=[2], average="macro", zero_division=0),
        "accuracy": accuracy_score(y, p),
    }


def apply_threshold(proba, tau):
    """P(Хүнд ган) ≥ τ бол Хүнд, үгүй бол Хэвийн/Дунд-аас магадлал өндрийг нь"""
    pred = proba[:, :2].argmax(1)
    pred[proba[:, 2] >= tau] = 2
    return pred


def tune_tau(y, proba, min_recall=0.70):
    best = None
    for tau in np.arange(0.10, 0.71, 0.02):
        m = metrics(y, apply_threshold(proba, tau))
        ok = m["severe_recall"] >= min_recall
        key = (ok, m["macro_f1"] if ok else m["severe_recall"])
        if best is None or key > best[0]:
            best = (key, tau, m)
    return best[1], best[2]


def candidates():
    c = {
        "RF_clf_d12": ("clf", lambda: RandomForestClassifier(
            n_estimators=400, max_depth=12, min_samples_leaf=5, class_weight="balanced",
            n_jobs=-1, random_state=SEED)),
        "RF_clf_d20": ("clf", lambda: RandomForestClassifier(
            n_estimators=400, max_depth=20, min_samples_leaf=3, class_weight="balanced_subsample",
            n_jobs=-1, random_state=SEED)),
        "RF_reg": ("reg", lambda: RandomForestRegressor(
            n_estimators=400, max_depth=16, min_samples_leaf=5, n_jobs=-1, random_state=SEED)),
    }
    if HAS_XGB:
        for d, lr in [(4, 0.05), (6, 0.05)]:
            c[f"XGB_clf_d{d}"] = ("clf", lambda d=d, lr=lr: XGBClassifier(
                n_estimators=600, max_depth=d, learning_rate=lr, subsample=0.8,
                colsample_bytree=0.8, objective="multi:softprob", eval_metric="mlogloss",
                random_state=SEED, n_jobs=-1))
        c["XGB_reg"] = ("reg", lambda: XGBRegressor(
            n_estimators=600, max_depth=6, learning_rate=0.05, subsample=0.8,
            colsample_bytree=0.8, random_state=SEED, n_jobs=-1))
    return c


def fit(kind, model, X, y_cls, y_vci):
    if kind == "clf":
        sw = compute_sample_weight("balanced", y_cls)
        model.fit(X, y_cls, sample_weight=sw)
    else:
        model.fit(X, y_vci)
    return model


def predict(kind, model, X, tau=None):
    if kind == "clf":
        proba = model.predict_proba(X)
        pred = apply_threshold(proba, tau) if tau is not None else proba.argmax(1)
        return pred, proba, None
    vci = np.clip(model.predict(X), 0, 100)
    return vci_to_class(vci), None, vci


def fmt_cm(y, p):
    cm = confusion_matrix(y, p, labels=[0, 1, 2])
    head = "| Бодит \\ Таамаг | " + " | ".join(CLASSES) + " |\n|---|---|---|---|\n"
    return head + "\n".join(f"| {CLASSES[i]} | " + " | ".join(map(str, r)) + " |" for i, r in enumerate(cm))


def main():
    df = pd.read_csv(DATA, dtype={"soum_id": str})
    feats = [f for f in FEATURES if f in df.columns]
    tr, va = df[df.split == "train"], df[df.split == "val"]
    trva = df[df.split.isin(["train", "val"])]
    tests = {"Test 2023–2025": df[df.split == "test"], "Holdout 2026": df[df.split == "holdout2026"]}
    print(f"train {len(tr):,} | val {len(va):,} | " + " | ".join(f"{k} {len(v):,}" for k, v in tests.items()))

    # ---------- 1. Baseline ----------
    rows = [{"model": "Persistence baseline", **metrics(va.y_class, va.class_now.astype(int))}]

    # ---------- 2. Val дээр загвар сонгох ----------
    results = {}
    for name, (kind, make) in candidates().items():
        m = fit(kind, make(), tr[feats], tr.y_class, tr.y_vci)
        if kind == "clf":
            _, proba, _ = predict(kind, m, va[feats])
            tau, met = tune_tau(va.y_class.values, proba)
        else:
            pred, _, _ = predict(kind, m, va[feats])
            tau, met = None, metrics(va.y_class, pred)
        results[name] = (kind, tau, met)
        rows.append({"model": name + (f" (τ={tau:.2f})" if tau else ""), **met})
        print(f"{name:14s} val macroF1={met['macro_f1']:.3f} severeRecall={met['severe_recall']:.3f}")

    val_table = pd.DataFrame(rows).round(3)
    best = max(results, key=lambda k: (results[k][2]["macro_f1"] + results[k][2]["severe_recall"]) / 2)
    kind, tau, _ = results[best]
    print(f"\nШилдэг загвар: {best}")

    # ---------- 3. Train+val дээр дахин сургаж, test дээр ганц удаа үнэлэх ----------
    final = fit(kind, candidates()[best][1](), trva[feats], trva.y_class, trva.y_vci)
    joblib.dump({"model": final, "kind": kind, "tau": tau, "features": feats, "name": best},
                ROOT / "models" / "best_model.joblib")

    report = ["# Polaris AI — Загварын үнэлгээ\n",
              f"Шилдэг загвар: **{best}**" + (f", Хүнд гангийн босго τ = {tau:.2f}" if tau else ""),
              "\n## Validation (2020–2022) — загвар сонголт\n", val_table.to_markdown(index=False)]
    for tname, t in tests.items():
        if len(t) == 0:
            continue
        pred, _, _ = predict(kind, final, t[feats], tau)
        base = metrics(t.y_class, t.class_now.astype(int))
        mod = metrics(t.y_class, pred)
        cmp = pd.DataFrame([{"model": "Persistence baseline", **base}, {"model": best, **mod}]).round(3)
        report += [f"\n## {tname}\n", cmp.to_markdown(index=False), "\n", fmt_cm(t.y_class, pred)]
        print(f"{tname}: model macroF1={mod['macro_f1']:.3f} vs baseline {base['macro_f1']:.3f}; "
              f"severe recall {mod['severe_recall']:.3f} vs {base['severe_recall']:.3f}")

    imp = getattr(final, "feature_importances_", None)
    if imp is not None:
        fi = pd.Series(imp, index=feats).sort_values(ascending=False).head(12)
        report += ["\n## Хамгийн нөлөөтэй хүчин зүйлс\n", fi.round(4).to_frame("importance").to_markdown()]
        fi.to_json(ROOT / "reports" / "feature_importance.json", force_ascii=False)
    (ROOT / "reports" / "metrics.md").write_text("\n".join(report), encoding="utf-8")

    # ---------- 4. Бүх мөрийн таамаглал (апп / Supabase-д) ----------
    pred, proba, vci_hat = predict(kind, final, df[feats], tau)
    out_cols = ["soum_id", "soum_name", "aimag_name", "center_lat", "center_lon", "year", "doy", "date", "target_doy", "target_date",
              "vci", "class_now", "p30_pct_of_normal", "p90_pct_of_normal", "swvl1_z", "t2m_z",
              "low_reliability", "y_vci", "y_class", "split"]
    out = df[[c for c in out_cols if c in df.columns]].copy()
    out["pred_class"] = pred
    if proba is not None:
        out[["p_normal", "p_moderate", "p_severe"]] = proba.round(3)
    if vci_hat is not None:
        out["pred_vci"] = vci_hat.round(1)
    out.to_csv(ROOT / "data" / "processed" / "predictions.csv", index=False)
    print("\nreports/metrics.md, models/best_model.joblib, data/processed/predictions.csv хадгалагдлаа")


if __name__ == "__main__":
    main()
