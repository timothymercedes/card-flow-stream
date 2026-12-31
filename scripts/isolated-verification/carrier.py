"""Carrier stand-in. notice(): a signed TEST-mode EasyPost notice to the app's own handler (must never move an order).
confirmed(): the same database step the handler runs for a carrier-confirmed live event, called with the trusted role,
because a draft's loopback backend can never be in live postage mode (by design)."""
import sys, hmac, hashlib; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
SECRET = "isolated-carrier-secret"
def notice(shipment, tracking, status, when, sign=True, mode="test"):
    raw = json.dumps({"mode": mode, "description": "tracker.updated", "result": {"shipment_id": shipment, "tracking_code": tracking, "status": status, "tracking_details": [{"datetime": when, "message": f"stand-in {status}", "tracking_location": {"city": "New York", "state": "NY", "country": "US"}}]}})
    sig = "hmac-sha256-hex=" + hmac.new(SECRET.encode() if sign else b"wrong", raw.encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request(APP + "/api/public/hooks/easypost-tracking", data=raw.encode(), method="POST", headers={"Content-Type": "application/json", "x-hmac-signature": sig})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read().decode()[:300]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:300]
WORD = {"shipped": "TRANSIT", "in_transit": "TRANSIT", "delivered": "DELIVERED"}
def confirmed(order_id, step, when, message):
    return svc("POST", "/rest/v1/rpc/set_order_shipping_status", {"_order_id": order_id, "_status": step, "_source": "carrier_easypost", "_tracking_status": WORD[step], "_location": "New York, NY, US", "_message": message, "_raw": {"provider": "easypost", "status": step, "status_date": when, "stand_in": True}})
if __name__ == "__main__":
    s = state(); oid = s["orders"]["tracked"]; row = sql(f"select label_transaction_id, tracking_number from orders where id='{oid}'").split(" | ")
    print("bad signature:", notice(row[0], row[1], "in_transit", "2026-12-31T17:20:00Z", sign=False))
    print("live-mode notice with test signature:", notice(row[0], row[1], "delivered", "2026-12-31T17:20:00Z", mode="production"))
    print("test in_transit:", notice(row[0], row[1], "in_transit", "2026-12-31T17:20:00Z"))
    print("test in_transit repeat:", notice(row[0], row[1], "in_transit", "2026-12-31T17:20:00Z"))
    print("test delivered:", notice(row[0], row[1], "delivered", "2026-12-31T17:25:00Z"))
    print(sql(f"select status, shipping_status, shipped_at, first_scan_at, carrier_delivered_at, payout_eligible_at from orders where id='{oid}'"))
    print(sql(f"select source, tracking_status, left(message,80), occurred_at from shipment_events where order_id='{oid}' order by created_at"))
