"""
Багшийн шаардлага: демо хийхээс өмнө 20 өөр сумын кэйс дээр LLM-ийн бичсэн текст дэх
тоонууд JSON өгөгдөлтэй 100% таарч буйг шалгах.

Ажиллуулах:  python scripts/hallucination_check.py [--n 20] [--role herder]
Гаралт:      reports/hallucination_check.md
"""
import argparse
import os
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "scripts"))
from upload_supabase import load_env  # noqa: E402

load_env(ROOT / "backend" / ".env")
os.environ.pop("SUPABASE_URL", None)          # локал CSV-ээс уншина
from data import get_store  # noqa: E402
from recommend import recommend  # noqa: E402
from advisor import build_facts, call_gemini, check_numbers  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    if not os.getenv("GEMINI_API_KEY"):
        sys.exit("backend/.env дотор GEMINI_API_KEY алга")

    store = get_store()
    periods = [p for p in store.periods() if p["year"] >= 2023]
    rng = random.Random(args.seed)
    out = ["# LLM Hallucination шалгалт\n",
           "| # | Сум | Үе | Үүрэг | Тоо | Таараагүй тоо | Дүн |", "|---|---|---|---|---|---|---|"]
    passed = 0
    details = []
    for i in range(1, args.n + 1):
        p = rng.choice(periods)
        rows = store.period(p["year"], p["doy"])
        origin = rng.choice([r for r in rows if r.get("low_reliability") != 1])
        role = "herder" if i % 2 else "farmer"
        facts = build_facts(origin, recommend(origin, rows), role)
        text = call_gemini(facts)
        chk = check_numbers(text, facts)
        passed += chk["ok"]
        out.append(f"| {i} | {origin['soum_name']} ({origin['aimag_name']}) | {p['date']} | {role} | "
                   f"{chk['numbers_in_text']} | {', '.join(map(str, chk['unmatched'])) or '—'} | "
                   f"{'✅' if chk['ok'] else '❌'} |")
        details.append(f"\n### {i}. {origin['soum_name']} — {role}\n\n{text}\n")
        print(f"{i:2d}. {origin['soum_name']:<15} {role:<7} {'OK' if chk['ok'] else 'FAIL ' + str(chk['unmatched'])}")
    out.insert(1, f"**Дүн: {passed}/{args.n} кэйс 100% таарсан.** "
                  "Таараагүй кэйст апп автоматаар загварт суурилсан текст рүү шилждэг.\n")
    (ROOT / "reports").mkdir(exist_ok=True)
    (ROOT / "reports" / "hallucination_check.md").write_text("\n".join(out + ["\n## Бичвэрүүд"] + details),
                                                           encoding="utf-8")
    print(f"\n{passed}/{args.n} таарсан → reports/hallucination_check.md")


if __name__ == "__main__":
    main()
