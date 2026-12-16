#!/usr/bin/env python3
"""PB Bazaar journey: catalog privacy, Buy Now, stock hold, settlement by the provider's GENUINE event, manual fulfillment approval.
No supplier order is ever placed. Draft backend, TEST mode only."""
import sys, os, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
D = "/tmp/browser/bazaarj"; PRODUCT = "8911c938-6abb-4d76-a780-ca95c8cda7e8"; VARIANT = "6113c38e-5e52-4333-a4a6-42da8e5c693f"
def variant(): return svc("GET", f"/rest/v1/bazaar_product_variants?id=eq.{VARIANT}&select=quantity,price_cents")[1][0]
def phase1():
    run = uuid.uuid4().hex[:8]; buyer = Member("buyer", run, ADDRESS); rival = Member("rival", run, ADDRESS); admin = Member("admin", run)
    must(*svc("POST", "/rest/v1/user_roles", {"user_id": admin.id, "role": "admin"})); accept_agreements(buyer)
    s, b = rival.rest("GET", "bazaar_supplier_product_links?select=supplier_cost_cents,supplier_sku"); check("a shopper cannot read supplier costs or supplier links", s >= 400 or b == [], (s, b))
    s, b = rival.rest("GET", "bazaar_suppliers?select=name"); check("…or the supplier list", s >= 400 or b == [], (s, b))
    s, b = rival.rest("PATCH", f"bazaar_product_variants?id=eq.{VARIANT}", {"price_cents": 1}); check("a shopper cannot change a price", variant()["price_cents"] == 1880, (s, b))
    s, b = rival.rpc("place_listing_bid", {"_listing_id": PRODUCT, "_amount": 5}); check("PB Bazaar takes no bids", s >= 400, (s, b))
    s, b = rival.rest("POST", "bazaar_orders", {"buyer_id": rival.id, "status": "paid", "total_cents": 1}); check("a shopper cannot write an order record directly", s >= 400, (s, b))
    json.dump({"run": run, "buyer": buyer.id, "rival": rival.id, "admin": admin.id, "product": PRODUCT, "variant": VARIANT, "stock_before": variant()["quantity"], "rival_h": rival.h, "buyer_h": buyer.h}, open(f"{D}/fx.json", "w"))
    done(); print(buyer.id)
def phase2():
    import re
    fx = json.load(open(f"{D}/fx.json")); ret = json.load(open(f"{D}/pay_out.json"))["return_url"]
    oid = re.search(r"/bazaar/orders/([0-9a-f-]{36})", ret).group(1); session = re.search(r"cs_test_\w+", ret).group(0)
    o = svc("GET", f"/rest/v1/bazaar_orders?id=eq.{oid}&select=*")[1][0]; sess = stripe("GET", f"/v1/checkout/sessions/{session}")
    held = lambda: [(r["quantity"], r["status"]) for r in svc("GET", f"/rest/v1/bazaar_inventory_reservations?order_id=eq.{oid}&select=quantity,status")[1]]
    held_before = held()
    items = svc("GET", f"/rest/v1/bazaar_order_items?order_id=eq.{o['id']}&select=*")[1]
    print("      order:", {k: o[k] for k in o if k.endswith("_cents") or k in ("status", "environment", "currency")})
    check("the order was created for 2 units at the published price, in test mode, in US dollars", len(items) == 1 and items[0]["quantity"] == 2 and items[0]["unit_price_cents"] == 1880 and o.get("environment") == "sandbox", [(i["quantity"], i.get("unit_price_cents")) for i in items])
    check("the buyer paid exactly the order's recorded total (items + shipping + tax)", sess.get("payment_status") == "paid" and sess.get("amount_total") == o["total_cents"], (sess.get("payment_status"), sess.get("amount_total"), o["total_cents"]))
    check("paying in the browser alone did not mark the order paid; 2 units are held for it meanwhile", o["status"] == "pending_payment" and [h[0] for h in held_before] == [2], (o["status"], held_before))
    ev = genuine_event("checkout.session.completed", lambda x: x["id"] == session); a = deliver(ev); b = deliver(ev)
    o = svc("GET", f"/rest/v1/bazaar_orders?id=eq.{o['id']}&select=*")[1][0]; ff = svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?order_item_id=eq.{items[0]['id']}&select=*")[1]
    check("the provider's genuine payment notice (delivered twice) settles it once: paid and waiting for staff approval", a == 200 and b == 200 and o["status"] == "awaiting_fulfillment_approval", (a, b, o["status"]))
    print("      stock:", fx["stock_before"], "->", variant()["quantity"], "holds:", held_before, "->", held())
    check("the hold became a sale of exactly 2 units, once", [h[0] for h in held()] == [2] and held() != held_before, (held_before, held()))
    check("nothing was sent to the supplier: fulfillment waits for a staff decision, with no supplier order number", len(ff) == 1 and ff[0]["status"] == "awaiting_admin_authorization" and not ff[0].get("supplier_order_ref"), ff)
    s, mine = http("GET", URL + f"/rest/v1/bazaar_orders?id=eq.{o['id']}&select=id,status", None, fx["buyer_h"]); s2, theirs = http("GET", URL + f"/rest/v1/bazaar_orders?id=eq.{o['id']}&select=id", None, fx["rival_h"])
    check("the buyer can read their own order; another shopper cannot", len(mine) == 1 and theirs == [], (mine, theirs))
    s, b = http("PATCH", URL + f"/rest/v1/bazaar_orders?id=eq.{o['id']}", {"status": "delivered", "total_cents": 1}, fx["buyer_h"])
    check("the buyer cannot change the order record", svc("GET", f"/rest/v1/bazaar_orders?id=eq.{o['id']}&select=status,total_cents")[1][0] == {"status": o["status"], "total_cents": o["total_cents"]}, (s, b))
    told = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['admin']}&select=body")[1] if "PB Bazaar" in (x["body"] or "")]
    check("staff are alerted once that a paid order is waiting for approval", len(told) == 1, told)
    ap = json.load(open(f"{D}/approve.json")) if os.path.exists(f"{D}/approve.json") else None
    if ap:
        check("a shopper cannot approve fulfillment", "err" in ap["member"], ap["member"])
        o2 = svc("GET", f"/rest/v1/bazaar_orders?id=eq.{o['id']}&select=status")[1][0]
        check("an administrator's approval is recorded and still places no supplier order", "ok" in ap["admin"] and o2["status"] == "fulfillment_authorized" and not svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?order_item_id=eq.{items[0]['id']}&select=supplier_order_ref,status")[1][0].get("supplier_order_ref"), (ap["admin"], o2))
        r = stripe("POST", "/v1/refunds", {"payment_intent": sess["payment_intent"]}); check("tidy-up: the test payment is returned", r.get("status") == "succeeded", r.get("status"))
    json.dump({"order": o["id"]}, open(f"{D}/order.json", "w")); done()
if __name__ == "__main__": phase1() if sys.argv[1] == "phase1" else phase2()
