#!/usr/bin/env python3
"""PB Bazaar CART checkout through the app's own step: quantities above stock are refused, a cart holds its stock, and an
abandoned payment gives the stock back when the provider's GENUINE 'payment page expired' event arrives (once).
No payment is made and no supplier is contacted. Draft backend, TEST mode."""
import sys, os, uuid, json, time
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from bazaar import variant, VARIANT
F = "bazaarCheckout.functions.ts"; ADDR = {"name": "Test Buyer", "line1": "1 Centre St", "city": "New York", "state": "NY", "postalCode": "10007", "country": "US"}
def start(uid, qty, v=VARIANT): return app_call(uid, [[F, "startBazaarCheckout", {"source": "cart", "items": [{"variantId": v, "quantity": qty}], "address": ADDR, "environment": "sandbox"}]])[0]
def mine(uid): return svc("GET", f"/rest/v1/bazaar_orders?buyer_id=eq.{uid}&select=*&order=created_at")[1]
def main():
    run = uuid.uuid4().hex[:8]; a = Member("bca", run, ADDRESS); b = Member("bcb", run, ADDRESS); accept_agreements(a); accept_agreements(b); real = variant()["quantity"]; price = variant()["price_cents"]
    held = lambda: sum(x["quantity"] for x in svc("GET", f"/rest/v1/bazaar_inventory_reservations?variant_id=eq.{VARIANT}&status=eq.active&select=quantity")[1])
    must(*svc("PATCH", f"/rest/v1/bazaar_product_variants?id=eq.{VARIANT}", {"quantity": 4})); stock = 4; held0 = held(); print("      stock set to 4 for this run (was", real, "), price", price, "held", held0)
    try: run_checks(a, b, stock, price, held, held0)
    finally: must(*svc("PATCH", f"/rest/v1/bazaar_product_variants?id=eq.{VARIANT}", {"quantity": real})); print("      stock restored to", variant()["quantity"])
    done()
def run_checks(a, b, stock, price, held, held0):
    r = start(a.id, 50 if stock < 50 else stock + 1) if stock < 50 else {"skipped": True}; print("      over stock:", json.dumps(r)[:200])
    check("a cart asking for more than is in stock is refused: no order, no hold", stock >= 50 or (((r.get("ok") or {}).get("error") or r.get("err")) and variant()["quantity"] == stock and [o for o in mine(a.id) if o["status"] not in ("canceled", "expired")] == []), (r, variant()["quantity"]))
    r = start(a.id, 1, str(uuid.uuid4())); check("an unknown item is refused", (r.get("ok") or {}).get("error") or r.get("err"), r)
    r = start(a.id, 3); ok = r.get("ok") or {}; print("      cart of 3:", json.dumps({k: (v if k != "clientSecret" else "…") for k, v in ok.items()})[:300])
    o = mine(a.id)[-1]; check("a cart of 3 creates one unpaid order and takes 3 units out of what others can buy", ok.get("clientSecret") and o["source"] == "cart" and held() == held0 + 3 and variant()["quantity"] == stock and o["status"] not in ("paid",), (ok.get("error"), o["status"], variant()["quantity"]))
    check("its total is 3 items + shipping + tax, in cents, and nothing is marked paid", o["subtotal_cents"] == 3 * price and o["total_cents"] == o["subtotal_cents"] + o["shipping_cents"] + o["tax_cents"] and o["paid_at"] is None, {k: o[k] for k in ("subtotal_cents", "shipping_cents", "tax_cents", "total_cents")})
    left = stock - 3; r2 = start(b.id, left + 1)
    check("another shopper cannot buy the held units", ((r2.get("ok") or {}).get("error") or r2.get("err")) and held() == held0 + 3, r2)
    sess = [s for s in stripe("GET", "/v1/checkout/sessions?limit=20")["data"] if s.get("client_reference_id") == o["id"]]; check("the payment page belongs to this order and asks for exactly its total", len(sess) == 1 and sess[0]["amount_total"] == o["total_cents"], [(s["id"], s["amount_total"]) for s in sess])
    stripe("POST", f"/v1/checkout/sessions/{sess[0]['id']}/expire", {}); ev = genuine_event("checkout.session.expired", lambda x: x["id"] == sess[0]["id"])
    c1 = deliver(ev); after = stock if held() == held0 else -1; c2 = deliver(ev); o2 = [x for x in mine(a.id) if x["id"] == o["id"]][0]
    check("when the payment page expires unpaid (the provider's genuine event), the 3 held units are free again and the order is closed as expired", c1 == 200 and after == stock and o2["status"] == "expired" and o2["paid_at"] is None, (c1, after, stock, o2["status"]))
    check("the same event delivered again returns nothing twice", c2 == 200 and held() == held0 and variant()["quantity"] == stock, (c2, held(), variant()["quantity"]))
    ff = svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?select=supplier_order_ref,bazaar_order_items!inner(order_id)&bazaar_order_items.order_id=eq.{o['id']}")[1]; check("no supplier order exists for it", all(not f["supplier_order_ref"] for f in ff), ff)
main()
