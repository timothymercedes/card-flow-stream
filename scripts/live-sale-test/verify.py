#!/usr/bin/env python3
"""Verifies the in-app live-show charge made by the signed-in test buyer, then tidies the test payment and restores the test seller's label."""
import sys, os, json, time, hmac, hashlib, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
from fixtures import stripe, svc, signing_secret
fx = json.load(open("/tmp/browser/livesale/fx.json")); out = json.load(open("/tmp/browser/livesale/out.json")); res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:300]}]"))
try:
    c1, c2, d = out["charge1"].get("ok") or {}, out["charge1_again"].get("ok") or {}, out["declined"].get("ok") or {}
    check("the app accepted the charge for the signed-in buyer's own order", c1.get("status") == "processing" and c1.get("paymentIntentId"), out["charge1"])
    pi = stripe("GET", f"/v1/payment_intents/{c1['paymentIntentId']}")
    o = svc("GET", f"/rest/v1/orders?id=eq.{fx['order1']}&select=*")[1][0]
    check("the payment exists in the Owner's account in test mode and succeeded", pi.get("livemode") is False and pi.get("status") == "succeeded", (pi.get("livemode"), pi.get("status")))
    check("the seller's share is routed to the test seller", (pi.get("transfer_data") or {}).get("destination") == fx["acct"], pi.get("transfer_data"))
    check("buyer charge = item + shipping + buyer fees + tax, as recorded on the order", pi["amount"] == o["final_charged_total_cents"] and pi["amount"] >= 3000, (pi["amount"], o["final_charged_total_cents"]))
    fee = pi.get("application_fee_amount") or 0
    check("amount kept by PullBid Live + seller share = buyer charge", fee + round(float(o["seller_payout_amount"]) * 100) == pi["amount"], (fee, o["seller_payout_amount"], pi["amount"]))
    check("shipping ($5.00) stays with PullBid Live, not the seller", fee >= 500 + round(float(o["commission_amount"]) * 100), (fee, o["commission_amount"]))
    print(f"      charged ${pi['amount']/100:.2f}; kept ${fee/100:.2f} (commission ${float(o['commission_amount']):.2f}, shipping $5.00, tax ${o['tax_cents']/100:.2f}, platform fee ${o['platform_fee_cents']/100:.2f}, processing ${o['processing_fee_cents']/100:.2f}); seller share ${float(o['seller_payout_amount']):.2f}")
    check("the order records the payment but is NOT marked paid by the app itself", o["stripe_payment_intent_id"] == pi["id"] and o["payment_status"] != "paid", o["payment_status"])
    check("asking again returns the same payment, not a second charge", c2.get("paymentIntentId") == pi["id"], out["charge1_again"])
    n = stripe("GET", f"/v1/payment_intents?customer={fx['customer']}&limit=20")["data"]
    check("exactly one successful payment exists for this buyer", sum(1 for x in n if x["status"] == "succeeded") == 1, [(x["id"][-6:], x["status"]) for x in n])
    # declined card
    o2 = svc("GET", f"/rest/v1/orders?id=eq.{fx['order2']}&select=payment_status,payment_failure_count,payment_retry_deadline")[1][0]
    check("a declined card is reported to the buyer as failed", d.get("status") == "failed" and "declined" in (d.get("message") or ""), out["declined"])
    check("the failed order is marked failed with one failure and a retry deadline", o2["payment_status"] == "failed" and o2["payment_failure_count"] == 1 and o2["payment_retry_deadline"], o2)
    nt = svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['buyer']}&type=eq.payment_failed&select=id")[1]
    check("the buyer is told once that the payment failed", isinstance(nt, list) and len(nt) == 1, nt)
    # simulated signed notice (a genuine one cannot reach a draft)
    secret = signing_secret({})
    if secret:
        body = json.dumps({"id": "evt_sim_" + pi["id"][-8:], "object": "event", "type": "payment_intent.succeeded", "livemode": False, "api_version": "2024-12-18.acacia", "created": int(time.time()), "data": {"object": pi}})
        t = str(int(time.time())); sig = hmac.new(secret.encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
        req = urllib.request.Request("http://localhost:8080/api/public/stripe/test-webhook", method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"})
        try: code = urllib.request.urlopen(req, timeout=40).status
        except urllib.error.HTTPError as e: code = e.code
        o3 = svc("GET", f"/rest/v1/orders?id=eq.{fx['order1']}&select=payment_status")[1][0]
        print(f"INFO  simulated signed payment notice -> answered {code}; order payment status is now '{o3['payment_status']}'")
        check("the simulated notice is acknowledged", code == 200, code)
        print("BLOCKED  order settlement from the notice: " + ("order was marked paid" if o3["payment_status"] == "paid" else "the settlement gate refused, as designed while real credentials are present in this workspace"))
finally:
    # tidy: return the test payment in full (seller share and kept amount included), restore the test seller's label
    try:
        rf = stripe("POST", "/v1/refunds", {"payment_intent": out["charge1"]["ok"]["paymentIntentId"], "reverse_transfer": "true", "refund_application_fee": "true"}, idem="ls-refund-" + fx["order1"])
        check("the test payment is refunded in full, taking back the seller's share", rf.get("status") == "succeeded", rf)
    except Exception as e: check("the test payment is refunded in full", False, e)
    r = json.load(open("/tmp/browser/livesale/restore.json")); a = stripe("POST", f"/v1/accounts/{r['acct']}", {"metadata[seller_id]": r["old_label"]})
    check("the test seller's earlier label is restored", (a.get("metadata") or {}).get("seller_id") == r["old_label"], a.get("metadata"))
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
