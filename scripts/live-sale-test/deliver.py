#!/usr/bin/env python3
"""Carrier updates for the paid test order: SIMULATED scans signed with the carrier notice secret (a carrier cannot reach a draft,
and a test label is never scanned). Checks first scan, delivery, duplicate handling and the earnings release time. Draft backend only."""
import sys, os, json, time, hmac, hashlib, urllib.request, urllib.error, datetime
sys.path.insert(0, os.path.dirname(__file__))
from fixtures import svc
D = os.environ.get("LS_DIR", "/tmp/browser/livesale"); fx = json.load(open(f"{D}/fx.json")); res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:400]}]"))
def order(i): return svc("GET", f"/rest/v1/orders?id=eq.{i}&select=*")[1][0]
def post(body, good=True):
    raw = json.dumps(body); t = str(int(time.time())); key = os.environ["SHIPPO_WEBHOOK_SECRET"] if good else "wrong"
    sig = hmac.new(key.encode(), f"{t}.{raw}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request("http://localhost:8080/api/public/hooks/shippo-tracking", method="POST", data=raw.encode(), headers={"Shippo-Auth-Signature": f"t={t},v1={sig}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read().decode()[:200]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
o = order(fx["order1"]); tn = o["tracking_number"]
check("the paid order has a test label with tracking, and is not yet marked shipped", tn and o["shipping_status"] == "label_created" and o["status"] != "shipped", (tn, o["shipping_status"], o["status"]))
def scan(status, details, when): return {"event": "track_updated", "test": True, "data": {"tracking_number": tn, "metadata": fx["order1"], "tracking_status": {"status": status, "status_details": details + " (simulated)", "status_date": when, "location": {"city": "San Francisco", "state": "CA", "country": "US"}}}}
now = datetime.datetime.now(datetime.timezone.utc)
check("a carrier update with a wrong signature is refused", post(scan("TRANSIT", "Accepted", now.isoformat()), good=False)[0] == 401)
a = post(scan("TRANSIT", "Accepted at origin", now.isoformat())); o1 = order(fx["order1"])
check("first carrier scan marks the order shipped", a[0] == 200 and o1["shipping_status"] in ("shipped", "in_transit") and o1.get("first_scan_at"), (a, o1["shipping_status"], o1.get("first_scan_at")))
b = post(scan("TRANSIT", "In transit to destination", (now + datetime.timedelta(seconds=1)).isoformat())); o2 = order(fx["order1"])
check("a later scan shows in transit", b[0] == 200 and o2["shipping_status"] == "in_transit", (b, o2["shipping_status"]))
dl = scan("DELIVERED", "Delivered, front door", (now + datetime.timedelta(seconds=2)).isoformat()); c = post(dl); o3 = order(fx["order1"])
check("the delivery scan marks the order delivered", c[0] == 200 and o3["shipping_status"] == "delivered" and o3.get("carrier_delivered_at"), (c, o3["shipping_status"]))
d = post(dl); o4 = order(fx["order1"])
check("the same delivery scan sent again is acknowledged once and changes nothing", d[0] == 200 and "duplicate" in d[1] and o4.get("carrier_delivered_at") == o3.get("carrier_delivered_at"), d)
keys = [k for k in o3 if any(w in k for w in ("payout", "deliver", "release", "eligible", "hold", "earn"))]
print("      after delivery:", {k: o3[k] for k in keys})
rel = next((o3[k] for k in ("payout_eligible_at", "payout_release_at", "earnings_release_at", "release_at") if o3.get(k)), None)
if rel:
    gap = (datetime.datetime.fromisoformat(rel.replace("Z", "+00:00")) - datetime.datetime.fromisoformat(o3["carrier_delivered_at"].replace("Z", "+00:00"))).total_seconds() / 3600
    check("the seller's earnings become releasable 4 hours after carrier delivery", abs(gap - 4) < 0.01, gap)
ev = svc("GET", f"/rest/v1/shipment_events?order_id=eq.{fx['order1']}&select=shipping_status,source,message&order=created_at")[1]
print("      shipment history:", [(e["shipping_status"], e["source"]) for e in ev] if isinstance(ev, list) else ev)
n = svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['buyer']}&select=type,body&order=created_at")[1]
print("      buyer notices:", [x["type"] for x in n])
check("the buyer is told the order shipped and was delivered", {"order_shipped", "order_delivered"} <= {x["type"] for x in n} or sum("deliver" in (x["body"] or "").lower() or "ship" in (x["body"] or "").lower() for x in n) >= 2, [x["type"] for x in n])
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
