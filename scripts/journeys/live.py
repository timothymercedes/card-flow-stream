#!/usr/bin/env python3
"""Live-show auction journey as real signed-in members: bids, round close, winner's order, automatic saved-card charge,
settlement by the provider's GENUINE event. Draft backend, TEST mode only.
phase1 -> show, bids, close (prints the winner id) ; then call.py charges as the winner ; phase2 -> settle and verify."""
import sys, os, json, time, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
D = "/tmp/browser/livej"
def S(i): return svc("GET", f"/rest/v1/live_streams?id=eq.{i}&select=*")[1][0]
def orders(q): return svc("GET", "/rest/v1/orders?select=*&" + q)[1]
def soon(sec): return (datetime.datetime.now(datetime.UTC) + datetime.timedelta(seconds=sec)).isoformat()
def wait_end(i):
    while S(i)["ends_at"] and S(i)["ends_at"][:19] >= datetime.datetime.now(datetime.UTC).isoformat()[:19]: time.sleep(2)
    time.sleep(1)
def phase1():
    run = uuid.uuid4().hex[:8]
    seller = Member("seller", run, SELLER); b1 = Member("buyer", run, ADDRESS); b2 = Member("rival", run, ADDRESS)
    acct = test_seller_account(seller.id, D)
    smart_checkout(False)
    cus = stripe("POST", "/v1/customers", {"email": b1.email, "metadata[userId]": b1.id, "metadata[user_id]": b1.id, "metadata[purpose]": "launch_readiness_test"})["id"]
    pm = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]
    must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": b1.id, "stripe_customer_id": cus, "stripe_payment_method_id": pm, "is_default": True}))
    sid = str(uuid.uuid4())
    s, b = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"JR {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1}, {**seller.h, "Prefer": "return=minimal"})
    check("an approved seller opens a live sale show", s == 201, (s, b)); st = S(sid)
    s, b = b1.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 5}); check("a bid before the seller starts an auction is refused", s >= 400 and "not running" in str(b), (s, b))
    s, b = seller.rest("PATCH", f"live_streams?id=eq.{st['id']}", {"current_item": "Round one card", "current_bid": 0, "current_bidder_id": None, "min_bid_increment": 1, "shipping_price": 5, "ends_at": soon(25)})
    check("the seller starts a timed auction round", s in (200, 204) and S(st["id"])["ends_at"], (s, b))
    s, b = b2.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 5}); check("a viewer bids $5", s == 200, (s, b))
    s, b = b1.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 8}); check("another viewer bids $8", s == 200, (s, b))
    s, b = b2.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 8.5}); check("a bid under the minimum step is refused", s >= 400 and "at least" in str(b), (s, b))
    s, b = seller.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 20}); check("the seller cannot bid in their own show", s >= 400, (s, b))
    s, b = b2.rest("PATCH", f"live_streams?id=eq.{st['id']}", {"current_bid": 1, "current_bidder_id": b2.id})
    x = S(st["id"]); check("a viewer cannot rewrite the leading bid", float(x["current_bid"]) == 8 and x["current_bidder_id"] == b1.id, (s, b))
    s, b = b1.rpc("finalize_auction_round", {"_stream_id": st["id"]}); check("the round cannot be closed before its timer ends", s >= 400 and "expired" in str(b), (s, b))
    wait_end(st["id"])
    s, b = b2.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 30}); check("a bid after the timer is refused", s >= 400, (s, b))
    s, b = b2.rpc("finalize_auction_round", {"_stream_id": st["id"]}); check("a losing bidder cannot close the round", s >= 400, (s, b))
    s, f1 = b1.rpc("finalize_auction_round", {"_stream_id": st["id"]}); s2, f2 = seller.rpc("finalize_auction_round", {"_stream_id": st["id"]})
    won = orders(f"stream_id=eq.{st['id']}")
    check("closing the round (by the winner, then again by the seller) creates exactly one unpaid order for the highest bidder at $8 + $5 shipping", s == 200 and s2 == 200 and len(won) == 1 and won[0]["buyer_id"] == b1.id and float(won[0]["amount"]) == 13 and float(won[0]["shipping_amount"]) == 5 and won[0]["payment_status"] == "awaiting_payment" and f2.get("already_finalized") and f2.get("order_id") == won[0]["id"], (f1, f2, [(w["amount"], w["shipping_amount"]) for w in won]))
    s, b = b1.rest("PATCH", f"orders?id=eq.{won[0]['id']}", {"amount": 1})
    check("the winner cannot lower the order's price", float(orders(f"id=eq.{won[0]['id']}")[0]["amount"]) == 13, (s, b))
    s, b = b1.rpc("place_live_bid", {"_stream_id": st["id"], "_amount": 50}); check("a member with an unpaid win cannot bid again until it is paid", s >= 400, (s, b))
    json.dump({"run": run, "seller": seller.id, "buyer": b1.id, "rival": b2.id, "stream": st["id"], "order": won[0]["id"], "acct": acct, "seller_h": seller.h, "buyer_h": b1.h, "rival_h": b2.h}, open(f"{D}/fx.json", "w"))
    done(); print(b1.id)
