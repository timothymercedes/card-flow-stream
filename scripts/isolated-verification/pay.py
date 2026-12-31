"""Payment stand-in driver: completes a stand-in checkout session and delivers the signed TEST notice to the app's own test route."""
import sys, hmac, hashlib, time; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
MOCK = "http://127.0.0.1:8099"; PLATFORM_SECRET = "whsec_isolatedplatformmadeup"; CONNECTED_SECRET = "whsec_isolatedconnectedmadeup"
def notice(kind, obj, secret=PLATFORM_SECRET, account=None, evt=None, livemode=False, at=None):
    ev = {"id": evt or "evt_iso" + uuid.uuid4().hex[:18], "object": "event", "api_version": "2024-12-18.acacia", "created": int(time.time()), "livemode": livemode, "type": kind, "data": {"object": obj}, "pending_webhooks": 1, "request": {"id": None, "idempotency_key": None}}
    if account: ev["account"] = account
    raw = json.dumps(ev); ts = int(at or time.time()); sig = hmac.new(secret.encode(), f"{ts}.{raw}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request(APP + "/api/public/stripe/test-webhook", data=raw.encode(), method="POST", headers={"Content-Type": "application/json", "Stripe-Signature": f"t={ts},v1={sig}"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r: return r.status, r.read().decode()[:400], ev["id"]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:400], ev["id"]
def sessions(): return {k: v for k, v in http("GET", MOCK + "/_state")[1]["stripe"].items() if k.startswith("cs_test_")}
def latest_session(): return sorted(sessions().values(), key=lambda o: o["created"])[-1]
def complete(session_id, amount=None): return must(*http("POST", MOCK + "/_complete", {"session": session_id, **({"amount": amount} if amount else {})}))
