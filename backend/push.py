"""
Утасны мэдэгдэл (Web Push) — бүртгэл хадгалах хэсэг.
Backend зөвхөн нийтийн (publishable/anon) key ашиглаж Supabase-ийн push_upsert / push_remove
функцийг дуудна. Мэдэгдэл илгээх нь scripts/send_alerts.py (GitHub Actions) — энд биш.
"""
import json
import os
import re
import urllib.error
import urllib.request

from data import supabase_headers

_B64URL = re.compile(r"^[A-Za-z0-9_\-=]+$")


class PushError(RuntimeError):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def public_key():
    k = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    if not k:
        raise PushError("Мэдэгдлийн тохиргоо (VAPID_PUBLIC_KEY) серверт хийгдээгүй байна", 503)
    return k


def _rpc(fn: str, payload: dict):
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_ANON_KEY")
    if not url or not key:
        raise PushError("Supabase тохируулаагүй тул мэдэгдлийн бүртгэл хадгалах боломжгүй", 503)
    req = urllib.request.Request(
        url.rstrip("/") + f"/rest/v1/rpc/{fn}", data=json.dumps(payload).encode(), method="POST",
        headers={**supabase_headers(key), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            r.read()
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "ignore")[:300]
        print("push rpc error", fn, e.code, body)
        if e.code == 404:
            raise PushError("Supabase-д push_subscriptions хүснэгт үүсээгүй байна (supabase/schema.sql-ийн доод хэсгийг ажиллуулна уу)", 503)
        raise PushError("Мэдэгдлийн бүртгэл хадгалж чадсангүй", 502)
    except urllib.error.URLError as e:
        raise PushError(f"Supabase-тэй холбогдож чадсангүй: {e.reason}", 503)


def _check_endpoint(endpoint: str):
    if not isinstance(endpoint, str) or not endpoint.startswith("https://") or len(endpoint) >= 1000:
        raise PushError("Буруу бүртгэл (endpoint)")


def subscribe(subscription: dict, soum_id: str, drought: bool, weather: bool, role: str):
    endpoint = (subscription or {}).get("endpoint")
    keys = (subscription or {}).get("keys") or {}
    p256dh, auth = keys.get("p256dh", ""), keys.get("auth", "")
    _check_endpoint(endpoint)
    if not (p256dh and auth and _B64URL.match(p256dh) and _B64URL.match(auth)) or len(p256dh) >= 200 or len(auth) >= 100:
        raise PushError("Буруу бүртгэл (keys)")
    if not soum_id or len(soum_id) >= 40:
        raise PushError("Сум сонгогдоогүй байна")
    if not (drought or weather):
        return unsubscribe(endpoint)
    _rpc("push_upsert", {"p_endpoint": endpoint, "p_p256dh": p256dh, "p_auth": auth, "p_soum_id": soum_id,
                         "p_drought": bool(drought), "p_weather": bool(weather), "p_role": role})
    return {"ok": True}


def unsubscribe(endpoint: str):
    _check_endpoint(endpoint)
    _rpc("push_remove", {"p_endpoint": endpoint})
    return {"ok": True, "removed": True}
