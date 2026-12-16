#!/usr/bin/env python3
"""Settles the test live-show order with the provider's GENUINE payment event (read from the Owner's account in test mode),
signed with the test signing secret and delivered locally, because outside services cannot reach a draft. Draft backend only."""
import sys, os, json, time, hmac, hashlib, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
from fixtures import stripe, svc, signing_secret
D = os.environ.get("LS_DIR", "/tmp/browser/livesale"); fx = json.load(open(f"{D}/fx.json")); out = json.load(open(f"{D}/out.json")) if os.path.exists(f"{D}/out.json") else {}; res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:300]}]"))
def deliver(ev):
    body = json.dumps(ev, separators=(",", ":")); t = str(int(time.time()))
    sig = hmac.new(signing_secret(ev).encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request("http://localhost:8080/api/public/stripe/test-webhook", method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read().decode()[:200]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
def order(): return svc("GET", f"/rest/v1/orders?id=eq.{fx['order1']}&select=*")[1][0]
def counts():
    c = {}
    for t, f in [("platform_revenue", "order_id"), ("notifications", None), ("seller_commission_allocations", None)]:
        q = f"/rest/v1/{t}?select=id&" + (f"{f}=eq.{fx['order1']}" if f else (f"user_id=in.({fx['buyer']},{fx['seller']})" if t == "notifications" else f"seller_id=eq.{fx['seller']}"))
        s, b = svc("GET", q); c[t] = len(b) if s == 200 and isinstance(b, list) else f"n/a({s})"
    return c
# Live-show win: the saved-card charge. Marketplace cart: the payment page the buyer completed in the browser (LS_SESSION).
SESSION = os.environ.get("LS_SESSION")
if SESSION:
    cs = stripe("GET", f"/v1/checkout/sessions/{SESSION}"); pi_id = cs["payment_intent"]
    check("the payment page was completed and paid in the Owner's account in test mode", cs["livemode"] is False and cs["status"] == "complete" and cs["payment_status"] == "paid", (cs["status"], cs["payment_status"]))
    o0 = svc("GET", f"/rest/v1/orders?id=eq.{fx['order1']}&select=*")[1][0]
    check("the amount paid equals the total the cart showed", cs["amount_total"] == int(os.environ.get("LS_EXPECT_CENTS", "0")), cs["amount_total"])
    check("the browser's return page did not mark the order paid", o0["payment_status"] != "paid", o0["payment_status"])
    pi0 = stripe("GET", f"/v1/payment_intents/{pi_id}")
    check("a test payment sends nothing to a seller", not pi0.get("transfer_data") and not pi0.get("application_fee_amount"), (pi0.get("transfer_data"), pi0.get("application_fee_amount")))
else:
    pi_id = out["charge1"]["ok"]["paymentIntentId"]
ev = None
for _ in range(10):
    if SESSION:
        evs = stripe("GET", "/v1/events?type=checkout.session.completed&limit=30")["data"]
        ev = next((e for e in evs if e["data"]["object"]["id"] == SESSION), None)
    else:
        evs = stripe("GET", "/v1/events?type=payment_intent.succeeded&limit=30")["data"]
        ev = next((e for e in evs if e["data"]["object"]["id"] == pi_id), None)
    if ev: break
    time.sleep(2)
check("the provider recorded a genuine test payment event for this charge", ev and ev["livemode"] is False and ev["id"].startswith("evt_"), ev and ev.get("id"))
before = order(); print("      before:", before["payment_status"], before.get("status"))
code, text = deliver(ev); print("      notice answered", code, text)
after = order()
check("the signed notice is accepted", code == 200, (code, text))
check("the order is marked paid by the notice, not by the browser", after["payment_status"] == "paid" and before["payment_status"] != "paid", (before["payment_status"], after["payment_status"]))
check("the paid order carries this payment", after["stripe_payment_intent_id"] == pi_id, after["stripe_payment_intent_id"])
rev = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{fx['order1']}&select=kind,amount_cents")[1]
print("      revenue entries:", [(r["kind"], r["amount_cents"]) for r in rev])
check("commission and tax are recorded once each, tax apart from revenue", sorted(r["kind"] for r in rev if r["kind"] in ("marketplace_commission", "sales_tax_collected")) == ["marketplace_commission", "sales_tax_collected"], rev)
c1 = counts(); code2, text2 = deliver(ev); c2 = counts(); again = order()
check("the same notice delivered again changes nothing", code2 == 200 and c1 == c2 and again["payment_status"] == "paid" and again.get("updated_at") == after.get("updated_at"), (code2, text2, c1, c2))
print("      records after settlement:", c2)
bad = dict(ev); bad["data"] = {"object": dict(ev["data"]["object"], amount=1)}
body = json.dumps(bad); t = str(int(time.time()))
req = urllib.request.Request("http://localhost:8080/api/public/stripe/test-webhook", method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1=" + "0" * 64, "content-type": "application/json"})
try: bc = urllib.request.urlopen(req, timeout=30).status
except urllib.error.HTTPError as e: bc = e.code
check("an altered notice with a wrong signature is refused", bc == 400, bc)
json.dump({k: after.get(k) for k in after if "paid" in k or "status" in k or k.endswith("_cents") or "amount" in k}, open(f"{D}/settled.json", "w"), default=str)
print(json.dumps(json.load(open(f"{D}/settled.json")))[:1500])
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
