"""backend/.env файлыг уншиж орчны хувьсагч болгоно (Vercel дээр файл байхгүй — тэнд Environment Variables ашиглана)."""
import os
from pathlib import Path


def load_env(path: Path = Path(__file__).resolve().parent / ".env"):
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
