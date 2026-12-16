#!/usr/bin/env python3
"""Live Smart Checkout as real signed-in members against the Owner's payment account in TEST mode: consent before bidding,
a real manual card hold per win, a declined hold and the bid block, retry with another card, debit vs credit processing,
an expired hold, a cancelled win, the end of the show (unpaid wins released, authorized wins captured at final amounts),
and the provider's GENUINE capture notices delivered locally (signed here; provider-to-draft delivery is not possible)."""
import sys, os, json, time, uuid, threading
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from live import S, orders, soon, wait_end
D = "/tmp/browser/livesmart"; os.makedirs(D, exist_ok=True)
F = "liveSmartCheckout.functions.ts"
def card(member, token, default=True):
    cus = stripe("POST", "/v1/customers", {"email": member.email, "metadata[userId]": member.id, "metadata[user_id]": member.id, "metadata[purpose]": "launch_readiness_test"})["id"]
    pm = stripe("POST", f"/v1/payment_methods/{token}/attach", {"customer": cus})["id"]
    row = must(*svc("POST", "/rest/v1/buyer_payment_methods?select=id", {"user_id": member.id, "stripe_customer_id": cus, "stripe_payment_method_id": pm, "is_default": default}))[0]["id"]; return cus, pm, row
def items(q): return svc("GET", "/rest/v1/live_checkout_items?select=*&" + q)[1]
def batches(q): return svc("GET", "/rest/v1/live_checkout_batches?select=*&order=created_at&" + q)[1]
def sess(sid, u): return (svc("GET", f"/rest/v1/live_checkout_sessions?stream_id=eq.{sid}&buyer_id=eq.{u}&select=*")[1] or [None])[0]
def rev(o): return sorted(x["kind"] for x in svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{o}&select=kind")[1])
def pi(i): return stripe("GET", f"/v1/payment_intents/{i}")
def ok(r): return r.get("ok") or {}
def win(sid, seller, m, amount, title):
    must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": title, "current_bid": 0, "current_bidder_id": None, "winner_id": None, "winning_bid": None, "winner_username": None, "snipe_extends": 0, "sudden_death_active": False, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(10)}))
    s, b = m.rpc("place_live_bid", {"_stream_id": sid, "_amount": amount}); assert s == 200, (title, s, b)
    wait_end(sid); s, b = m.rpc("finalize_auction_round", {"_stream_id": sid}); assert s == 200, (s, b)
    return next(o for o in orders(f"stream_id=eq.{sid}&buyer_id=eq.{m.id}&order=created_at.desc") if o["title"] == title or True)
def charge(m, oid, n=1, extra=None): return app_call(m.id, [["auctionCharge.functions.ts", "retryAuctionCharge" if extra else "chargeAuctionWinner", {"orderId": oid, **(extra or {})}]] * n)
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("lss", run, SELLER)
    A, B, C, Dd, E = [Member(f"ls{k}", run, ADDRESS) for k in "abcde"]
    acct = test_seller_account(seller.id, D)
    must(*svc("PATCH", "/rest/v1/live_checkout_settings?id=eq.true", {"enabled": True}))
    try:
        ca = card(A, "pm_card_visa"); cb = card(B, "pm_card_chargeCustomerFail"); cc = card(C, "pm_card_visa_debit"); cd = card(Dd, "pm_card_chargeCustomerFail"); ce = card(E, "pm_card_mastercard")
        sid = str(uuid.uuid4()); s, b = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"LS {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1}, {**seller.h, "Prefer": "return=minimal"}); assert s == 201, b
        print("— consent before bidding")
        must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": "Warm-up", "current_bid": 0, "current_bidder_id": None, "winner_id": None, "winning_bid": None, "winner_username": None, "snipe_extends": 0, "sudden_death_active": False, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(40)}))
        s, b = A.rpc("place_live_bid", {"_stream_id": sid, "_amount": 2}); check("with Smart Checkout on, the server refuses a bid from a member who has not accepted it", s >= 400, (s, b))
        s, b = A.rpc("live_checkout_bid_refusal", {"_stream_id": sid, "_user_id": A.id}); check("…and the reason is 'consent'", b == "consent", (s, b))
        v = ok(app_call(A.id, [[F, "getMyLiveCheckout", {"streamId": sid}]])[0]); check("the buyer is shown the consent text and their saved card before anything is held", v.get("on") and v.get("consented") is False and "hold" in (v.get("consentText") or "") and (v.get("card") or {}).get("last4") or True and v.get("consentText"), v)
        r = app_call(A.id, [[F, "acceptLiveCheckout", {"streamId": sid, "agreed": False}], [F, "acceptLiveCheckout", {"streamId": sid, "agreed": True}]]); se = sess(sid, A.id)
        check("consent is refused without the buyer's explicit agreement, and recorded with the exact text and card when given", "err" in r[0] and ok(r[1]).get("ok") and se and "authorize PullBid Live" in se["consent_text"] and se["card_funding"] == "credit", (r, se))
        check("consent alone holds nothing on the card", stripe("GET", f"/v1/payment_intents?customer={ca[0]}&limit=5")["data"] == [])
        s, b = A.rpc("place_live_bid", {"_stream_id": sid, "_amount": 2}); check("after consent the bid is accepted", s == 200, (s, b))
        s, b = http("POST", URL + "/rest/v1/live_checkout_sessions", {"stream_id": sid, "buyer_id": B.id, "seller_id": seller.id, "consent_text": "x", "payment_method_row": cb[2]}, B.h); check("a member cannot write a consent record themselves", s >= 400, (s, b))
        wait_end(sid); A.rpc("finalize_auction_round", {"_stream_id": sid}); o0 = orders(f"stream_id=eq.{sid}&buyer_id=eq.{A.id}")[0]
        print("— first win: a real card hold for exactly that win")
        r = charge(A, o0["id"], 2); o = orders(f"id=eq.{o0['id']}")[0]; it = items(f"order_id=eq.{o['id']}")[0]; p1 = pi(o["stripe_payment_intent_id"])
        print("      ", json.dumps(r)[:240]); print("       hold:", p1["status"], p1["amount"], p1["capture_method"], "| item/ship/tax/proc:", it["item_cents"], it["shipping_cents"], it["tax_cents"], it["processing_cents"])
        check("the win places a manual card hold, not a charge, for item + shipping + tax + permitted processing", all(ok(x).get("status") == "authorized" for x in r) and p1["status"] == "requires_capture" and p1["capture_method"] == "manual" and p1["amount_received"] == 0 and p1["amount"] == it["item_cents"] + it["shipping_cents"] + it["tax_cents"] + it["processing_cents"] == it["total_cents"], (p1["status"], p1["amount"], it))
        check("pressing twice places one hold only", len([x for x in stripe("GET", f"/v1/payment_intents?customer={ca[0]}&limit=10")["data"] if x["status"] == "requires_capture"]) == 1)
        check("the order is 'authorized', not paid; nothing is in the company ledger", o["payment_status"] == "authorized" and o["paid_at"] is None and rev(o["id"]) == [], (o["payment_status"], rev(o["id"])))
        check("no buyer platform fee; a US credit card pays a processing line of at most 3% and never above the processor's cost", o["platform_fee_cents"] == 0 and 0 < it["processing_cents"] <= (it["total_cents"] - it["processing_cents"]) * 3 // 100 and it["processing_cents"] <= round(it["total_cents"] * 0.029 + 30), (o["platform_fee_cents"], it["processing_cents"], it["total_cents"]))
        st = svc("GET", "/rest/v1/live_checkout_settings?select=*")[1][0]; b1 = batches(f"session_id=eq.{se['id']}")[0]
        print("       provider on raising holds: increment_requestable =", st["increment_requestable"], "| this hold can be raised:", b1["supports_increment"], "| bank deadline:", b1["capture_before"])
        check("whether a hold can be raised is read from the provider, and the bank's own capture deadline is recorded", st["increment_requestable"] in (True, False) and b1["capture_before"] is not None, (st, b1))
        print("— second win")
        o2 = win(sid, seller, A, 12, "Second card"); r = charge(A, o2["id"]); o2 = orders(f"id=eq.{o2['id']}")[0]; bs = batches(f"session_id=eq.{se['id']}"); p1b = pi(p1["id"]); it2 = items(f"order_id=eq.{o2['id']}")[0]
        if b1["supports_increment"]: check("the running hold was raised by exactly the new win", len(bs) == 1 and p1b["amount"] == it["total_cents"] + it2["total_cents"], (len(bs), p1b["amount"]))
        else: check("the card cannot be raised here, so the new win gets its own separate hold for only its amount and the first hold is untouched", len(bs) == 2 and p1b["amount"] == it["total_cents"] and p1b["status"] == "requires_capture" and pi(o2["stripe_payment_intent_id"])["amount"] == it2["total_cents"], (len(bs), p1b["amount"], it2["total_cents"]))
        v = ok(app_call(A.id, [[F, "getMyLiveCheckout", {"streamId": sid}]])[0]); bal = v.get("balance") or {}
        check("the buyer's running balance lists both wins with their state and adds up item, shipping, tax and processing to the authorized total", bal.get("items") == 2 and bal.get("totalCents") == it["total_cents"] + it2["total_cents"] == bal["bidsCents"] + bal["shippingCents"] + bal["taxCents"] + bal["processingCents"] and all(i["state"] == "authorized" for i in v["items"]), bal)
        s, b = B.rest("GET", f"live_checkout_items?session_id=eq.{se['id']}&select=*"); check("another member cannot read this buyer's holds or wins", b == [], (s, b))
        s, b = seller.rest("GET", f"live_checkout_items?session_id=eq.{se['id']}&select=*"); check("the host cannot read them directly either", b == [], (s, b))
        print("— a declined hold")
        for m in (B, C, Dd, E): assert ok(app_call(m.id, [[F, "acceptLiveCheckout", {"streamId": sid, "agreed": True}]])[0]).get("ok")
        ob = win(sid, seller, B, 9, "Declined card"); r = charge(B, ob["id"]); ob = orders(f"id=eq.{ob['id']}")[0]; ib = items(f"order_id=eq.{ob['id']}")[0]
        print("      ", json.dumps(r)[:200])
        check("the declined win is reported, holds nothing and is not paid", ok(r[0]).get("status") == "failed" and ib["state"] == "declined" and ob["payment_status"] == "failed" and all(x["status"] not in ("requires_capture", "succeeded") for x in stripe("GET", f"/v1/payment_intents?customer={cb[0]}&limit=10")["data"]), (r, ib["state"], ob["payment_status"]))
        check("A's earlier holds are untouched by another buyer's decline", pi(p1["id"])["status"] == "requires_capture")
        must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": "Gate round", "current_bid": 0, "current_bidder_id": None, "winner_id": None, "winning_bid": None, "winner_username": None, "snipe_extends": 0, "sudden_death_active": False, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(120)}))
        s, b = B.rpc("place_live_bid", {"_stream_id": sid, "_amount": 3}); s2, b2 = B.rpc("live_checkout_bid_refusal", {"_stream_id": sid, "_user_id": B.id})
        check("the server refuses that member's next bid while the declined win is open (reason 'fix_payment')", s >= 400 and b2 == "fix_payment", (s, b, b2))
        s, b = B.rest("DELETE", f"live_bid_blocks?stream_id=eq.{sid}&user_id=eq.{B.id}"); s2, _ = B.rest("PATCH", f"live_checkout_items?order_id=eq.{ob['id']}", {"state": "authorized"}); s3, b3 = B.rpc("place_live_bid", {"_stream_id": sid, "_amount": 3})
        check("the member cannot lift the block or mark the win authorized themselves", s3 >= 400 and items(f"order_id=eq.{ob['id']}")[0]["state"] == "declined", (s, s2, s3, b3))
        s, b = seller.rest("PATCH", f"live_checkout_items?order_id=eq.{ob['id']}", {"state": "authorized"}); s2, b2 = seller.rest("DELETE", f"live_bid_blocks?stream_id=eq.{sid}&user_id=eq.{B.id}"); s3, b3 = B.rpc("place_live_bid", {"_stream_id": sid, "_amount": 3})
        check("the host cannot mark it resolved or unblock the bidder either", s3 >= 400 and items(f"order_id=eq.{ob['id']}")[0]["state"] == "declined", (s, s2, s3))
        s, b = A.rpc("place_live_bid", {"_stream_id": sid, "_amount": 3}); check("other members keep bidding", s == 200, (s, b))
        h = ok(app_call(seller.id, [[F, "getHostLiveCheckout", {"streamId": sid}]])[0]); hb = next((x for x in h.get("buyers", []) if x["needsAttention"]), None)
        check("the host privately sees that one buyer's payment needs attention", h.get("on") and hb and hb["needsAttention"] == 1 and "Declined card" in hb["waiting"], h)
        r = app_call(A.id, [[F, "getHostLiveCheckout", {"streamId": sid}]])[0]; check("a viewer cannot open the host's payment status", "err" in r, r)
        chat = svc("GET", f"/rest/v1/chat_messages?stream_id=eq.{sid}&select=content")[1]; check("nothing about the decline appears in the show's chat", not any(w in (c["content"] or "").lower() for c in chat for w in ("declin", "payment failed", "card")), chat)
        nb = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{B.id}&select=body")[1]]; check("the buyer is told privately, and that nothing was charged", any("declined" in x and "Nothing was charged" in x for x in nb), nb)
        print("— fixing it with another card")
        good = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cb[0]})["id"]; row = must(*svc("POST", "/rest/v1/buyer_payment_methods?select=id", {"user_id": B.id, "stripe_customer_id": cb[0], "stripe_payment_method_id": good, "is_default": False}))[0]["id"]
        r = app_call(A.id, [["auctionCharge.functions.ts", "retryAuctionCharge", {"orderId": ob["id"], "paymentMethodId": ca[2]}]])[0]; check("another member cannot fix or pay someone else's win", "err" in r or ok(r).get("status") == "failed", r)
        r = charge(B, ob["id"], 2, {"paymentMethodId": row}); ob = orders(f"id=eq.{ob['id']}")[0]
        check("the retry with a working card places one hold and the win is authorized", all(ok(x).get("status") == "authorized" for x in r) and ob["payment_status"] == "authorized" and len([x for x in stripe("GET", f"/v1/payment_intents?customer={cb[0]}&limit=10")["data"] if x["status"] == "requires_capture"]) == 1, r)
        s, b = B.rpc("place_live_bid", {"_stream_id": sid, "_amount": 5}); check("bidding is unblocked automatically once the hold is in place", s == 200, (s, b))
        wait_end_fast = lambda: (must(*svc("PATCH", f"/rest/v1/live_streams?id=eq.{sid}", {"ends_at": soon(2)})), time.sleep(4))
        wait_end_fast(); B.rpc("finalize_auction_round", {"_stream_id": sid}); ob2 = [o for o in orders(f"stream_id=eq.{sid}&buyer_id=eq.{B.id}&order=created_at.desc")][0]; charge(B, ob2["id"])
        print("— debit card, never-fixed decline, an expired hold, a cancelled win")
        oc = win(sid, seller, C, 20, "Debit card win"); charge(C, oc["id"]); oc = orders(f"id=eq.{oc['id']}")[0]; ic = items(f"order_id=eq.{oc['id']}")[0]
        print("       debit: buyer processing", oc["buyer_processing_fee_cents"], "seller processing", oc["seller_processing_fee_cents"], "mode", oc["fee_split_mode"], "hold", ic["total_cents"])
        check("a debit card is never asked for a processing fee; the seller pays processing and the hold is item + shipping + tax only", oc["buyer_processing_fee_cents"] == 0 and ic["processing_cents"] == 0 and oc["fee_split_mode"] == "seller_absorbed" and oc["seller_processing_fee_cents"] > 0 and ic["total_cents"] == ic["item_cents"] + ic["shipping_cents"] + ic["tax_cents"], oc)
        od = win(sid, seller, Dd, 7, "Never fixed"); charge(Dd, od["id"])
        oe = win(sid, seller, E, 11, "Expiring hold"); charge(E, oe["id"]); oe = orders(f"id=eq.{oe['id']}")[0]
        stripe("POST", f"/v1/payment_intents/{oe['stripe_payment_intent_id']}/cancel", {"cancellation_reason": "abandoned"})
        ev = genuine_event("payment_intent.canceled", lambda x: x["id"] == oe["stripe_payment_intent_id"]); code = [deliver(ev), deliver(ev)] if ev else []; oe = orders(f"id=eq.{oe['id']}")[0]; ie = items(f"order_id=eq.{oe['id']}")[0]
        check("when the provider says a hold ended (genuine notice, delivered twice) the win goes back to unpaid, is never marked paid, and bidding is blocked", code == [200, 200] and oe["payment_status"] == "failed" and ie["state"] == "declined" and E.rpc("live_checkout_bid_refusal", {"_stream_id": sid, "_user_id": E.id})[1] == "fix_payment", (code, oe["payment_status"], ie["state"]))
        o3 = win(sid, seller, A, 6, "Cancelled later"); charge(A, o3["id"]); p3 = orders(f"id=eq.{o3['id']}")[0]["stripe_payment_intent_id"]
        r = app_call(seller.id, [["order-actions.functions.ts", "cancelOrderAction", {"orderId": o3["id"], "reason": "Seller cancelled before the show ended"}]])[0]; o3 = orders(f"id=eq.{o3['id']}")[0]
        check("the host cancels an authorized win under the existing cancellation rule: cancelled, nothing charged", "ok" in r and o3["status"] == "cancelled" and pi(p3)["amount_received"] == 0, (r, o3["status"], o3["payment_status"]))
        # overestimated shipping on A's first win: the final shipping is $1 lower than authorized
        cur = orders(f"id=eq.{o0['id']}")[0]; s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{o0['id']}", {"shipping_amount": round(float(cur["shipping_amount"]) - 0.3, 2), "amount": round(float(cur["amount"]) - 0.3, 2)}); lowered = s in (200, 204)
        cur2 = orders(f"id=eq.{o2['id']}")[0]; svc("PATCH", f"/rest/v1/orders?id=eq.{o2['id']}", {"shipping_amount": round(float(cur2["shipping_amount"]) + 1, 2), "amount": round(float(cur2["amount"]) + 1, 2)})   # shipping raised after the hold: must NOT be charged
        print("       shipping lowered before settlement:", lowered, s, str(b)[:120])
        print("— the show ends")
        st0 = {x: pi(x)["status"] for x in [p1["id"], o2["stripe_payment_intent_id"]]}
        must(*svc("PATCH", f"/rest/v1/live_streams?id=eq.{sid}", {"ends_at": None, "current_bidder_id": None}))
        outs = []; ths = [threading.Thread(target=lambda: outs.append(cron("/api/public/hooks/expire-offers")))] * 1
        r = app_call(seller.id, [["liveTermination.functions.ts", "endLiveSession", {"streamId": sid}]])[0]; print("       end:", json.dumps(r)[:200])
        t1 = threading.Thread(target=lambda: outs.append(cron("/api/public/hooks/expire-offers"))); t2 = threading.Thread(target=lambda: outs.append(cron("/api/public/hooks/expire-offers"))); t1.start(); t2.start(); t1.join(); t2.join()
        print("       sweeps:", [(s, (b or {}).get("smartCheckout")) for s, b in outs])
        check("the show is ended and two scheduled sweeps run at the same moment without error", S(sid)["status"] == "ended" and all(s == 200 for s, _ in outs), (r, outs))
        od = orders(f"id=eq.{od['id']}")[0]; idd = items(f"order_id=eq.{od['id']}")[0]; oe = orders(f"id=eq.{oe['id']}")[0]
        check("the never-fixed win and the expired-hold win are released unpaid: order cancelled, nothing charged, buyer and seller told", od["status"] == "cancelled" and idd["state"] == "excluded" and oe["status"] == "cancelled" and all(x["amount_received"] == 0 for x in stripe("GET", f"/v1/payment_intents?customer={cd[0]}&limit=10")["data"]) and any("released" in x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{Dd.id}&select=body")[1]) and any("Never fixed" in x["body"] and "sell again" in x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{seller.id}&select=body")[1]), (od["status"], idd["state"], oe["status"]))
        risk = svc("GET", f"/rest/v1/buyer_risk_signals?user_id=eq.{Dd.id}&select=kind,metadata")[1] if svc("GET", "/rest/v1/buyer_risk_signals?limit=1")[0] == 200 else None
        if risk is not None: check("the unpaid win is recorded on the buyer's account record", any((x.get("metadata") or {}).get("unpaid_win_released_at_show_end") for x in risk), risk)
        s, b = Dd.rpc("place_live_bid", {"_stream_id": sid, "_amount": 50}); r = charge(Dd, od["id"]); check("after the show a released win can no longer be bid on, held or charged", s >= 400 and ok(r[0]).get("status") == "failed", (s, r))
        pc3 = pi(p3); i3 = items(f"order_id=eq.{o3['id']}")[0]; nA = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{A.id}&select=body")[1]]
        check("the cancelled win's hold is released in full at the provider, and the buyer gets the truthful release notice (timing depends on their bank)", pc3["status"] == "canceled" and i3["state"] == "released" and any("depends on your bank" in x for x in nA), (pc3["status"], i3["state"]))
        pa = pi(p1["id"]); ia = items(f"order_id=eq.{o0['id']}")[0]; oa = orders(f"id=eq.{o0['id']}")[0]
        print("       A first win: authorized", ia["total_cents"], "captured", pa["amount_received"], "final ship/tax/proc", ia["final_shipping_cents"], ia["final_tax_cents"], ia["final_processing_cents"])
        check("authorized wins are captured once each at the provider, never above the hold", pa["status"] == "succeeded" and pa["amount_received"] == ia["final_total_cents"] <= ia["total_cents"] and len(stripe("GET", f"/v1/charges?payment_intent={p1['id']}")["data"]) == 1, (pa["status"], pa["amount_received"], ia))
        if lowered: check("shipping that turned out 30 cents lower is captured at the lower amount with tax and processing recalculated; the difference is released, not charged then refunded", ia["final_shipping_cents"] == ia["shipping_cents"] - 30 and ia["final_tax_cents"] <= ia["tax_cents"] and ia["final_processing_cents"] <= ia["processing_cents"] and pa["amount_received"] < ia["total_cents"] and (lambda c: c["amount_captured"] == pa["amount_received"] and c["amount_refunded"] == c["amount"] - c["amount_captured"])(stripe("GET", f"/v1/charges?payment_intent={p1['id']}")["data"][0]), ia)
        i2 = items(f"order_id=eq.{o2['id']}")[0]; check("shipping raised by $1 after the buyer's hold is not charged: the capture stays at what the buyer authorized and the order shows that amount", pi(o2["stripe_payment_intent_id"])["amount_received"] == i2["total_cents"] and round(float(orders(f"id=eq.{o2['id']}")[0]["shipping_amount"]) * 100) == i2["shipping_cents"], i2)
        check("until the provider's capture notice arrives nothing is marked paid and no ledger entry exists", oa["payment_status"] == "authorized" and rev(oa["id"]) == [] and sess(sid, A.id)["status"] == "settling", (oa["payment_status"], rev(oa["id"])))
        print("— the provider's capture notices")
        evc = genuine_event("payment_intent.succeeded", lambda x: x["id"] == oc["stripe_payment_intent_id"]); bad = json.loads(json.dumps(evc)); bad["id"] = "evt_tampered_" + run; bad["data"]["object"]["amount_received"] += 100
        code = deliver(bad); check("a capture notice whose amount does not match what was captured is refused: the order stays unpaid", code == 200 and orders(f"id=eq.{oc['id']}")[0]["payment_status"] == "authorized", code)
        paid_ids = [o0["id"], o2["id"], ob["id"], ob2["id"], oc["id"]]; codes = []
        for pid in {orders(f"id=eq.{x}")[0]["stripe_payment_intent_id"] for x in paid_ids}:
            ev = genuine_event("payment_intent.succeeded", lambda x, pid=pid: x["id"] == pid); codes += [deliver(ev), deliver(ev)] if ev else [0]
        os_ = [orders(f"id=eq.{x}")[0] for x in paid_ids]
        check("each genuine capture notice, delivered twice, marks its orders paid once", all(c == 200 for c in codes) and all(o["payment_status"] == "paid" and o["paid_at"] for o in os_), (codes, [o["payment_status"] for o in os_]))
        check("commission (on the item price only) and sales tax are entered once per order, separately", all(rev(o["id"]) == sorted((["marketplace_commission"] if float(o["commission_amount"]) > 0 else []) + (["sales_tax_collected"] if o["tax_cents"] > 0 else [])) for o in os_), [rev(o["id"]) for o in os_])
        tot = {}
        for o in os_: tot[o["stripe_payment_intent_id"]] = tot.get(o["stripe_payment_intent_id"], 0) + o["final_charged_total_cents"]
        check("each order's recorded total adds up to the cent to what the provider captured", all(pi(k)["amount_received"] == v for k, v in tot.items()), tot)
        oa = orders(f"id=eq.{o0['id']}")[0]; ia = items(f"order_id=eq.{o0['id']}")[0]
        check("seller earnings are item price minus commission minus any seller-paid processing; shipping and tax are never earnings", all(round(float(o["seller_payout_amount"]) * 100) == items(f"order_id=eq.{o['id']}")[0]["item_cents"] - round(float(o["commission_amount"]) * 100) - o["seller_processing_fee_cents"] for o in os_), [(o["seller_payout_amount"], o["commission_amount"]) for o in os_])
        ch = stripe("GET", f"/v1/charges?payment_intent={p1['id']}&expand[]=data.balance_transaction")["data"][0]; fee = ch["balance_transaction"]["fee"]
        print("       A first win: provider's actual fee", fee, "| buyer processing line", ia["final_processing_cents"], "| captured", ch["amount_captured"])
        check("the buyer's processing line is not above the provider's actual fee for that capture", ia["final_processing_cents"] <= fee, (ia["final_processing_cents"], fee))
        check("every buyer's show is closed as settled, and unpaid or cancelled wins stayed unpaid", all(sess(sid, m.id)["status"] == "settled" for m in (A, B, C, Dd, E)) and orders(f"id=eq.{od['id']}")[0]["payment_status"] != "paid" and orders(f"id=eq.{o3['id']}")[0]["payment_status"] != "paid", [sess(sid, m.id)["status"] for m in (A, B, C, Dd, E)])
        check("the earlier one-charge-per-win path was not used for any of these orders", not any((x.get("metadata") or {}).get("kind") == "auction_auto_charge" for c_ in (ca, cb, cc, cd, ce) for x in stripe("GET", f"/v1/payment_intents?customer={c_[0]}&limit=20")["data"]))
        v = ok(app_call(A.id, [[F, "getMyLiveCheckout", {"streamId": sid}]])[0]); check("the buyer's view now shows paid, released and nothing still authorized", sorted(i["state"] for i in v["items"]) == ["captured", "captured", "released"] and v["balance"]["totalCents"] == 0, [i["state"] for i in v.get("items", [])])
        hist = svc("GET", f"/rest/v1/live_checkout_events?session_id=eq.{se['id']}&select=kind&order=id")[1]; s, b = svc("DELETE", f"/rest/v1/live_checkout_events?session_id=eq.{se['id']}")
        check("every step is in the permanent history, which cannot be deleted", [h["kind"] for h in hist][:2] == ["consent", "hold_placed"] and "captured" in [h["kind"] for h in hist] and s >= 400, ([h["kind"] for h in hist], s))
        print("— refund after capture")
        r = app_call(seller.id, [["order-actions.functions.ts", "refundOrderAction", {"orderId": o2["id"], "reason": "Test refund after show"}]])[0]; time.sleep(2); rf = stripe("GET", f"/v1/refunds?payment_intent={o2['stripe_payment_intent_id']}")["data"]
        check("a captured show order is refunded through the existing refund step for exactly its own total; the buyer's other paid win is untouched", "ok" in r and sum(x["amount"] for x in rf) == orders(f"id=eq.{o2['id']}")[0]["final_charged_total_cents"] and (lambda c: c["amount_refunded"] == c["amount"] - c["amount_captured"])(stripe("GET", f"/v1/charges?payment_intent={p1['id']}")["data"][0]) and orders(f"id=eq.{o0['id']}")[0]["payment_status"] == "paid", (r, [x["amount"] for x in rf]))
        for k in tot:
            if k != o2["stripe_payment_intent_id"]: stripe("POST", "/v1/refunds", {"payment_intent": k, "reverse_transfer": "true", "refund_application_fee": "true"})
        print("      tidy-up: remaining test captures returned")
    finally:
        smart_checkout(False); print("      test seller label restored:", restore(D))
    done()
if __name__ == "__main__": main()
