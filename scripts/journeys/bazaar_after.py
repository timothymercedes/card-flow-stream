#!/usr/bin/env python3
"""PB Bazaar after the sale, through the app's own staff actions: partial refund, approval, shipped, delivered, refund of the
rest; and a second paid order cancelled before anything is sent (payment returned, stock back once). Two real test
payments made in the browser, settled by the provider's GENUINE event. No supplier is contacted. Draft backend, TEST mode."""
import sys, os, json, re, subprocess, threading
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from bazaar import variant, VARIANT, D
here = os.path.dirname(__file__); F = "bazaarCheckout.functions.ts"
def O(i): return svc("GET", f"/rest/v1/bazaar_orders?id=eq.{i}&select=*")[1][0]
def refunds(i): return svc("GET", f"/rest/v1/bazaar_order_refunds?order_id=eq.{i}&select=*&order=created_at")[1]
def paid_order():
    subprocess.run(["python3", f"{here}/bazaar.py", "phase1"], capture_output=True, text=True, check=True); fx = json.load(open(f"{D}/fx.json"))
    subprocess.run(["lovable", "auth-session", "--user", fx["buyer"], "--json"], capture_output=True, check=True)
    r = subprocess.run(["python3", f"{here}/bazaar_pay.py"], capture_output=True, text=True)
    if not os.path.exists(f"{D}/pay_out.json") or r.returncode: raise SystemExit("payment form: " + r.stdout[-700:] + r.stderr[-700:])
    ret = json.load(open(f"{D}/pay_out.json"))["return_url"]; os.remove(f"{D}/pay_out.json")
    oid = re.search(r"/bazaar/orders/([0-9a-f-]{36})", ret).group(1); session = re.search(r"cs_test_\w+", ret).group(0)
    ev = genuine_event("checkout.session.completed", lambda x: x["id"] == session); assert deliver(ev) == 200
    return fx, oid, stripe("GET", f"/v1/checkout/sessions/{session}")["payment_intent"]
