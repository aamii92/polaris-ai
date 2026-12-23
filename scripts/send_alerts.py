"""
Утсанд мэдэгдэл илгээгч (Web Push). GitHub Actions өдөрт 2 удаа ажиллуулна (.github/workflows/alerts.yml).

  1) Гангийн сэрэмжлүүлэг — сумын шинэ таамаг өмнөхөөсөө муудсан (Хэвийн→Дунд, Дунд→Хүнд),
     эсвэл анх удаа Хүнд ган гарсан үед. Зөвхөн сүүлийн 40 хоногийн таамгаар.
  2) Цаг агаарын сэрэмжлүүлэг — өнөөдөр/маргааш цасан шуурга, их цас, хүйтний эрч,
     хүчтэй салхи, халуун, их бороо (backend/context.py-ийн weather_alerts дүрэм).

Нэг сэрэмжлүүлгийг нэг утсанд ДАХИН илгээхгүй (sent_keys).

Орчны хувьсагч: SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...),
                APP_URL (жишээ нь https://polaris-ai.vercel.app)
Ажиллуулах:
  python scripts/send_alerts.py --dry-run   # юу илгээхийг л харуулна
  python scripts/send_alerts.py             # илгээнэ (pip install pywebpush)
  python scripts/send_alerts.py --test      # бүх бүртгэлтэй утсанд туршилтын мэдэгдэл
"""
import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from env import load_env  # noqa: E402

load_env()
from context import get_weather  # noqa: E402
from data import supabase_headers  # noqa: E402

TZ = ZoneInfo("Asia/Ulaanbaatar")
DROUGHT_MAX_AGE_DAYS = 40
KEEP_KEYS = 60

WX_ADVICE = {
    "herder": {
        "цасан шуурга": "Малаа хашаа хороондоо оруулж, өвс тэжээлээ ойр бэлдээрэй. Шуурганд хол явахгүй байна уу.",
        "их цас": "Өвс тэжээл, түлээ түлшээ бэлдэж, малын бэлчээрийн замыг шалгаарай.",
        "хүйтний эрч": "Төл, сул малаа дулаан байранд оруулж, нэмэлт тэжээл өгөөрэй.",
        "хүчтэй салхи": "Гэр, хашаа хорооны бэхэлгээг шалгаж, малаа салхинаас хамгаалаарай.",
        "халуун": "Малыг өглөө, орой бэлчээж, өдөр сүүдэрт амрааж, усыг хангалттай өгөөрэй.",
        "их бороо": "Үер усны аюултай газраас зайдуу буудаллаарай.",
    },
    "farmer": {
        "цасан шуурга": "Техник, үр тариагаа битүү газар хадгалж, шуурганд хол явахгүй байна уу.",
        "их цас": "Агуулах, хүлэмжийн дээврийг цаснаас цэвэрлээрэй.",
        "хүйтний эрч": "Хүлэмж, агуулахын дулаалгыг шалгаарай.",
        "хүчтэй салхи": "Хүлэмжийн хучлага, хөнгөн байгууламжийг бэхлээрэй.",
        "халуун": "Усалгааг эрт өглөө эсвэл орой хийгээрэй.",
        "их бороо": "Талбайн ус зайлуулах шуудууг шалгаарай.",
    },
}
DROUGHT_TEXT = {
    "herder": {1: "Бэлчээрээ ээлжлэн ашиглаж, ус, өвс тэжээлийн нөөцөө шалгаарай.",
               2: "Өвс тэжээлээ одооноос бэлдэж, апп-аас эрсдэл багатай ойролцоох нутгийг хараарай."},
    "farmer": {1: "Хөрсний чийгийг ажиглаж, усалгаагаа урьдчилан төлөвлөөрэй.",
               2: "Усалгааг эрт өглөө эсвэл орой хийж, хөрсний чийгээ хадгалаарай."},
}


# ---------------- Supabase (service key) ----------------
def _sb():
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not key:
        sys.exit("SUPABASE_URL ба SUPABASE_SERVICE_KEY шаардлагатай")
    return url.rstrip("/") + "/rest/v1/", supabase_headers(key)


