"""Export the checked-in training report to the frontend (Vercel root: frontend).
Run after updating reports/metrics.md: python scripts/export_ui_metrics.py
Use --check in CI or before committing to detect a stale snapshot.
No model training or data changes are performed.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "reports" / "metrics.md"
OUTPUT = ROOT / "frontend" / "lib" / "modelEvaluation.json"
METRICS = ["macro_f1", "severe_recall", "severe_precision", "accuracy"]


def read_tables(text):
    """Read consecutive Markdown table rows; separator rows are not data."""
    tables = []
    for block in re.findall(r"(?m)(?:^\|[^\n]*\|[ \t]*\n?)+", text):
        rows = [[cell.strip() for cell in line.strip().strip("|").split("|")]
                for line in block.strip().splitlines()]
        if len(rows) >= 3:
            tables.append((rows[0], rows[2:]))
    return tables


def model_rows(table):
    header, rows = table
    if header != ["model", *METRICS]:
        raise ValueError(f"Unexpected metrics columns: {header}")
    result = []
    for name, *values in rows:
        stats = dict(zip(METRICS, map(float, values), strict=True))
        if not all(0 <= v <= 1 for v in stats.values()):
            raise ValueError(f"Invalid metric: {name}")
        result.append({"model": name, **stats})
    return result


def export_report(raw):
    text = raw.decode("utf-8").replace("\r\n", "\n")
    match = re.search(r"Шилдэг загвар: \*\*([^*]+)\*\*(?:, Хүнд гангийн босго τ = ([0-9.]+))?", text)
    if not match:
        raise ValueError("Selected model name missing")
    model, threshold = match.groups()
    sections = {}
    for part in re.split(r"(?m)^## ", text)[1:]:
        title, _, body = part.partition("\n")
        sections[title.strip()] = read_tables(body)
    validation_title = next(k for k in sections if k.startswith("Validation "))
    validation = model_rows(sections[validation_title][0])
    evaluations = []
    for title, tables in sections.items():
        if not title.startswith(("Test ", "Holdout ")):
            continue
        if len(tables) != 2:
            raise ValueError(f"Expected metrics and confusion matrix: {title}")
        models = model_rows(tables[0])
        by_name = {row["model"]: row for row in models}
        if model not in by_name or "Persistence baseline" not in by_name:
            raise ValueError(f"Missing selected model or baseline: {title}")
        header, rows = tables[1]
        labels = ["Хэвийн", "Дунд ган", "Хүнд ган"]
        if header[1:] != labels or [row[0] for row in rows] != labels:
            raise ValueError(f"Unexpected class order: {title}")
        matrix = [[int(x) for x in row[1:]] for row in rows]
        if any(len(row) != 3 or any(x < 0 for x in row) for row in matrix):
            raise ValueError(f"Invalid confusion matrix: {title}")
        count = sum(map(sum, matrix))
        if not count or abs(sum(matrix[i][i] for i in range(3)) / count - by_name[model]["accuracy"]) > .001:
            raise ValueError(f"Accuracy and matrix disagree: {title}")
        evaluations.append({"period": title, "rows": count, "model": by_name[model],
                            "baseline": by_name["Persistence baseline"], "matrix": matrix})
    if not evaluations:
        raise ValueError("No test or holdout results")
    return {"source": "reports/metrics.md", "reportSha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "selectedModel": model, "severeThreshold": float(threshold) if threshold else None,
            "validationPeriod": validation_title, "validation": validation, "evaluations": evaluations}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = json.dumps(export_report(REPORT.read_bytes()), ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != output:
            parser.error("Frontend evaluation is stale; run python scripts/export_ui_metrics.py")
        print("Frontend evaluation matches reports/metrics.md")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(output, encoding="utf-8")
        print(f"Exported {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
