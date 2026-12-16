#!/usr/bin/env python3
"""Buyer address privacy on orders, as real signed-in members: who can read a buyer's name, street, city and postal code,
and when. Draft backend only."""
import sys, os, json, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
PHOTOS = ["https://images.pokemontcg.io/base1/4.png", "https://images.pokemontcg.io/base1/4_hires.png"]
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("seller", run, SELLER); buyer = Member("buyer", run, ADDRESS); rival = Member("rival", run, ADDRESS); admin = Member("admin", run, ADDRESS)
    must(*svc("POST", "/rest/v1/user_roles", {"user_id": admin.id, "role": "admin"}))
    l = must(*seller.rest("POST", "listings?select=id,seller_id,title,image_url", {"seller_id": seller.id, "title": f"JR {run} card", "channel": "marketplace", "price": 12, "buy_now_price": 12, "listing_type": "buy_now", "quantity": 3, "shipping_price": 4, "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "category": "pokemon"}))[0]
    def order():
        s, b = buyer.rest("POST", "orders?select=id", {"listing_id": l["id"], "buyer_id": buyer.id, "seller_id": seller.id, "title": l["title"], "amount": 16, "shipping_amount": 4, "quantity": 1, "item_image_url": l["image_url"], "status": "pending", "payment_status": "awaiting_payment",
            "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"})
        return must(s, b)[0]["id"]
    o = order(); check("a buyer can still place an order with their address", bool(o), o)
    sees = lambda m, i=None: (lambda r: (r[1][0]["ship_address"] if r[0] == 200 and r[1] else None))(m.rpc("order_addresses", {"_order_ids": [i or o]}))
    for who, m in (("the seller", seller), ("the buyer", buyer), ("an administrator", admin)):
        s, b = m.rest("GET", f"orders?id=eq.{o}&select=ship_name,ship_address,ship_city,ship_zip"); check(f"{who} cannot read the address fields straight from the order", s >= 400, (s, b))
    s, b = seller.rest("GET", f"orders?id=eq.{o}&select=*"); check("…and a whole-order read is refused rather than leaking them", s >= 400, (s, str(b)[:80]))
    s, b = seller.rest("GET", f"orders?id=eq.{o}&select=id,title,amount,ship_state,ship_country,payment_status"); check("the seller still reads the rest of the order, with state and country", s == 200 and b and b[0]["ship_state"] == "NY" and b[0]["ship_country"] == "US", (s, b))
    check("UNPAID order: the seller gets no address", sees(seller) is None, sees(seller))
    check("the buyer always sees their own address", sees(buyer) == "1 Centre St", sees(buyer))
    check("an administrator sees it", sees(admin) == "1 Centre St", sees(admin))
    check("another member never does", sees(rival) is None, sees(rival))
    s, b = buyer.rest("PATCH", f"orders?id=eq.{o}&select=id", {"ship_address": "2 Centre St"}); check("the buyer can still correct their address before paying", sees(buyer) == "2 Centre St", (s, b))
    paid = {"payment_status": "paid", "paid_at": datetime.datetime.now(datetime.UTC).isoformat()}
    must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o}", paid)); check("PAID order: the seller sees the address to ship it", sees(seller) == "2 Centre St", sees(seller)); check("…another member still does not", sees(rival) is None, sees(rival))
    must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o}", {"payment_status": "refunded", "refunded_at": datetime.datetime.now(datetime.UTC).isoformat(), "refunded_amount": 16}))
    check("REFUNDED order: the seller loses the address again", sees(seller) is None, sees(seller)); check("…the buyer and an administrator keep it", sees(buyer) == "2 Centre St" and sees(admin) == "2 Centre St", (sees(buyer), sees(admin)))
    o2 = order(); must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o2}", paid)); s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{o2}", {"status": "cancelled"})
    check("CANCELLED order (even if it had been paid): the seller gets no address", s < 300 and sees(seller, o2) is None, (s, b, sees(seller, o2)))
    o3 = order(); s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{o3}", {"payment_status": "failed"}); check("FAILED payment: the seller gets no address", s < 300 and sees(seller, o3) is None, (s, b, sees(seller, o3)))
    r = seller.rpc("order_addresses", {"_order_ids": [o, o2, o3]}); rows = r[1] if r[0] == 200 else []
    check("asking for several orders at once returns nothing the seller may not see", all(not x.get("ship_address") for x in rows), rows)
    done()
main()
