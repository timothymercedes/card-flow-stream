#!/usr/bin/env python3
"""Marketplace cart shipping scenarios through the app's own cart step: one card, two cards, three cards, a $20+ card,
a seller's own shipping price, and a non-card item. Shipping is charged once per seller package. No payment is taken."""
import sys, os, uuid, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from marketplace import orders
D = "/tmp/browser/mship"; os.makedirs(D, exist_ok=True)
PH = None
def item(seller, title, price, ship=0, category="pokemon"):
    from marketplace import PHOTOS
    return must(*seller.rest("POST", "listings", {"seller_id": seller.id, "title": title, "category": category, "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "shipping_price": ship, "price": price, "listing_type": "buy_now"}))[0]
def cart(buyer, seller, ls):
    ids = []
    for l in ls:
        s, o = buyer.rest("POST", "orders?select=id", {"listing_id": l["id"], "buyer_id": buyer.id, "seller_id": seller.id, "title": l["title"], "amount": float(l["price"]) + float(l["shipping_price"] or 0), "shipping_amount": float(l["shipping_price"] or 0), "quantity": 1, "item_image_url": l["image_url"], "status": "pending", "payment_status": "awaiting_payment", "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"}); assert s == 201, o; ids.append(o[0]["id"])
    app_call(buyer.id, [["cartShipping.functions.ts", "syncCartShipping", {}]])
    q = app_call(buyer.id, [["cartQuote.functions.ts", "getCartQuote", {"sellerId": seller.id, "orderIds": ids, "environment": "sandbox"}]])[0].get("ok") or {}
    rows = orders("id=in.(" + ",".join(ids) + ")"); ship = round(sum(float(r["shipping_amount"] or 0) for r in rows) * 100); lines = {l["key"]: l["cents"] for l in q.get("lines", [])}
    for i in ids: http("DELETE", f"{URL}/rest/v1/orders?id=eq.{i}&payment_status=eq.awaiting_payment", None, {k: v for k, v in buyer.h.items() if k != "Prefer"})
    return ship, lines, q
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("shs", run, SELLER); buyer = Member("shb", run, ADDRESS); test_seller_account(seller.id, D)
    try:
        c = [item(seller, f"Card {n} {run}", 5) for n in range(3)]; big = item(seller, f"Big card {run}", 25); own = item(seller, f"Own price {run}", 8, ship=4); box = item(seller, f"Sneakers {run}", 60, category="sneakers")
        s1, l1, q1 = cart(buyer, seller, c[:1]); print("      one $5 card:", s1, l1)
        check("one card under $20 ships for the $0.80 starting price, and the order's shipping equals the cart's shipping line", s1 == 80 and l1.get("shipping") == 80, (s1, l1))
        s2, l2, _ = cart(buyer, seller, c[:2]); print("      two cards:", s2, l2); check("two cards from one seller ship together for one $0.80, not twice", s2 == 80 and l2.get("shipping") == 80, (s2, l2))
        s3, l3, _ = cart(buyer, seller, c); print("      three cards:", s3, l3); check("three cards cost more than the starting price (by weight) and less than three separate envelopes", 80 < s3 < 240 and l3.get("shipping") == s3, (s3, l3))
        s4, l4, _ = cart(buyer, seller, [big]); print("      $25 card:", s4, l4); check("a card worth $20 or more goes in a tracked mailer, which costs more than the plain envelope", s4 > 80 and l4.get("shipping") == s4, (s4, l4))
        s5, l5, _ = cart(buyer, seller, [own]); print("      seller's own $4.00:", s5, l5); check("a single raw card follows the card rule ($0.80) even when the listing carries an older $4.00 shipping price", s5 == 80 and l5.get("shipping") == 80, (s5, l5))
        ownbox = item(seller, f"Own price box {run}", 60, ship=15, category="sneakers"); s8, l8, _ = cart(buyer, seller, [ownbox]); print("      seller's own $15.00 on a package:", s8, l8)
        check("on a package the seller's own shipping price is charged, never less", s8 >= 1500 and l8.get("shipping") == s8, (s8, l8))
        s6, l6, _ = cart(buyer, seller, [box]); print("      non-card item:", s6, l6); check("a non-card item is priced as a package, above card envelope prices", s6 > s4 and l6.get("shipping") == s6, (s6, l6))
        s7, l7, q7 = cart(buyer, seller, [big, box]); print("      card + package together:", s7, l7)
        check("a card and a package from the same seller ship as one package: one shipping charge, less than the two separately", s7 < s4 + s6 and l7.get("shipping") == s7 and q7.get("totalCents") == sum(l7.values()), (s7, s4 + s6, l7, q7.get("totalCents")))
    finally: restore(D)
    done()
main()