def sb_get(table, params):
    base, h = _sb()
    req = urllib.request.Request(base + table + "?" + urllib.parse.urlencode(params), headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def sb_write(method, table, params, body=None):
    base, h = _sb()
    req = urllib.request.Request(base + table + "?" + urllib.parse.urlencode(params), method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={**h, "Content-Type": "application/json", "Prefer": "return=minimal"})
    with urllib.request.urlopen(req, timeout=30) as r:
        r.read()


def load_soums(soum_ids):
    """Сүүлийн 2 үеийн таамаг: {soum_id: {"cur": row, "prev": row|None}}"""
    periods = sb_get("periods", {"select": "year,doy,date", "order": "year.desc,doy.desc", "limit": "2"})
    if not periods:
        return {}
    ids = ",".join(sorted(soum_ids))
    cols = "soum_id,soum_name,aimag_name,center_lat,center_lon,year,doy,date,target_date,pred_class,p_severe"
    out = {}
    for tag, p in zip(["cur", "prev"], periods):
        for r in sb_get("predictions", {"select": cols, "year": f"eq.{p['year']}", "doy": f"eq.{p['doy']}",
                                        "soum_id": f"in.({ids})"}):
            out.setdefault(r["soum_id"], {"cur": None, "prev": None})[tag] = r
    return out


# ---------------- Сэрэмжлүүлэг тодорхойлох ----------------
def _fmt(d: str) -> str:
    y, m, dd = map(int, d.split("-"))
    return f"{m}-р сарын {dd}"


def _place(r):
    return r["soum_name"] + (" дүүрэгт" if r.get("aimag_name") == "Улаанбаатар" else " суманд")


def drought_alert(info, role, sent, today: date):
    cur, prev = info.get("cur"), info.get("prev")
    if not cur or cur.get("pred_class") is None:
        return None
    if (today - date.fromisoformat(cur["date"])).days > DROUGHT_MAX_AGE_DAYS:
        return None                                   # хуучин таамаг (өвөл г.м.) — илгээхгүй
    c, pc = int(cur["pred_class"]), (None if not prev or prev.get("pred_class") is None else int(prev["pred_class"]))
    key = f"d:{cur['year']}:{cur['doy']}"
    first_severe = c == 2 and not any(k.startswith(f"d:{cur['year']}:") for k in sent)
    if c < 1 or key in sent or not ((pc is not None and c > pc) or first_severe):
        return None
    sev = round((cur.get("p_severe") or 0) * 100)
    title = (f"🔴 {cur['soum_name']}: хүнд гангийн эрсдэл" if c == 2 else f"🟡 {cur['soum_name']}: ган болж болзошгүй")
    what = "хүнд ган болох магадлал өндөр" if c == 2 else "дунд зэргийн ган болж болзошгүй"
    body = (f"{_fmt(cur['target_date'])} гэхэд {_place(cur)} {what} (хүнд ган {sev}%). "
            f"{DROUGHT_TEXT[role][c]} Энэ нь таамаг тул баталгаагүй.")
    return {"key": key, "title": title, "body": body}


def weather_alerts_for(weather, role, sent, today: date, soum_name):
    if not weather:
        return []
    days = {today.isoformat(): "өнөөдөр", (today + timedelta(days=1)).isoformat(): "маргааш"}
    out = []
    for a in weather.get("alerts_next_16_days", []):
        if a["date"] not in days:
            continue
        key = f"w:{a['date']}:{a['type']}"
        if key in sent or any(o["key"] == key for o in out):
            continue
        detail = []
        if a.get("snow_cm"): detail.append(f"цас {a['snow_cm']:g} см")
        if a.get("wind_ms"): detail.append(f"салхи {a['wind_ms']} м/с хүртэл")
        if a.get("min_c") is not None: detail.append(f"{a['min_c']}°C хүртэл хүйтэрнэ")
        if a.get("max_c") is not None: detail.append(f"{a['max_c']}°C хүртэл халуун")
        if a.get("precip_mm"): detail.append(f"хур тунадас {a['precip_mm']:g} мм")
        out.append({"key": key, "when": days[a["date"]], "type": a["type"], "level": a["level"],
                    "detail": ", ".join(detail)})
    if not out:
        return []
    out.sort(key=lambda x: (x["when"] != "өнөөдөр", x["level"] != "аюултай"))
    top = out[0]
    icon = "⛔" if any(o["level"] == "аюултай" for o in out) else "⚠️"
    title = f"{icon} {soum_name}: {top['when']} {top['type']}" + (f" +{len(out) - 1}" if len(out) > 1 else "")
    lines = [f"{o['when'].capitalize()} {o['type']}: {o['detail']}." for o in out[:3]]
    body = " ".join(lines) + " " + WX_ADVICE[role].get(top["type"], "") + " Албан мэдээг ЦУОШГ-аас тодруулна уу."
    return [{"key": ",".join(o["key"] for o in out), "keys": [o["key"] for o in out], "title": title, "body": body.strip()}]


# ---------------- Илгээх ----------------
def send_push(sub, payload):
    """True — илгээсэн, False — бүртгэл хүчингүй болсон (устгана)"""
    from pywebpush import webpush, WebPushException
    try:
        webpush({"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                data=json.dumps(payload, ensure_ascii=False),
                vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                vapid_claims={"sub": os.getenv("VAPID_SUBJECT", "mailto:polaris-ai@example.com")},
                ttl=12 * 3600)
        return True
    except WebPushException as e:
        code = getattr(e.response, "status_code", None)
        if code in (404, 410):
            return False
        print("  push алдаа:", code, str(e)[:200])
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="илгээхгүй, зөвхөн хэвлэнэ")
    ap.add_argument("--test", action="store_true", help="бүх бүртгэлд туршилтын мэдэгдэл")
    args = ap.parse_args()
    if not args.dry_run and not os.getenv("VAPID_PRIVATE_KEY"):
        sys.exit("VAPID_PRIVATE_KEY шаардлагатай (--dry-run-аар туршиж болно)")

    app_url = os.getenv("APP_URL", "").rstrip("/")
    today = datetime.now(TZ).date()
    subs = sb_get("push_subscriptions", {"select": "*"})
    print(f"{today} · бүртгэлтэй утас: {len(subs)}")
    if not subs:
        return
    soums = load_soums({s["soum_id"] for s in subs})
    weather_cache = {}
    sent_n = removed_n = 0

    for sub in subs:
        info = soums.get(sub["soum_id"]) or {}
        row = info.get("cur") or info.get("prev")
        name = row["soum_name"] if row else sub["soum_id"]
        url = f"{app_url}/?soum={urllib.parse.quote(sub['soum_id'])}"
        role = sub.get("role") if sub.get("role") in ("herder", "farmer") else "herder"
        sent = set(sub.get("sent_keys") or [])
        msgs = []
        if args.test:
            msgs.append({"keys": [], "title": f"✅ Polaris AI: {name}",
                         "body": "Мэдэгдэл амжилттай тохирлоо. Ган гачиг, цаг агаарын сэрэмжлүүлэг энд ирнэ."})
        else:
            if sub.get("drought"):
                d = drought_alert(info, role, sent, today)
                if d:
                    msgs.append({**d, "keys": [d["key"]]})
            if sub.get("weather") and row:
                ck = sub["soum_id"]
                if ck not in weather_cache:
                    weather_cache[ck] = get_weather(row["center_lat"], row["center_lon"])
                msgs += weather_alerts_for(weather_cache[ck], role, sent, today, name)

        new_keys = []
        for m in msgs:
            payload = {"title": m["title"], "body": m["body"], "url": url, "tag": (m["keys"] or ["test"])[0]}
            short = sub["endpoint"][:40] + "…"
            if args.dry_run:
                print(f"[dry] {short}\n      {m['title']}\n      {m['body']}")
                continue
            ok = send_push(sub, payload)
            if ok is False:
                sb_write("DELETE", "push_subscriptions", {"endpoint": f"eq.{sub['endpoint']}"})
                removed_n += 1
                print(f"  хүчингүй бүртгэл устгав: {short}")
                break
            if ok:
                sent_n += 1
                new_keys += m["keys"]
                print(f"  илгээв → {name}: {m['title']}")
        if new_keys and not args.dry_run:
            keys = (list(sub.get("sent_keys") or []) + new_keys)[-KEEP_KEYS:]
            sb_write("PATCH", "push_subscriptions", {"endpoint": f"eq.{sub['endpoint']}"}, {"sent_keys": keys})

    print(f"Дууслаа: {sent_n} мэдэгдэл илгээв, {removed_n} хүчингүй бүртгэл устгав.")


if __name__ == "__main__":
    main()
