#!/usr/bin/env python3
"""Live show under stress and failure, as real signed-in members: simultaneous bids, a round closed from several places at
once, a winner whose saved card is DECLINED, the retry with a working card, and the provider's genuine notice delivered
twice. Draft backend, TEST mode only."""
import sys, os, json, time, uuid, threading
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from live import S, orders, soon, wait_end
D = "/tmp/browser/livefail"; os.makedirs(D, exist_ok=True)
def card(member, token, default=True):
    cus = stripe("POST", "/v1/customers", {"email": member.email, "metadata[userId]": member.id, "metadata[user_id]": member.id, "metadata[purpose]": "launch_readiness_test"})["id"]
    pm = stripe("POST", f"/v1/payment_methods/{token}/attach", {"customer": cus})["id"]
    must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": member.id, "stripe_customer_id": cus, "stripe_payment_method_id": pm, "is_default": default})); return cus, pm
def notes(u): return [x["body"] or "" for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{u}&select=body&order=created_at")[1]]
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("lfs", run, SELLER); bs = [Member(f"lf{i}", run, ADDRESS) for i in range(4)]
    acct = test_seller_account(seller.id, D)
    smart_checkout(False)
    try:
        cus, bad = card(bs[0], "pm_card_chargeCustomerFail")
        sid = str(uuid.uuid4()); s, b = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"LF {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1}, {**seller.h, "Prefer": "return=minimal"}); assert s == 201, b
        must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": "Stress card", "current_bid": 0, "current_bidder_id": None, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(30)}))
        print("— simultaneous bids")
        plan = [(bs[i % 4], 2 + i) for i in range(24)]; outs = []
        ths = [threading.Thread(target=lambda m=m, a=a: outs.append((m.id, a, *m.rpc("place_live_bid", {"_stream_id": sid, "_amount": a})))) for m, a in plan]
        [t.start() for t in ths]; [t.join() for t in ths]
        ok = [(u, a) for u, a, s, b in outs if s == 200]; x = S(sid); top = max(a for _, a in ok)
        check(f"24 bids at the same moment from four members: {len(ok)} accepted, the rest refused cleanly, none with a server error", len(ok) >= 1 and all(s in (200, 400, 403, 409) for _, _, s, _ in outs), [(a, s) for _, a, s, _ in outs if s not in (200, 400)])
        check("the show ends up with exactly the highest accepted bid and its bidder as leader", float(x["current_bid"]) == top and x["current_bidder_id"] == next(u for u, a in ok if a == top), (x["current_bid"], top))
        bids = svc("GET", f"/rest/v1/live_bids?stream_id=eq.{sid}&select=amount,bidder_id&order=amount")[1] if svc("GET", f"/rest/v1/live_bids?stream_id=eq.{sid}&select=amount&limit=1")[0] == 200 else None
        if bids is not None: check("the bid history holds each accepted bid once, in rising order", [float(b["amount"]) for b in bids] == sorted(set(a for _, a in ok)), bids)
        # make the declining-card member the winner
        s, b = bs[0].rpc("place_live_bid", {"_stream_id": sid, "_amount": top + 5}); check("the member with the failing card takes the lead", s == 200, (s, b)); win = top + 5
        wait_end(sid)
        print("— the round is closed from six places at once")
        outs = []; who = [bs[0], seller, bs[0], seller, bs[0], seller]
        ths = [threading.Thread(target=lambda m=m: outs.append(m.rpc("finalize_auction_round", {"_stream_id": sid}))) for m in who]; [t.start() for t in ths]; [t.join() for t in ths]
        won = orders(f"stream_id=eq.{sid}"); check("six close requests at once create exactly one unpaid order, for the highest bidder", len(won) == 1 and won[0]["buyer_id"] == bs[0].id and round(float(won[0]["amount"]) - float(won[0]["shipping_amount"]), 2) == win, [(o["buyer_id"], o["amount"]) for o in won]); oid = won[0]["id"]
        print("— the winner's saved card is declined")
        c = ["auctionCharge.functions.ts", "chargeAuctionWinner", {"orderId": oid}]; r = app_call(bs[0].id, [c, c]); o = orders(f"id=eq.{oid}")[0]
        print("      charge attempts:", json.dumps(r)[:300]); print("      order:", {k: o[k] for k in ("payment_status", "status", "payment_failure_count", "stripe_payment_intent_id")})
        check("the automatic charge reports the decline and the order is not paid", all((x.get("ok") or {}).get("status") == "failed" for x in r) and o["payment_status"] != "paid", r)
        pis = [p for p in stripe("GET", f"/v1/payment_intents?customer={cus}&limit=10")["data"]]; check("no money was taken: the provider holds no successful payment for this buyer", all(p["status"] != "succeeded" and p["amount_received"] == 0 for p in pis), [(p["status"], p["amount_received"]) for p in pis])
        n = notes(bs[0].id); told = [x for x in n if "payment" in x.lower() or "card" in x.lower()]; print("      buyer told:", told[:3])
        check("the buyer is told the payment failed", len(told) >= 1, n[-4:])
        s, b = bs[0].rpc("place_live_bid", {"_stream_id": sid, "_amount": 500}); check("with an unpaid win the member cannot bid again", s >= 400, (s, b))
        r = app_call(bs[1].id, [["auctionCharge.functions.ts", "retryAuctionCharge", {"orderId": oid}]])[0]; check("another member cannot pay or retry someone else's win", "err" in r or (r.get("ok") or {}).get("status") == "failed", r)
        rev = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{oid}&select=kind")[1]; check("nothing reached the company ledger for the failed payment", rev == [], rev)
        print("— the buyer fixes the card and retries")
        good = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]; row = must(*svc("POST", "/rest/v1/buyer_payment_methods?select=id", {"user_id": bs[0].id, "stripe_customer_id": cus, "stripe_payment_method_id": good, "is_default": False}))[0]["id"]
        r = app_call(bs[0].id, [["auctionCharge.functions.ts", "retryAuctionCharge", {"orderId": oid, "paymentMethodId": row}]] * 2); pi = (r[0].get("ok") or {}).get("paymentIntentId")
        print("      retry:", json.dumps(r)[:300])
        p = stripe("GET", f"/v1/payment_intents/{pi}") if pi else {}; o = orders(f"id=eq.{oid}")[0]
        check("the retry with a working card makes one payment for the order's recorded total; pressing twice does not charge twice", p.get("status") == "succeeded" and p.get("amount") == o["final_charged_total_cents"] and (r[1].get("ok") or {}).get("paymentIntentId") == pi and sum(1 for q in stripe("GET", f"/v1/payment_intents?customer={cus}&limit=10")["data"] if q["status"] == "succeeded") == 1, (p.get("status"), p.get("amount"), o["final_charged_total_cents"]))
        check("the app has still not marked it paid by itself", o["payment_status"] != "paid", o["payment_status"])
        ev = genuine_event("payment_intent.succeeded", lambda x: x["id"] == pi); codes = [deliver(ev), deliver(ev)] if ev else []; o = orders(f"id=eq.{oid}")[0]
        rev = sorted(x["kind"] for x in svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{oid}&select=kind")[1])
        check("the provider's genuine notice, delivered twice, marks it paid once, with commission and tax entered once each", codes == [200, 200] and o["payment_status"] == "paid" and len(rev) == len(set(rev)) and "marketplace_commission" in rev, (codes, o["payment_status"], rev))
        fev = genuine_event("payment_intent.payment_failed", lambda x: (x.get("metadata") or {}).get("order_id") == oid, tries=4)
        if fev:
            code = deliver(fev); o2 = orders(f"id=eq.{oid}")[0]; check("the provider's earlier 'payment failed' notice arriving late does not undo the paid order", code == 200 and o2["payment_status"] == "paid", (code, o2["payment_status"]))
        else: print("      note: the provider recorded no separate 'payment failed' event for the declined attempt")
        s, b = bs[0].rpc("finalize_auction_round", {"_stream_id": sid}); check("closing the round again after payment (a reconnect or replay) creates nothing new", len(orders(f"stream_id=eq.{sid}")) == 1, (s, b))
        fee = round((o["buyer_processing_fee_cents"] or 0)); base = o["final_charged_total_cents"] - fee
        check("the buyer's card-processing line respects the cap (at most 3% of the charge before it)", fee <= base * 3 // 100, (fee, base))
        rf = stripe("POST", "/v1/refunds", {"payment_intent": pi, "reverse_transfer": "true", "refund_application_fee": "true"}); print("      tidy-up: test payment returned:", rf.get("status"))
    finally:
        print("      test seller label restored:", restore(D))
    done()
if __name__ == "__main__": main()
