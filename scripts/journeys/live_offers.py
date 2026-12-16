#!/usr/bin/env python3
"""Live-show offers through the app as real members: an offer authorizes (holds) the buyer's saved test card without charging,
the seller accepts one (the hold is collected, one order) and the others are released; counteroffer, decline and cancel
release their holds. Draft backend; the Owner's payment account in TEST mode only."""
import sys, os, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
D = "/tmp/browser/liveoffers"; os.makedirs(D, exist_ok=True)
O = "offers.functions.ts"
def q(path): return svc("GET", "/rest/v1/" + path)[1]
def card(m):
    cus = stripe("POST", "/v1/customers", {"email": m.email, "metadata[userId]": m.id, "metadata[user_id]": m.id, "metadata[purpose]": "launch_readiness_test"})["id"]
    pm = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]
    must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": m.id, "stripe_customer_id": cus, "stripe_payment_method_id": pm, "is_default": True}))
def pi(i): return stripe("GET", f"/v1/payment_intents/{i}")
def offer(i): return q(f"queue_offers?id=eq.{i}&select=*")[0]
def call(m, fn, data, f=O):
    r = app_call(m.id, [[f, fn, data]])[0]; return r
def price(m, item, amount):
    r = call(m, "previewOfferPrice", {"queueItemId": item, "amount": amount}, "createOffer.functions.ts"); return r.get("ok") or r
