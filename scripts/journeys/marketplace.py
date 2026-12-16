#!/usr/bin/env python3
"""Marketplace purchase journeys as real signed-in members: Buy Now, offers, a timed auction, then one cart payment.
phase1 -> lists, offers, bids, auction completion (prints the buyer id to sign in as for the cart payment)
phase2 -> settles the paid cart with the provider's GENUINE event and checks every order. Draft backend, TEST mode only."""
import sys, os, json, time, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
D = "/tmp/browser/mkt3"
PHOTOS = ["https://images.pokemontcg.io/base1/4.png", "https://images.pokemontcg.io/base1/4_hires.png"]
def listing(seller, title, **kw):
    return seller.rest("POST", "listings", {"seller_id": seller.id, "title": title, "category": "pokemon", "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "shipping_price": 4, **kw})
def L(i): return svc("GET", f"/rest/v1/listings?id=eq.{i}&select=*")[1][0]
def orders(q): return svc("GET", "/rest/v1/orders?select=*&" + q)[1]
def notes(u, text): return sum(1 for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{u}&select=body")[1] if text in (x["body"] or ""))
def buy(member, l, amount, ship):
    return member.rest("POST", "orders?select=id,payment_status,amount", {"listing_id": l["id"], "buyer_id": member.id, "seller_id": l["seller_id"], "title": l["title"], "amount": amount, "shipping_amount": ship, "quantity": 1, "item_image_url": l["image_url"], "status": "pending", "payment_status": "awaiting_payment",
        "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"})

def phase1():
    run = uuid.uuid4().hex[:8]
    seller = Member("seller", run, SELLER); b1 = Member("buyer", run, ADDRESS); b2 = Member("rival", run, ADDRESS); plain = Member("member", run, ADDRESS)
    test_seller_account(seller.id, D)
    print("— listing")
    s, b = listing(plain, f"JR {run} not allowed", price=10, listing_type="buy_now")
    check("a member who is not an approved seller cannot list an item for sale", s >= 400 and "approval" in str(b), (s, b))
    s, b = listing(seller, f"JR {run} auction", is_auction=True, listing_type="auction", starting_bid=5, current_bid=5, auction_ends_at=(datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(seconds=50)).isoformat() + "Z")
    check("an approved seller lists a timed auction", s == 201, (s, b)); auction = b[0]
    s, b = listing(seller, f"JR {run} offer item", price=20, listing_type="buy_now", accepts_offers=True)
    check("…and a Buy Now item that also takes offers", s == 201, (s, b)); offer_item = b[0]
    s, b = listing(seller, f"JR {run} buy now item", price=12, listing_type="buy_now")
    check("…and a plain Buy Now item", s == 201, (s, b)); buy_item = b[0]
    s, b = b2.rest("PATCH", f"listings?id=eq.{buy_item['id']}", {"price": 1})
    check("another member cannot change the seller's price", L(buy_item["id"])["price"] == 12, (s, b))
    s, b = seller.rest("PATCH", f"listings?id=eq.{buy_item['id']}", {"sold_count": 1, "closed_winner_id": seller.id})
    check("the seller cannot mark their own item sold by hand", s >= 400 and L(buy_item["id"])["sold_count"] == 0, (s, b))
    s, pub = http("GET", f"{URL}/rest/v1/rpc/search_marketplace", None, {"apikey": ANON}) if False else (0, None)
    print("— timed auction")
    s, b = b2.rpc("place_listing_bid", {"_listing_id": auction["id"], "_amount": 6}); check("a member bids $6", s == 200, (s, b))
    s, b = b1.rpc("place_listing_bid", {"_listing_id": auction["id"], "_amount": 7}); check("another member outbids with $7", s == 200, (s, b))
    check("the first bidder is told they were outbid", notes(b2.id, "You were outbid") == 1, notes(b2.id, "You were outbid"))
    s, b = b2.rpc("place_listing_bid", {"_listing_id": auction["id"], "_amount": 6.5}); check("a bid below the current bid is refused", s >= 400 and "higher" in str(b), (s, b))
    s, b = seller.rpc("place_listing_bid", {"_listing_id": auction["id"], "_amount": 9}); check("the seller cannot bid on their own auction", s >= 400 and "own" in str(b), (s, b))
    s, b = b2.rest("PATCH", f"listings?id=eq.{auction['id']}", {"current_bid": 1, "top_bidder_id": b2.id})
    a = L(auction["id"]); check("a bidder cannot rewrite the current bid or the leader directly", float(a["current_bid"]) == 7 and a["top_bidder_id"] == b1.id, (s, b))
    s, b = seller.rpc("accept_listing_offer", {"_offer_id": str(uuid.uuid4())})
    print("— offers")
    s, o2 = b2.rest("POST", "offers", {"listing_id": offer_item["id"], "buyer_id": b2.id, "buyer_username": f"jrrival{run}", "seller_id": seller.id, "amount": 15, "expires_at": (datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(hours=2)).isoformat() + "Z"})
    check("a member offers $15 on the $20 item", s == 201, (s, o2))
    s, o1 = b1.rest("POST", "offers", {"listing_id": offer_item["id"], "buyer_id": b1.id, "buyer_username": f"jrbuyer{run}", "seller_id": seller.id, "amount": 16, "expires_at": (datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(hours=2)).isoformat() + "Z"})
    check("another member offers $16", s == 201, (s, o1))
    s, b = b1.rest("POST", "offers", {"listing_id": offer_item["id"], "buyer_id": b2.id, "buyer_username": "x", "seller_id": seller.id, "amount": 19, "expires_at": (datetime.datetime.now(datetime.UTC).replace(tzinfo=None) + datetime.timedelta(hours=2)).isoformat() + "Z"})
    check("a member cannot make an offer in someone else's name", s >= 400, (s, b))
    s, b = b1.rest("PATCH", f"offers?id=eq.{o1[0]['id']}", {"status": "accepted"})
    check("a buyer cannot accept their own offer", svc("GET", f"/rest/v1/offers?id=eq.{o1[0]['id']}&select=status")[1][0]["status"] == "pending", (s, b))
    s, b = b2.rpc("accept_listing_offer", {"_offer_id": o1[0]["id"]}); check("only the seller can accept an offer", s >= 400 and "seller" in str(b), (s, b))
    s, b = seller.rpc("accept_listing_offer", {"_offer_id": o1[0]["id"]}); check("the seller accepts the $16 offer", s == 200, (s, b))
    l = L(offer_item["id"]); st = {r["id"]: r["status"] for r in svc("GET", f"/rest/v1/offers?listing_id=eq.{offer_item['id']}&select=id,status")[1]}
    check("the item is held for that buyer and the other offer is closed", l["closed_by"] == "offer" and l["closed_winner_id"] == b1.id and st[o1[0]["id"]] == "accepted" and st[o2[0]["id"]] == "rejected", (l["closed_by"], st))
    s, b = seller.rpc("accept_listing_offer", {"_offer_id": o2[0]["id"]}); check("a second offer cannot also be accepted", s >= 400, (s, b))
    s, b = buy(b2, offer_item, 24, 4); check("someone else can no longer Buy Now the held item", s >= 400 and "sold" in str(b), (s, b))
    s, b = b1.rest("POST", "orders", {**{k: v for k, v in buy.__defaults__ or {}}, }) if False else (0, 0)
    print("— Buy Now")
    s, b = buy(b1, buy_item, 16, 4); check("the buyer places a Buy Now order ($12 + $4 shipping)", s == 201, (s, b)); bn = b[0] if s == 201 else {}
    s, b = buy(b2, buy_item, 3, 0); cheap = b[0]["id"] if s == 201 else None
    check("a buyer cannot order the $12 item for $3 by writing their own price", s >= 400, (s, b))
    s2, b2buy = buy(b2, auction, 9, 4); check("Buy Now on an auction that already has bids is refused", s2 >= 400, (s2, b2buy))
    json.dump({"run": run, "seller": seller.id, "buyer": b1.id, "rival": b2.id, "auction": auction["id"], "offer_item": offer_item["id"], "buy_item": buy_item["id"], "offer": o1[0]["id"], "buy_order": bn.get("id"), "cheap_order": cheap, "cheap_status": s, "rival_h": b2.h, "buyer_h": b1.h}, open(f"{D}/fx.json", "w"))
    print("— the auction's timer runs out")
    while datetime.datetime.now(datetime.UTC).replace(tzinfo=None).isoformat() < L(auction["id"])["auction_ends_at"][:26]: time.sleep(3)
    time.sleep(2)
    s, b = b2.rpc("place_listing_bid", {"_listing_id": auction["id"], "_amount": 50}); check("a bid after the end is refused", s >= 400 and "ended" in str(b).lower(), (s, b))
    s, b = cron("/api/public/hooks/auction-ending"); check("the scheduled job completes the ended auction", s == 200 and (b.get("ended") or {}).get("completed", 0) >= 1, (s, b))
    s, b = http("POST", "http://localhost:8080/api/public/hooks/auction-ending", {}, {}); check("the job refuses a caller without the scheduler's credential", s in (401, 403), (s, b))
    a = L(auction["id"]); won = orders(f"listing_id=eq.{auction['id']}")
    check("the auction is closed 'at auction' for the highest bidder", a["closed_by"] == "auction" and a["closed_winner_id"] == b1.id and a["auction_status"] == "sold", (a["closed_by"], a["auction_status"]))
    check("the winner has exactly one unpaid order at the winning bid ($7 plus shipping) and the loser has none", len(won) == 1 and won[0]["buyer_id"] == b1.id and round(float(won[0]["amount"]) - float(won[0]["shipping_amount"]), 2) == 7 and won[0]["payment_status"] == "awaiting_payment", [(w["buyer_id"], w["amount"], w["shipping_amount"]) for w in won])
    s, b = cron("/api/public/hooks/auction-ending")
    check("running the job again creates nothing more and tells nobody twice", len(orders(f"listing_id=eq.{auction['id']}")) == 1 and notes(b1.id, "You won") == 1 and notes(seller.id, "ended with a winning bid") == 1, (notes(b1.id, "You won"), notes(seller.id, "ended with a winning bid")))
    done(); print(b1.id)

def phase2(session):
    fx = json.load(open(f"{D}/fx.json")); sess = stripe("GET", f"/v1/checkout/sessions/{session}"); pi = sess["payment_intent"]
    mine = orders(f"buyer_id=eq.{fx['buyer']}&order=created_at")
    by = {o["listing_id"]: o for o in mine}
    check("the cart held three orders: the accepted offer, the Buy Now item and the auction win", set(by) == {fx["offer_item"], fx["buy_item"], fx["auction"]}, [(o["title"], o["amount"]) for o in mine])
    item = lambda o: round(float(o["amount"]) - float(o["shipping_amount"]), 2)
    check("the accepted offer is charged at the $16 offer, not the $20 list price", item(by[fx["offer_item"]]) == 16, item(by[fx["offer_item"]]))
    check("before the provider's notice none of them is marked paid", all(o["payment_status"] == "awaiting_payment" for o in mine), [o["payment_status"] for o in mine])
    ev = genuine_event("checkout.session.completed", lambda o: o["id"] == session)
    a = deliver(ev); b = deliver(ev); mine = orders(f"buyer_id=eq.{fx['buyer']}&order=created_at"); total = sum(o["final_charged_total_cents"] for o in mine)
    check("the provider's genuine payment notice (delivered twice) marks all three paid", a == 200 and b == 200 and all(o["payment_status"] == "paid" for o in mine), (a, b, [o["payment_status"] for o in mine]))
    check("the three orders' recorded shares add up to the amount charged, to the cent", total == sess["amount_total"], (total, sess["amount_total"], [o["final_charged_total_cents"] for o in mine]))
    check("items add up to $35 (16 + 12 + 7) and each order: item = commission + seller earnings + seller-paid processing", round(sum(item(o) for o in mine), 2) == 35 and all(round(item(o) * 100) == round(float(o["commission_amount"]) * 100) + round(float(o["seller_payout_amount"]) * 100) + (o["seller_processing_fee_cents"] or 0) for o in mine), [(item(o), o["commission_amount"], o["seller_payout_amount"], o["seller_processing_fee_cents"]) for o in mine])
    rev = svc("GET", f"/rest/v1/platform_revenue?stripe_payment_intent_id=eq.{pi}&select=kind,amount_cents,order_id")[1]
    check("commission and tax are each entered once per order", sorted(r["kind"] for r in rev).count("marketplace_commission") == 3 and sum(r["amount_cents"] for r in rev if r["kind"] == "sales_tax_collected") == sum(o["tax_cents"] for o in mine), [(r["kind"], r["amount_cents"]) for r in rev])
    ls = {k: L(fx[k]) for k in ("offer_item", "buy_item", "auction")}
    check("all three listings now show as sold", all(l["sold_count"] >= 1 for l in ls.values()), {k: (l["sold_count"], l["closed_by"]) for k, l in ls.items()})
    s, b = http("POST", URL + "/rest/v1/orders?select=id,payment_status,amount", {"listing_id": fx["buy_item"], "buyer_id": fx["rival"], "seller_id": fx["seller"], "title": "x", "amount": 16, "shipping_amount": 4, "quantity": 1, "status": "pending", "payment_status": "awaiting_payment", "ship_name": "T", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"}, fx["rival_h"])
    check("a second buyer can no longer order the sold Buy Now item", s >= 400, (s, b))
    s, b = http("PATCH", URL + f"/rest/v1/orders?id=eq.{mine[0]['id']}", {"payment_status": "awaiting_payment", "amount": 1}, fx["buyer_h"])
    check("the buyer cannot alter a paid order's amount or payment state", orders(f"id=eq.{mine[0]['id']}")[0]["payment_status"] == "paid" and float(orders(f"id=eq.{mine[0]['id']}")[0]["amount"]) == float(mine[0]["amount"]), (s, b))
    for o in mine: stripe  # payments are returned by the refund step below
    r = stripe("POST", "/v1/refunds", {"payment_intent": pi}); check("tidy-up: the test payment is returned and the test seller's label restored", r.get("status") == "succeeded" and restore(D), r.get("status"))
    done()
if __name__ == "__main__":
    phase1() if sys.argv[1] == "phase1" else phase2(sys.argv[2])
