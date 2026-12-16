#!/usr/bin/env python3
"""Marketplace: cancelling an accepted offer, the 30-minute unpaid release, a cart item that sold to someone else,
package protection on $100+ items and one package for two items of the same seller. Real signed-in members through the
app's own steps. Draft backend, TEST mode only; no payment is taken."""
import sys, os, json, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from marketplace import listing, L, orders, notes, buy
D = "/tmp/browser/mkt4"; os.makedirs(D, exist_ok=True)
def soon(h=2): return (datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(hours=h)).isoformat() + "Z"
def offer(m, l, seller, amount): return m.rest("POST", "offers", {"listing_id": l["id"], "buyer_id": m.id, "buyer_username": "jr", "seller_id": seller.id, "amount": amount, "expires_at": soon()})
def call(uid, fn_file, fn, data): return app_call(uid, [[fn_file, fn, data]])[0]
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("m2s", run, SELLER); b1 = Member("m2a", run, ADDRESS); b2 = Member("m2b", run, ADDRESS)
    test_seller_account(seller.id, D)
    try:
        print("— buyer cancels an accepted offer")
        it = must(*listing(seller, f"M2 {run} offer item", price=20, listing_type="buy_now", accepts_offers=True))[0]
        o1 = must(*offer(b1, it, seller, 16))[0]; must(*seller.rpc("accept_listing_offer", {"_offer_id": o1["id"]}))
        r = call(b1.id, "acceptedOfferCheckout.functions.ts", "prepareAcceptedOfferOrder", {"listingId": it["id"]}); od = orders(f"listing_id=eq.{it['id']}")
        check("the accepted buyer gets one unpaid order at the $16.00 offer price", "ok" in r and len(od) == 1 and round((float(od[0]["amount"]) - float(od[0]["shipping_amount"] or 0)) * 100) == 1600 and od[0]["payment_status"] == "awaiting_payment", (r, od and od[0]["amount"]))
        r = call(b1.id, "acceptedOfferCheckout.functions.ts", "prepareAcceptedOfferOrder", {"listingId": it["id"]}); check("asking again reuses the same order", len(orders(f"listing_id=eq.{it['id']}")) == 1, r)
        r = call(b2.id, "acceptedOfferCheckout.functions.ts", "cancelAcceptedOffer", {"listingId": it["id"]}); check("another member cannot cancel it", L(it["id"])["closed_by"] == "offer" and ("ok" not in r or r["ok"].get("ok") is False), r)
        r = call(b2.id, "acceptedOfferCheckout.functions.ts", "prepareAcceptedOfferOrder", {"listingId": it["id"]}); check("another member cannot get an order for it", len(orders(f"listing_id=eq.{it['id']}")) == 1 and ("err" in r or "error" in (r.get("ok") or {})), r)
        r = call(b1.id, "acceptedOfferCheckout.functions.ts", "cancelAcceptedOffer", {"listingId": it["id"]}); l = L(it["id"]); od = orders(f"listing_id=eq.{it['id']}&payment_status=eq.awaiting_payment")
        check("the buyer cancels before paying: no unpaid order remains and the listing is back on sale at its own $20.00", "ok" in r and r["ok"].get("ok") is True and l["closed_by"] is None and float(l["price"]) == 20 and od == [], (r, l["closed_by"], od))
        r = call(b1.id, "acceptedOfferCheckout.functions.ts", "cancelAcceptedOffer", {"listingId": it["id"]}); check("cancelling twice changes nothing", "ok" in r and r["ok"].get("ok") is False, r)
        s, b = buy(b2, it, 24, 4); check("another buyer can now Buy Now at the list price", s == 201, (s, b))
        print("— 30 minutes unpaid")
        it2 = must(*listing(seller, f"M2 {run} expiry item", price=30, listing_type="buy_now", accepts_offers=True))[0]
        o2 = must(*offer(b1, it2, seller, 25))[0]; must(*seller.rpc("accept_listing_offer", {"_offer_id": o2["id"]})); call(b1.id, "acceptedOfferCheckout.functions.ts", "prepareAcceptedOfferOrder", {"listingId": it2["id"]})
        s, x = cron("/api/public/hooks/expire-offers"); check("inside the 30 minutes the scheduled check leaves it reserved", L(it2["id"])["closed_by"] == "offer", (s, x))
        past = (datetime.datetime.now(datetime.UTC) - datetime.timedelta(minutes=31)).isoformat(); s, x = svc("PATCH", f"/rest/v1/listings?id=eq.{it2['id']}", {"closed_at": past})
        if s >= 300: print("      could not move the acceptance time back:", x)
        s, x = cron("/api/public/hooks/expire-offers"); l2 = L(it2["id"]); print("      scheduled check:", json.dumps(x)[:300])
        check("after 30 minutes unpaid the listing returns to sale at its original $30.00 and the unpaid order is gone", l2["closed_by"] is None and float(l2["price"]) == 30 and orders(f"listing_id=eq.{it2['id']}&payment_status=eq.awaiting_payment") == [], (l2["closed_by"], s))
        n1 = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{b1.id}&select=body&order=created_at.desc&limit=6")[1]]; cron("/api/public/hooks/expire-offers")
        n2 = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{b1.id}&select=body&order=created_at.desc&limit=6")[1]]; print("      buyer told:", n1[:2])
        check("the buyer is told once; running the check again tells nobody twice", n1 == n2 and any("offer" in (b or "").lower() for b in n1), n1[:3])
        s, x = http("POST", "http://localhost:8080/api/public/hooks/expire-offers", {}, {}); check("the scheduled check refuses a caller without the scheduler's credential", s in (401, 403), s)
        print("— an item in a cart sells to someone else")
        it3 = must(*listing(seller, f"M2 {run} contested", price=40, listing_type="buy_now", accepts_offers=True))[0]
        s, mine = buy(b2, it3, 44, 4); check("a buyer puts the item in their cart (unpaid order)", s == 201, (s, mine)); oid = mine[0]["id"]
        q0 = call(b2.id, "cartQuote.functions.ts", "getCartQuote", {"sellerId": seller.id, "orderIds": [oid], "environment": "sandbox"}); print("      quote before:", json.dumps(q0)[:260])
        check("the cart shows a ready, itemized total", "ok" in q0 and q0["ok"].get("ready") is True, q0)
        s1, x1 = offer(b1, it3, seller, 39); s2, x2 = buy(b1, it3, 44, 4)
        check("while it waits in that buyer's cart, nobody else can offer on it or buy it (no two buyers can be sold the same item)", s1 >= 400 and "another buyer" in str(x1) and s2 >= 400, (s1, x1, s2, x2))
        rm = lambda m: http("DELETE", f"{URL}/rest/v1/orders?id=eq.{oid}&payment_status=eq.awaiting_payment", None, {k: v for k, v in m.h.items() if k != "Prefer"})   # exactly what the cart's Remove button sends
        s, x = rm(b1); check("another member cannot remove it from that buyer's cart", len(orders(f"id=eq.{oid}")) == 1, (s, x))
        s, x = rm(b2); s1, x1 = offer(b1, it3, seller, 39)
        check("when the buyer removes it from the cart the item is free again for others", orders(f"id=eq.{oid}&payment_status=eq.awaiting_payment") == [] and s1 == 201, (s, x, s1, x1))
        print("— package protection and one package")
        big = must(*listing(seller, f"M2 {run} graded slab", price=150, listing_type="buy_now"))[0]; small = must(*listing(seller, f"M2 {run} second card", price=12, listing_type="buy_now"))[0]
        a = must(*buy(b1, big, 154, 4))[0]["id"]; b_ = must(*buy(b1, small, 16, 4))[0]["id"]
        sync = call(b1.id, "cartShipping.functions.ts", "syncCartShipping", {"sellerId": seller.id}) ; qq = call(b1.id, "cartQuote.functions.ts", "getCartQuote", {"sellerId": seller.id, "orderIds": [a, b_], "environment": "sandbox"})
        print("      shipping sync:", json.dumps(sync)[:200]); print("      quote:", json.dumps(qq)[:700])
        lines = {x["label"] if "label" in x else x.get("key"): x.get("cents", x.get("amountCents")) for x in ((qq.get("ok") or {}).get("lines") or [])}
        ship = sum(round(float(o["shipping_amount"] or 0) * 100) for o in orders(f"id=in.({a},{b_})"))
        check("two items from one seller ship as one package: shipping is charged once, not $4.00 twice", "ok" in qq and qq["ok"].get("ready") and ship < 800, (ship, lines))
        ins = [k for k in lines if k and "protect" in str(k).lower() or "insur" in str(k).lower()]
        check("a package worth $100 or more carries buyer-paid package protection, shown as its own line before payment", bool(ins) and all((lines[k] or 0) > 0 for k in ins), lines)
    finally:
        print("      test seller label restored:", restore(D))
    done()
if __name__ == "__main__": main()
