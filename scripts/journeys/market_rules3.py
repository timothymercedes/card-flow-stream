#!/usr/bin/env python3
"""Marketplace: store coupons (every rule), and a buyer in another country (international processing line) through the
cart's own quote. Real signed-in members through the app's own steps. Draft backend, TEST mode only; no payment is taken."""
import sys, os, json, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from marketplace import listing, L, orders, notes, buy
D = "/tmp/browser/mkt5"; os.makedirs(D, exist_ok=True)
def call(uid, fn_file, fn, data): return app_call(uid, [[fn_file, fn, data]])[0]
def quote(m, seller, ids): return call(m.id, "cartQuote.functions.ts", "getCartQuote", {"sellerId": seller.id, "orderIds": ids, "environment": "sandbox"})
def item_cents(o): return round((float(o["amount"]) - float(o["shipping_amount"] or 0)) * 100)
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("m3s", run, SELLER); s2 = Member("m3t", run, SELLER); b1 = Member("m3a", run, ADDRESS); b2 = Member("m3b", run, ADDRESS)
    ca = Member("m3c", run, {**ADDRESS, "address_line1": "100 Queen St W", "address_city": "Toronto", "address_state": "ON", "address_zip": "M5H 2N2", "address_country": "CA"})
    test_seller_account(seller.id, D)
    try:
        print("— store coupons")
        code = ("SAVE" + run[:6]).upper()
        s, c = seller.rest("POST", "store_coupons", {"seller_id": seller.id, "code": code, "kind": "percent", "value": 10, "min_subtotal": 20, "max_uses": 1, "active": True}); print("      coupon:", s, json.dumps(c)[:200])
        check("an approved seller creates a 10% coupon for their own store (minimum $20, one use)", s == 201, (s, c))
        s, x = b1.rest("POST", "store_coupons", {"seller_id": seller.id, "code": "HACK" + run[:5].upper(), "kind": "percent", "value": 90, "active": True}); check("a buyer cannot create a coupon for someone else's store", s >= 400, (s, x))
        it = must(*listing(seller, f"M3 {run} coupon item", price=50, listing_type="buy_now"))[0]; s, mine = buy(b1, it, 54, 4); assert s == 201, mine; oid = mine[0]["id"]
        small = must(*listing(seller, f"M3 {run} small item", price=10, listing_type="buy_now"))[0]; s, sm = buy(b2, small, 14, 4); assert s == 201, sm
        other = must(*listing(s2, f"M3 {run} other store", price=50, listing_type="buy_now"))[0]; s, ot = buy(b2, other, 54, 4); assert s == 201, ot
        ship0 = float(orders(f"id=eq.{oid}")[0]["shipping_amount"] or 0); q0 = quote(b1, seller, [oid]); print("      quote before:", json.dumps(q0)[:300])
        r = call(b2.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [sm[0]["id"]], "code": code}); check("the coupon is refused under its $20 minimum", "error" in (r.get("ok") or {}) or "err" in r, r)
        r = call(b2.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [ot[0]["id"]], "code": code}); check("the coupon is refused on another store's order", "error" in (r.get("ok") or {}) or "err" in r, r)
        r = call(b2.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [oid], "code": code}); check("a member cannot apply a coupon to someone else's order", ("error" in (r.get("ok") or {}) or "err" in r) and item_cents(orders(f"id=eq.{oid}")[0]) == 5000, r)
        r = call(b1.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [oid], "code": "NOPE" + run[:5].upper()}); check("an unknown code is refused", "error" in (r.get("ok") or {}) or "err" in r, r)
        r = call(b1.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [oid], "code": code}); o = orders(f"id=eq.{oid}")[0]; print("      applied:", r, "item now", item_cents(o), "shipping", o["shipping_amount"])
        check("the buyer applies it: $5.00 off the $50.00 item, shipping untouched", (r.get("ok") or {}).get("discount") == 5 and item_cents(o) == 4500 and float(o["shipping_amount"] or 0) == ship0, (r, item_cents(o)))
        q1 = quote(b1, seller, [oid]); print("      quote after:", json.dumps(q1)[:300])
        t0 = (q0.get("ok") or {}).get("totalCents") or (q0.get("ok") or {}).get("total_cents"); t1 = (q1.get("ok") or {}).get("totalCents") or (q1.get("ok") or {}).get("total_cents")
        check("the cart's payable total falls by the discount and the tax on it, never more than the old total", t0 and t1 and 500 <= t0 - t1 <= 600, (t0, t1))
        r = call(b1.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [oid], "code": code}); check("applying it a second time gives nothing more", item_cents(orders(f"id=eq.{oid}")[0]) == 4500, r)
        it2 = must(*listing(seller, f"M3 {run} second buyer", price=60, listing_type="buy_now"))[0]; s, m2 = buy(b2, it2, 64, 4); assert s == 201, m2
        r = call(b2.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [m2[0]["id"]], "code": code}); check("the one-use coupon is spent: a second buyer is refused", ("error" in (r.get("ok") or {}) or "err" in r) and item_cents(orders(f"id=eq.{m2[0]['id']}")[0]) == 6000, r)
        code2 = ("OLD" + run[:6]).upper(); must(*seller.rest("POST", "store_coupons", {"seller_id": seller.id, "code": code2, "kind": "percent", "value": 10, "active": True, "expires_at": "2026-01-01T00:00:00Z"}))
        r = call(b2.id, "coupons.functions.ts", "applyStoreCoupon", {"orderIds": [m2[0]["id"]], "code": code2}); check("an expired coupon is refused", "error" in (r.get("ok") or {}) or "err" in r, r)
        s, x = b1.rest("PATCH", f"coupon_redemptions?order_id=eq.{oid}", {"discount": 0}); s2_, x2 = b1.rest("PATCH", f"orders?id=eq.{oid}", {"amount": 1}); check("the buyer cannot lower their order's price themselves", item_cents(orders(f"id=eq.{oid}")[0]) == 4500, (s, s2_))
        print("— a buyer in another country")
        it3 = must(*listing(seller, f"M3 {run} export item", price=100, listing_type="buy_now"))[0]; s, m3 = buy(ca, it3, 104, 4); print("      order for the Canadian buyer:", s, json.dumps(m3)[:200])
        if s == 201:
            qi = quote(ca, seller, [m3[0]["id"]]); k = qi.get("ok") or {}; print("      quote:", json.dumps(qi)[:700])
            def intl_of(q): return sum(l["cents"] for l in q.get("lines", []) if "intl" in l["key"].lower() or "international" in l["label"].lower())
            intl = intl_of(k)
            check("the cart quote for a buyer outside the seller's country carries the 4% international line on the item price ($4.00 on $100.00), shown before paying", intl == 400, (intl, list(k.keys())[:30]))
            dom = quote(b1, seller, [oid]).get("ok") or {}; check("a domestic buyer's quote has no international line", intl_of(dom) == 0, list(dom.keys())[:30])
        else: check("a buyer in Canada can place the order to be quoted", False, (s, m3))
    finally:
        print("      test seller label restored:", restore(D))
    done()
if __name__ == "__main__": main()