def phase2():
    fx = json.load(open(f"{D}/fx.json")); out = json.load(open(f"{D}/charge.json"))
    c1, c2, other = out[0], out[1], out[2]
    check("the winner's saved card is charged automatically through the app", (c1.get("ok") or {}).get("status") in ("succeeded", "paid", "processing", "charged") or (c1.get("ok") or {}).get("paymentIntentId"), c1)
    pi = (c1.get("ok") or {}).get("paymentIntentId"); o = orders(f"id=eq.{fx['order']}")[0]
    p = stripe("GET", f"/v1/payment_intents/{pi}?expand[]=latest_charge.transfer") if pi else {}
    check("one test payment exists, succeeded, for the order's recorded total, routed to the seller's test account", p.get("status") == "succeeded" and p.get("amount") == o["final_charged_total_cents"] and (p.get("transfer_data") or {}).get("destination") == fx["acct"], (p.get("status"), p.get("amount"), o["final_charged_total_cents"]))
    check("asking again returns the same payment, not a second charge", (c2.get("ok") or {}).get("paymentIntentId") == pi, c2)
    check("the app itself has not marked the order paid", o["payment_status"] != "paid", o["payment_status"])
    ev = genuine_event("payment_intent.succeeded", lambda x: x["id"] == pi); a = deliver(ev); b = deliver(ev); o = orders(f"id=eq.{fx['order']}")[0]
    check("the provider's genuine payment notice (delivered twice) marks it paid", a == 200 and b == 200 and o["payment_status"] == "paid" and o["paid_at"], (a, b, o["payment_status"]))
    fee = p.get("application_fee_amount") or 0; item = round(float(o["amount"]) * 100) - round(float(o["shipping_amount"]) * 100)
    check("the money adds up: buyer charge = seller share + amount kept; item = commission + seller earnings + seller-paid processing", p["amount"] - fee == round(float(o["seller_payout_amount"]) * 100) and item == round(float(o["commission_amount"]) * 100) + round(float(o["seller_payout_amount"]) * 100) + (o["seller_processing_fee_cents"] or 0), (p["amount"], fee, o["seller_payout_amount"], o["commission_amount"], o["seller_processing_fee_cents"], o["buyer_processing_fee_cents"], o["platform_fee_cents"], o["tax_cents"]))
    rev = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{fx['order']}&select=kind,amount_cents")[1]
    check("commission and tax are entered once each", sorted(r["kind"] for r in rev) == sorted(set(r["kind"] for r in rev)) and any(r["kind"] == "marketplace_commission" for r in rev), rev)
    check("a different member cannot trigger a charge for someone else's win", "ok" not in other or (other.get("ok") or {}).get("status") == "failed" or not (other.get("ok") or {}).get("paymentIntentId"), other)
    s, b = http("POST", URL + "/rest/v1/rpc/place_live_bid", {"_stream_id": fx["stream"], "_amount": 3}, fx["buyer_h"])
    check("after paying, the member may bid again only when a round is running", s >= 400 and "not running" in str(b), (s, b))
    r = stripe("POST", "/v1/refunds", {"payment_intent": pi, "reverse_transfer": "true", "refund_application_fee": "true"})
    check("tidy-up: the test payment is returned in full and the test seller's label restored", r.get("status") == "succeeded" and restore(D), r.get("status"))
    done()
if __name__ == "__main__": phase1() if sys.argv[1] == "phase1" else phase2()