def main():
    stock0 = variant()["quantity"]
    print("— order 1: refund, ship, deliver"); fx, oid, pi = paid_order(); o = O(oid); total = o["total_cents"]
    check("a paid order is waiting for staff approval and 2 units left the stock", o["status"] == "awaiting_fulfillment_approval" and variant()["quantity"] == stock0 - 2, (o["status"], stock0, variant()["quantity"]))
    r = app_call(fx["buyer"], [[F, "refundBazaarOrder", {"orderId": oid, "amountCents": 100, "reason": "self refund", "cancelOrder": False}], [F, "markBazaarShipped", {"orderId": oid, "carrier": "USPS", "tracking": "9400100000000000000000"}]])
    check("a shopper cannot refund or mark their own order shipped", all("err" in x for x in r) and refunds(oid) == [], r)
    s, b = http("POST", URL + "/rest/v1/rpc/bazaar_refund_begin", {"_order_id": oid, "_amount_cents": 100, "_reason": "direct", "_staff": fx["admin"], "_cancel_order": False}, fx["buyer_h"]); s2, b2 = http("POST", URL + "/rest/v1/bazaar_order_refunds", {"order_id": oid, "amount_cents": 100, "reason": "direct", "requested_by": fx["buyer"]}, fx["buyer_h"])
    check("…nor by calling the database directly", s >= 400 and s2 >= 400 and refunds(oid) == [], (s, b, s2, b2))
    r = app_call(fx["admin"], [[F, "markBazaarShipped", {"orderId": oid, "carrier": "USPS", "tracking": "9400100000000000000000"}], [F, "refundBazaarOrder", {"orderId": oid, "amountCents": 500, "reason": "damaged box", "cancelOrder": False}], [F, "refundBazaarOrder", {"orderId": oid, "amountCents": total, "reason": "too much", "cancelOrder": False}]])
    print("      staff:", json.dumps(r)[:400])
    check("an order not yet approved cannot be marked shipped", (r[0].get("ok") or {}).get("error"), r[0])
    rf = refunds(oid); pr = stripe("GET", f"/v1/refunds?payment_intent={pi}")["data"]
    check("staff return $5.00: one provider refund of exactly $5.00, recorded as confirmed, order unchanged, stock unchanged", (r[1].get("ok") or {}).get("error") is None and [x["amount"] for x in pr] == [500] and [(x["amount_cents"], x["state"], x["restocked"]) for x in rf if x["state"] == "confirmed"] == [(500, "confirmed", False)] and O(oid)["status"] == "awaiting_fulfillment_approval" and variant()["quantity"] == stock0 - 2, (pr and [x["amount"] for x in pr], rf))
    check("a refund larger than what is left is refused before any money moves", (r[2].get("ok") or {}).get("error") and len(stripe("GET", f"/v1/refunds?payment_intent={pi}")["data"]) == 1, r[2])
    r = app_call(fx["admin"], [[F, "approveBazaarFulfillment", {"orderId": oid}], [F, "markBazaarShipped", {"orderId": oid, "carrier": "USPS", "tracking": "9400100000000000000000"}], [F, "markBazaarShipped", {"orderId": oid, "carrier": "UPS", "tracking": "1Z0000000000000000"}], [F, "refundBazaarOrder", {"orderId": oid, "reason": "changed mind", "cancelOrder": True}]])
    sh = svc("GET", f"/rest/v1/bazaar_order_shipments?order_id=eq.{oid}&select=*")[1]; ff = svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?select=status,supplier_order_ref,bazaar_order_items!inner(order_id)&bazaar_order_items.order_id=eq.{oid}")[1]
    check("after approval staff record the shipment once (carrier + tracking); a second attempt changes nothing", O(oid)["status"] == "shipped" and len(sh) == 1 and sh[0]["carrier"] == "USPS", (r[1], r[2], sh))
    check("no supplier order number exists: the app placed no supplier order", all(not f["supplier_order_ref"] for f in ff), ff)
    check("a shipped order can no longer be cancelled", (r[3].get("ok") or {}).get("error") and O(oid)["status"] == "shipped", r[3])
    s, mine = http("GET", URL + f"/rest/v1/bazaar_order_shipments?order_id=eq.{oid}&select=tracking_number", None, fx["buyer_h"]); s2, theirs = http("GET", URL + f"/rest/v1/bazaar_order_shipments?order_id=eq.{oid}&select=tracking_number", None, fx["rival_h"]); s3, theirs2 = http("GET", URL + f"/rest/v1/bazaar_order_refunds?order_id=eq.{oid}&select=id", None, fx["rival_h"])
    check("the buyer sees their tracking number and refunds; another shopper sees neither", len(mine) == 1 and theirs == [] and theirs2 == [], (mine, theirs, theirs2))
    n = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['buyer']}&select=body")[1]]; print("      buyer told:", [x for x in n if "PB Bazaar" in x][:3])
    check("the buyer is told about the refund and the shipment, once each", sum("refund" in x.lower() for x in n) == 1 and sum("shipped" in x.lower() for x in n) == 1, n)
    outs = []; ths = [threading.Thread(target=lambda a=a: outs.append(svc("POST", "/rest/v1/rpc/bazaar_refund_begin", {"_order_id": oid, "_amount_cents": a, "_reason": "race " + uuid.uuid4().hex[:8], "_staff": fx["admin"], "_cancel_order": False}))) for a in [total - 500] * 6]; [t.start() for t in ths]; [t.join() for t in ths]
    won = [b for s, b in outs if s == 200]; check("six staff requests for everything that is left, at the same moment: exactly one is accepted", len(won) == 1 and all(s == 400 and ("OVER_REFUND" in str(b) or "REFUND_IN_PROGRESS" in str(b)) for s, b in outs if s != 200), [(s, str(b)[:60]) for s, b in outs])
    svc("POST", "/rest/v1/rpc/bazaar_refund_failed", {"_refund_id": won[0]["refund_id"], "_message": "race test, no money moved"})
    r = app_call(fx["admin"], [[F, "markBazaarDelivered", {"orderId": oid}], [F, "refundBazaarOrder", {"orderId": oid, "reason": "arrived broken", "cancelOrder": False}], [F, "refundBazaarOrder", {"orderId": oid, "amountCents": 1, "reason": "one more cent", "cancelOrder": False}]])
    pr = stripe("GET", f"/v1/refunds?payment_intent={pi}")["data"]; p = stripe("GET", f"/v1/payment_intents/{pi}?expand[]=latest_charge")
    check("marked delivered; a failed attempt frees its amount, and the rest is returned: the provider has refunded exactly what was paid, never more", O(oid)["status"] == "delivered" and sum(x["amount"] for x in pr) == total == p["latest_charge"]["amount_refunded"] and (r[2].get("ok") or {}).get("error"), (O(oid)["status"], [x["amount"] for x in pr], total, r[2]))
    check("delivered goods are not put back in stock by a refund", variant()["quantity"] == stock0 - 2 and not any(x["restocked"] for x in refunds(oid)), variant()["quantity"])
    print("— order 2: cancelled before anything is sent"); fx, oid2, pi2 = paid_order(); t2 = O(oid2)["total_cents"]
    check("the second paid order took 2 more units", variant()["quantity"] == stock0 - 4, variant()["quantity"])
    c = [F, "refundBazaarOrder", {"orderId": oid2, "reason": "buyer asked to cancel", "cancelOrder": True}]; r = app_call(fx["admin"], [c, c])
    pr = stripe("GET", f"/v1/refunds?payment_intent={pi2}")["data"]; ff = svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?select=status,bazaar_order_items!inner(order_id)&bazaar_order_items.order_id=eq.{oid2}")[1]
    print("      cancel:", json.dumps(r)[:300])
    check("cancel and refund: the whole payment is returned once, the order is cancelled and its fulfillment closed", [x["amount"] for x in pr] == [t2] and O(oid2)["status"] == "canceled" and [f["status"] for f in ff] == ["canceled"] and (r[1].get("ok") or {}).get("error"), ([x["amount"] for x in pr], O(oid2)["status"], ff, r[1]))
    check("its 2 units are back on sale exactly once (pressed twice)", variant()["quantity"] == stock0 - 2, (stock0, variant()["quantity"]))
    s, b = svc("POST", "/rest/v1/rpc/bazaar_refund_confirm", {"_refund_id": refunds(oid2)[0]["id"], "_stripe_refund_id": pr[0]["id"]}); check("a repeated confirmation is recognised and returns no stock twice", b == "already_confirmed" and variant()["quantity"] == stock0 - 2, (s, b))
    r = app_call(fx["admin"], [[F, "markBazaarShipped", {"orderId": oid2, "carrier": "USPS", "tracking": "9400100000000000000001"}]]); check("a cancelled order cannot be shipped", (r[0].get("ok") or {}).get("error") and O(oid2)["status"] == "canceled", r)
    done()
if __name__ == "__main__": main()