def offer_at(m, item, amount, hours=1, **kw):
    p = price(m, item, amount); return call(m, "createOffer", {"queueItemId": item, "amount": amount, "expiresInHours": hours, "expectedTotalCents": p.get("totalCents"), **kw}), p
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("los", run, SELLER); b1 = Member("lob1", run, ADDRESS); b2 = Member("lob2", run, ADDRESS); b3 = Member("lob3", run, ADDRESS)
    test_seller_account(seller.id, D)
    try:
        for b in (b1, b2): card(b)
        sid = str(uuid.uuid4()); s, x = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"LO {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1, "shipping_price": 5}, {**seller.h, "Prefer": "return=minimal"}); assert s < 300, x
        mk = lambda t: must(*seller.rest("POST", "auction_queue?select=id", {"stream_id": sid, "host_id": seller.id, "title": t, "starting_bid": 1, "sale_type": "offer", "min_offer": 5, "buy_now_price": 40}))[0]["id"]
        q1 = mk(f"LO {run} card one"); q2 = mk(f"LO {run} card two")
        r = call(b3, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 1}); check("a member with no saved card cannot make an offer", "err" in r and not q(f"queue_offers?queue_item_id=eq.{q1}&buyer_id=eq.{b3.id}&select=id"), r)
        r = call(seller, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 1}); check("a seller cannot offer on their own item", "err" in r, r)
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 2, "expiresInHours": 1}); check("an offer under the seller's minimum is refused", "err" in r, r)
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 48}); check("only 1, 2, 6, 12 or 24 hours can be chosen (48 is refused)", "err" in r, r)
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 2}); check("an offer whose complete price the buyer has not reviewed holds nothing", "err" in r and "Review the complete price" in r["err"] and not q(f"queue_offers?queue_item_id=eq.{q1}&buyer_id=eq.{b1.id}&select=id"), r)
        p1q = price(b1, q1, 20); print("      complete price shown for a $20.00 offer:", p1q)
        check("the buyer is shown item, shipping, sales tax and card processing adding up to the total", p1q.get("itemCents") == 2000 and p1q["shippingCents"] == 500 and p1q["taxCents"] > 0 and p1q["itemCents"] + p1q["shippingCents"] + p1q["taxCents"] + p1q["processingCents"] + p1q["otherFeesCents"] == p1q["totalCents"], p1q)
        fee = round(p1q["totalCents"] * 0.029 + 30); base = p1q["totalCents"] - p1q["processingCents"]; check("the buyer's card-processing line is capped: never more than 3% of the charge before it and never more than the processor's own fee; PullBid Live absorbs the rest", p1q["processingCents"] == min(base * 3 // 100, fee) and p1q["processingCents"] <= fee, (p1q["processingCents"], fee, base))
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 2, "expectedTotalCents": p1q["totalCents"] - 100}); check("a total different from the one shown is refused and nothing is held", "err" in r and "complete price is now" in r["err"] and not q(f"queue_offers?queue_item_id=eq.{q1}&buyer_id=eq.{b1.id}&select=id"), r)
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 20, "expiresInHours": 2, "expectedTotalCents": p1q["totalCents"]}); o1 = q(f"queue_offers?queue_item_id=eq.{q1}&buyer_id=eq.{b1.id}&select=*")
        check("a $20.00 offer is recorded as pending", "ok" in r and len(o1) == 1 and o1[0]["status"] == "pending", r); o1 = o1[0]
        key = next((k for k in o1 if "payment_intent" in k), None); p1 = pi(o1[key])
        check("the hold is exactly the complete price shown, not charged (test mode)", p1["status"] == "requires_capture" and p1["amount"] == p1q["totalCents"] and p1["metadata"].get("subtotal_cents") == "2000" and p1["amount_received"] == 0 and p1["livemode"] is False, (p1["status"], p1["amount"]))
        r = call(b1, "createOffer", {"queueItemId": q1, "amount": 22, "expiresInHours": 2}); check("a second pending offer on the same item is refused", "err" in r, r)
        r, p2q = offer_at(b2, q1, 25); o2 = q(f"queue_offers?queue_item_id=eq.{q1}&buyer_id=eq.{b2.id}&select=*")[0]; p2 = pi(o2[key])
        check("a second buyer's $25.00 offer holds their own card", p2["status"] == "requires_capture" and p2["amount"] == p2q["totalCents"], p2["status"])
        s, x = b1.rest("GET", f"queue_offers?id=eq.{o2['id']}&select=*"); check("a buyer cannot read another buyer's offer", x == [], x)
        s, x = b1.rest("PATCH", f"queue_offers?id=eq.{o1['id']}", {"status": "accepted", "amount": 1}); check("a buyer cannot accept or rewrite their own offer directly", offer(o1["id"])["status"] == "pending" and float(offer(o1["id"])["amount"]) == 20, (s, x))
        r = call(b1, "acceptOffer", {"offerId": o2["id"]}); check("only the seller can accept an offer", "err" in r, r)
        r = call(seller, "acceptOffer", {"offerId": o2["id"]}); a2 = offer(o2["id"]); p2 = pi(o2[key]); p1 = pi(o1[key]); a1 = offer(o1["id"])
        check("the seller accepts the $25.00 offer: that hold is collected", a2["status"] == "accepted" and p2["status"] == "succeeded" and p2["amount_received"] == p2q["totalCents"] == p2["amount"], (r, a2["status"], p2["status"]))
        check("the other buyer's offer is closed and their $20.00 hold is released, never charged", a1["status"] != "pending" and p1["status"] == "canceled" and p1["amount_received"] == 0, (a1["status"], p1["status"]))
        orders = q(f"orders?buyer_id=eq.{b2.id}&seller_id=eq.{seller.id}&select=id,amount,shipping_amount,tax_cents,buyer_processing_fee_cents,seller_processing_fee_cents,final_charged_total_cents,platform_fee_cents,fee_split_mode,payment_status,stripe_payment_intent_id,commission_amount,seller_payout_amount"); print("      order:", orders)
        od0 = orders[0] if orders else {}
        check("the order records item $25.00 + shipping $5.00, the tax and processing shown, and the amount captured", float(od0.get("amount", 0)) == 30 and float(od0.get("shipping_amount", 0)) == 5 and od0.get("tax_cents") == p2q["taxCents"] and od0.get("buyer_processing_fee_cents") == p2q["processingCents"] and od0.get("final_charged_total_cents") == p2q["totalCents"] and od0.get("platform_fee_cents") == 0, od0)
        check("commission is on the item only (5% of $25.00) and the seller's earnings exclude shipping and tax", float(od0.get("commission_amount") or 0) == 1.25 and float(od0.get("seller_payout_amount") or 0) == 23.75, od0)
        check("exactly one order exists for the accepted offer, tied to that payment", len(orders) == 1 and orders[0]["stripe_payment_intent_id"] == p2["id"] and float(orders[0]["amount"]) == 30, orders)
        check("the app itself has not marked the order paid", orders and orders[0]["payment_status"] != "paid", orders)
        ev = genuine_event("payment_intent.succeeded", lambda o: o["id"] == p2["id"]); st = [deliver(ev), deliver(ev)] if ev else []
        od = q(f"orders?id=eq.{orders[0]['id']}&select=payment_status,commission_amount,seller_payout_amount,amount,shipping_amount,seller_processing_fee_cents,fee_split_mode")[0]; print("      settled order:", od)
        rev = q(f"platform_revenue?order_id=eq.{orders[0]['id']}&select=kind,amount_cents"); print("      company ledger:", rev)
        check("the company ledger holds the commission once and the sales tax apart, once", sorted((x["kind"], x["amount_cents"]) for x in rev if x["kind"] in ("marketplace_commission", "sales_tax_collected")) == sorted([("marketplace_commission", 125), ("sales_tax_collected", p2q["taxCents"])]), rev)
        check("the provider's genuine payment notice (delivered twice) marks it paid once", st == [200, 200] and od["payment_status"] == "paid", (st, od))
        r = call(seller, "acceptOffer", {"offerId": o2["id"]}); r2 = call(seller, "acceptOffer", {"offerId": o1["id"]}); check("accepting again, or accepting the other offer on the sold item, does nothing more", len(q(f"orders?seller_id=eq.{seller.id}&select=id")) == 1 and pi(o1[key])["status"] == "canceled", (r, r2))
        # second item: counteroffer, decline, cancel
        offer_at(b1, q2, 10); o3 = q(f"queue_offers?queue_item_id=eq.{q2}&buyer_id=eq.{b1.id}&select=*")[0]
        r = call(seller, "sellerCounterOffer", {"offerId": o3["id"], "counterAmount": 15, "expiresInHours": 1}); c3 = offer(o3["id"]); check("the seller counters at $15.00; nothing more is held or charged", c3["status"] == "countered" and pi(o3[key])["status"] == "requires_capture" and pi(o3[key])["amount"] == c3["auth_amount_cents"], (r, c3["status"]))
        r = call(b2, "buyerAcceptCounter", {"offerId": o3["id"]}); check("another member cannot answer the counteroffer", "err" in r and offer(o3["id"])["status"] == "countered", r)
        r = call(b1, "buyerDeclineCounter", {"offerId": o3["id"]}); d3 = offer(o3["id"]); check("the buyer declines the counteroffer and the hold is released", d3["status"] not in ("pending", "countered", "accepted") and pi(o3[key])["status"] == "canceled", (r, d3["status"], pi(o3[key])["status"]))
        offer_at(b1, q2, 11); o4 = q(f"queue_offers?queue_item_id=eq.{q2}&buyer_id=eq.{b1.id}&status=eq.pending&select=*")[0]
        r = call(b1, "cancelOffer", {"offerId": o4["id"]}); check("the buyer cancels a pending offer and the hold is released", offer(o4["id"])["status"] != "pending" and pi(o4[key])["status"] == "canceled", (r, pi(o4[key])["status"]))
        p5 = price(b2, q2, 12); print("      second purchase by the same buyer in the show:", p5)
        check("shipping is not charged in full twice to the same buyer in one show (seller's cap)", p5["shippingCents"] < 500 or p5["shippingCents"] + 500 <= 700, p5)
        call(b2, "createOffer", {"queueItemId": q2, "amount": 12, "expiresInHours": 1, "expectedTotalCents": p5["totalCents"]}); o5 = q(f"queue_offers?queue_item_id=eq.{q2}&buyer_id=eq.{b2.id}&status=eq.pending&select=*")[0]
        r = call(seller, "declineOffer", {"offerId": o5["id"]}); check("the seller declines an offer and the hold is released", offer(o5["id"])["status"] != "pending" and pi(o5[key])["status"] == "canceled", (r, pi(o5[key])["status"]))
        q3 = mk(f"LO {run} card three")
        offer_at(b1, q3, 10); o6 = q(f"queue_offers?queue_item_id=eq.{q3}&buyer_id=eq.{b1.id}&select=*")[0]; old6 = o6[key]
        call(seller, "sellerCounterOffer", {"offerId": o6["id"], "counterAmount": 18, "expiresInHours": 1})
        pb = price(b1, q3, 14); r = call(b1, "buyerCounterBack", {"offerId": o6["id"], "newAmount": 14, "expiresInHours": 1}); check("a counter-back without the reviewed price changes nothing: the first hold stays", "err" in r and pi(old6)["status"] == "requires_capture" and offer(o6["id"])["payment_intent_id"] == old6, r)
        r = call(b1, "buyerCounterBack", {"offerId": o6["id"], "newAmount": 14, "expiresInHours": 1, "expectedTotalCents": pb["totalCents"]}); n6 = offer(o6["id"])
        check("the buyer counters back at $14.00: a new hold for the new complete price, the earlier hold released", "ok" in r and n6[key] != old6 and pi(n6[key])["status"] == "requires_capture" and pi(n6[key])["amount"] == pb["totalCents"] == n6["auth_amount_cents"] and pi(old6)["status"] == "canceled", (r, pb))
        call(seller, "sellerCounterOffer", {"offerId": o6["id"], "counterAmount": 16, "expiresInHours": 1}); hold6 = offer(o6["id"])[key]
        pc = price(b1, q3, 16); r = call(b1, "buyerAcceptCounter", {"offerId": o6["id"]}); check("accepting a counteroffer without seeing its complete price charges nothing", "err" in r and pi(hold6)["status"] == "requires_capture" and offer(o6["id"])["status"] == "countered", r)
        rr = [call(b1, "buyerAcceptCounter", {"offerId": o6["id"], "expectedTotalCents": pc["totalCents"]}) for _ in range(2)]; f6 = offer(o6["id"]); pf = pi(f6[key])
        o6orders = q(f"orders?buyer_id=eq.{b1.id}&seller_id=eq.{seller.id}&payment_status=neq.failed&select=id,amount,shipping_amount,tax_cents,final_charged_total_cents,commission_amount,seller_payout_amount,payment_status,stripe_payment_intent_id"); print("      counter order:", o6orders)
        check("the buyer accepts the $16.00 counter: charged exactly the complete price shown, once; the earlier hold released", f6["status"] == "accepted" and pf["status"] == "succeeded" and pf["amount_received"] == pc["totalCents"] and pi(hold6)["status"] == "canceled" and len(o6orders) == 1 and o6orders[0]["final_charged_total_cents"] == pc["totalCents"] and "err" in rr[1], (rr, pc, f6["status"]))
        check("the counter order carries commission on the item and the tax shown", float(o6orders[0]["commission_amount"] or 0) == 0.8 and o6orders[0]["tax_cents"] == pc["taxCents"], o6orders)
        ev6 = genuine_event("payment_intent.succeeded", lambda o: o["id"] == pf["id"]); s6 = [deliver(ev6), deliver(ev6)] if ev6 else []
        check("the provider's genuine notice settles the counter order once and the item is sold", s6 == [200, 200] and q(f"orders?id=eq.{o6orders[0]['id']}&select=payment_status")[0]["payment_status"] == "paid" and q(f"auction_queue?id=eq.{q3}&select=sold_to")[0]["sold_to"] == b1.id, s6)
        r = offer_at(b2, q3, 20)[0]; check("a sold item takes no further offers", "err" in r, r)
        stripe("POST", "/v1/refunds", {"payment_intent": pf["id"]})
        told = [n["body"] for n in q(f"notifications?user_id=in.({b1.id},{b2.id},{seller.id})&select=body")]; check("buyers and the seller were told about the offers in the app", len(told) >= 3, told[:4])
        rf = stripe("POST", "/v1/refunds", {"payment_intent": p2["id"]}); print("      tidy-up: accepted test payment returned:", rf.get("status"))
    finally:
        print("      test seller label restored:", restore(D))
    done()
main()
