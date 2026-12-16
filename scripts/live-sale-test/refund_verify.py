#!/usr/bin/env python3
"""After the seller refunded the settled test order through the app: provider records, order record, tax held apart,
the provider's GENUINE refund event delivered locally, and tidy-up of the test seller. Draft backend only."""
import sys, os, json, time, hmac, hashlib, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
from fixtures import stripe, svc, signing_secret
D = os.environ.get("LS_DIR", "/tmp/browser/livesale"); fx = json.load(open(f"{D}/fx.json")); out = json.load(open(f"{D}/out.json")) if os.path.exists(f"{D}/out.json") else {}; rf = json.load(open(f"{D}/refund_out.json")); res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:400]}]"))
def order(): return svc("GET", f"/rest/v1/orders?id=eq.{fx['order1']}&select=*")[1][0]
def deliver(ev):
    body = json.dumps(ev, separators=(",", ":")); t = str(int(time.time()))
    sig = hmac.new(signing_secret(ev).encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request("http://localhost:8080/api/public/stripe/test-webhook", method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read().decode()[:200]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
SESSION = os.environ.get("LS_SESSION"); CENTS = int(os.environ.get("LS_EXPECT_CENTS", "3226"))
pi_id = stripe("GET", f"/v1/checkout/sessions/{SESSION}")["payment_intent"] if SESSION else out["charge1"]["ok"]["paymentIntentId"]
check("the app reported the refund only as done, and an unpaid order as nothing to refund", rf["refund"].get("ok", {}).get("refunded") is True and (SESSION or rf["refund_unpaid"].get("ok", {}).get("refunded") is False), rf)
refunds = stripe("GET", f"/v1/refunds?payment_intent={pi_id}&limit=10")["data"]
check("exactly one refund exists at the provider, for the full charge, succeeded", len(refunds) == 1 and refunds[0]["status"] == "succeeded" and refunds[0]["amount"] == CENTS, [(r["amount"], r["status"]) for r in refunds])
ch = stripe("GET", f"/v1/charges/{refunds[0]['charge']}?expand[]=transfer&expand[]=application_fee")
tr = ch.get("transfer") or {}; fee = ch.get("application_fee") or {}
if SESSION: check("no seller transfer existed for the test payment, so none had to be taken back", not tr, tr)
else:
    check("the seller's share was taken back in full", tr.get("amount_reversed") == tr.get("amount") and tr.get("amount", 0) > 0, (tr.get("amount"), tr.get("amount_reversed")))
    check("the amount PullBid Live kept was returned in full", fee.get("amount_refunded") == fee.get("amount"), (fee.get("amount"), fee.get("amount_refunded")))
o = order()
check("the order is marked refunded with the refunded amount and tax", o["payment_status"] == "refunded" and float(o["refunded_amount"]) == 30.0 and o["refunded_tax_cents"] == 120, (o["payment_status"], o["refunded_amount"], o["refunded_tax_cents"]))
check("the seller's earnings on the refunded order are no longer payable", o.get("payout_held") is True or float(o.get("seller_payout_amount") or 0) == 0 or o.get("payout_eligible_at") is None, {k: o[k] for k in o if "payout" in k})
rev = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{fx['order1']}&select=kind,amount_cents")[1]
tax = sum(r["amount_cents"] for r in rev if r["kind"].startswith("sales_tax"))
check("tax held for authorities for this order nets to zero, with one refund entry", tax == 0 and sum(1 for r in rev if r["kind"] == "sales_tax_refund") == 1, rev)
print("      revenue entries:", [(r["kind"], r["amount_cents"]) for r in rev])
n = svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['buyer']}&select=type,body&order=created_at")[1]
told = [x for x in n if "Refund issued" in (x["body"] or "")]
check("the buyer is told about the refund exactly once, even though the seller pressed twice", len(told) == 1, len(told))
ev = None
for _ in range(10):
    evs = stripe("GET", "/v1/events?type=charge.refunded&limit=30")["data"]
    ev = next((e for e in evs if e["data"]["object"]["payment_intent"] == pi_id), None)
    if ev: break
    time.sleep(2)
before = order(); a = deliver(ev); mid = order(); b = deliver(ev); after = order()
same = lambda x, y: all(x[k] == y[k] for k in ("payment_status", "refunded_amount", "refunded_tax_cents", "status"))
check("the provider's genuine refund notice is accepted and leaves the order's refund figures unchanged, also when repeated", a[0] == 200 and b[0] == 200 and same(before, mid) and same(mid, after), (a, b, {k: (before[k], mid[k]) for k in ("payment_status", "refunded_amount", "status")}))
rev2 = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{fx['order1']}&select=kind,amount_cents")[1]
check("the notice adds no second tax or revenue entry", len(rev2) == len(rev), [(r["kind"], r["amount_cents"]) for r in rev2])
# tidy the shared test seller: label, schedule, and this draft's link to it
r = json.load(open(f"{D}/restore.json"))
a = stripe("POST", f"/v1/accounts/{r['acct']}", {"metadata[seller_id]": r["old_label"], "settings[payouts][schedule][interval]": "daily"})
check("the test seller's earlier label and schedule are restored", (a.get("metadata") or {}).get("seller_id") == r["old_label"] and a["settings"]["payouts"]["schedule"]["interval"] == "daily", a.get("metadata"))
svc("DELETE", f"/rest/v1/stripe_test_accounts?stripe_account_id=eq.{r['acct']}")
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
