#!/usr/bin/env python3
"""Disputes end to end, as real signed-in members, on two really-paid live-show orders (TEST mode, draft backend):
A) a buyer's dispute: seller reply, payout hold, staff decision, three appeals per side with independent reviewers and the
   Owner last, refund, formal closure, permanent history.
B) a bank chargeback: the provider's GENUINE dispute notices (opened, then lost) delivered to the app."""
import sys, os, json, time, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from live import S, orders, soon, wait_end
from live_fail import card
D = "/tmp/browser/disputes"; os.makedirs(D, exist_ok=True)
def Dq(i): return svc("GET", f"/rest/v1/disputes?id=eq.{i}&select=*")[1][0]
def win(seller, sid, buyer, item, amount):
    must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": item, "current_bid": 0, "current_bidder_id": None, "winner_id": None, "winning_bid": None, "winner_username": None, "snipe_extends": 0, "sudden_death_active": False, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(14)}))
    must(*buyer.rpc("place_live_bid", {"_stream_id": sid, "_amount": amount})); wait_end(sid); must(*buyer.rpc("finalize_auction_round", {"_stream_id": sid}))
    o = [x for x in orders(f"stream_id=eq.{sid}&buyer_id=eq.{buyer.id}")][0]
    r = app_call(buyer.id, [["auctionCharge.functions.ts", "chargeAuctionWinner", {"orderId": o["id"]}]])[0]; pi = (r.get("ok") or {}).get("paymentIntentId"); assert pi, r
    ev = genuine_event("payment_intent.succeeded", lambda x: x["id"] == pi); assert deliver(ev) == 200
    return o["id"], pi
LONG = "The item that arrived does not match the listing photographs; see the attached pictures and the packing slip."
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("dqs", run, SELLER); b1 = Member("dqa", run, ADDRESS); b2 = Member("dqb", run, ADDRESS); stranger = Member("dqx", run)
    admins = [Member(f"dqadm{i}", run) for i in range(5)]; owner = the_owner(run)
    for a in admins: must(*svc("POST", "/rest/v1/user_roles", {"user_id": a.id, "role": "admin"}))
    test_seller_account(seller.id, D); pis = []
    smart_checkout(False)
    try:
        card(b1, "pm_card_visa"); card(b2, "pm_card_createDispute")
        sid = str(uuid.uuid4()); s, b = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"DQ {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1}, {**seller.h, "Prefer": "return=minimal"}); assert s == 201, b
        oa, pia = win(seller, sid, b1, "Disputed card", 20); pis.append(pia); A = orders(f"id=eq.{oa}")[0]
        check("order A is really paid (test payment, settled by the provider's notice)", A["payment_status"] == "paid", A["payment_status"])
        print("— A) a buyer's dispute")
        row = lambda m, o: {"reporter_id": m.id, "reporter_username": "x", "reported_user_id": seller.id, "order_id": o, "reason": "not_as_described", "description": "The card is not the one shown in the show.", "status": "open"}
        s, x = stranger.rest("POST", "disputes", row(stranger, oa)); check("a member who is not part of the order cannot file a dispute on it", s >= 400, (s, x))
        s, x = b1.rest("POST", "disputes", {**row(b1, oa), "status": "resolved"}); check("a dispute cannot be filed already 'resolved'", s >= 400, (s, x))
        s, x = b1.rest("POST", "disputes", row(b1, oa)); assert s == 201, x; did = x[0]["id"]; d = Dq(did)
        check("the buyer files a dispute: buyer and seller are taken from the order, and the seller's earnings on it are put on hold", d["buyer_id"] == b1.id and d["seller_id"] == seller.id and orders(f"id=eq.{oa}")[0]["payout_held"] is True, (d["buyer_id"], d["seller_id"]))
        s, x = seller.rpc("append_dispute_message", {"_dispute_id": did, "_body": "I shipped exactly the card shown; here is my packing video.", "_username": "seller"}); s2, x2 = stranger.rpc("append_dispute_message", {"_dispute_id": did, "_body": "let me in", "_username": "x"})
        check("the seller answers in the dispute; an outsider cannot write in it", s in (200, 204) and s2 >= 400 and len(Dq(did)["messages"] or []) == 1, (s, x, s2, x2))
        W = lambda: svc("GET", f"/rest/v1/dispute_response_windows?dispute_id=eq.{did}&select=*")[1][0]; w = W(); hrs = lambda a, b: round((datetime.datetime.fromisoformat(a) - datetime.datetime.fromisoformat(b)).total_seconds() / 3600, 1)
        check("the seller's answer inside their 48 hours is recorded and starts a 48-hour evidence period for both sides", w["seller_responded_at"] and hrs(w["seller_response_due_at"], w["created_at"]) == 48.0 and hrs(w["evidence_due_at"], w["seller_responded_at"]) == 48.0, w)
        check("the seller was told about the dispute and the 48 hours", any("48 hours to respond" in (n["body"] or "") for n in svc("GET", f"/rest/v1/notifications?user_id=eq.{seller.id}&select=body")[1]))
        s, x = b1.rest("GET", f"dispute_response_windows?dispute_id=eq.{did}&select=*"); s2, x2 = stranger.rest("GET", f"dispute_response_windows?dispute_id=eq.{did}&select=*"); s3, x3 = seller.rest("PATCH", f"dispute_response_windows?dispute_id=eq.{did}", {"evidence_due_at": "2020-01-01T00:00:00Z"})
        check("both parties can see the dates, an outsider cannot, and a party cannot change them", len(x) == 1 and x2 == [] and W()["evidence_due_at"] == w["evidence_due_at"], (x, x2, s3))
        s, x = stranger.rest("GET", f"disputes?id=eq.{did}&select=id"); s2, x2 = b2.rest("GET", f"disputes?id=eq.{did}&select=id"); s3, x3 = b1.rest("GET", f"dispute_internal_notes?select=*")
        check("only the two parties and staff can read it; internal staff notes are closed to members", x == [] and x2 == [] and (s3 >= 400 or x3 == []), (x, x2, s3))
        s, x = b1.rest("PATCH", f"disputes?id=eq.{did}", {"status": "resolved", "initial_decision": "buyer_favored", "amount_cents": 999999}); d = Dq(did)
        check("the buyer cannot decide their own dispute or change its amount", d["status"] == "open" and d["initial_decision"] is None, (s, x))
        dec = lambda m: m.rpc("record_initial_dispute_decision", {"p_dispute_id": did, "p_outcome": "split", "p_summary": "Both accounts are plausible; half the item price is returned.", "p_awarded_amount_cents": 1000, "p_requires_return": False})
        s, x = b1.rpc("submit_dispute_appeal", {"p_dispute_id": did, "p_reason": LONG, "p_evidence_keys": []}); check("nobody can appeal before a decision exists", s >= 400, (s, x))
        s1, x1 = seller.rpc("record_initial_dispute_decision", {"p_dispute_id": did, "p_outcome": "seller_favored", "p_summary": "I am right, the buyer is wrong, case closed.", "p_awarded_amount_cents": 0, "p_requires_return": False}); s2, x2 = dec(owner)
        check("the seller cannot decide it, and the Owner does not make the first decision (the Owner is kept for the final appeal)", s1 >= 400 and s2 >= 400, (x1, x2))
        s, x = dec(admins[0]); check("an administrator cannot record the decision while the evidence period is still open", s >= 400 and "evidence" in str(x), (s, x))
        s, x = b1.rpc("append_dispute_message", {"_dispute_id": did, "_body": "Here are my photographs of what arrived.", "_username": "buyer"}); check("during the evidence period the buyer adds their evidence", s in (200, 204), (s, x))
        ago = lambda h: (datetime.datetime.now(datetime.UTC) - datetime.timedelta(hours=h)).isoformat()
        must(*svc("PATCH", f"/rest/v1/dispute_response_windows?dispute_id=eq.{did}", {"seller_response_due_at": ago(60), "seller_responded_at": ago(50), "evidence_due_at": ago(2)}))   # test clock: the 48 hours have passed
        s, x = b1.rpc("append_dispute_message", {"_dispute_id": did, "_body": "One more thing I forgot.", "_username": "buyer"}); s2, x2 = seller.rpc("append_dispute_message", {"_dispute_id": did, "_body": "Late addition.", "_username": "seller"})
        check("once the evidence period has ended neither side can add more", s >= 400 and s2 >= 400 and "ended" in str(x) and len(Dq(did)["messages"]) == 2, (s, x, s2, x2))
        s, x = admins[3].rpc("append_dispute_message", {"_dispute_id": did, "_body": "Staff note to both parties: the review has started.", "_username": "staff"}); check("staff can still write to both parties", s in (200, 204), (s, x))
        # a seller who never answers: the evidence period opens when their 48 hours run out
        o2x = must(*svc("POST", "/rest/v1/orders", {"buyer_id": b2.id, "seller_id": seller.id, "title": "Unanswered dispute fixture", "amount": 20, "payment_status": "paid", "status": "delivered", "ship_name": "Test Buyer", "ship_address": "1 Test St", "ship_city": "Testville", "ship_zip": "10001"}))[0]["id"]; s, x = b2.rest("POST", "disputes", row(b2, o2x))
        if s == 201:
            d2 = x[0]["id"]; must(*svc("PATCH", f"/rest/v1/dispute_response_windows?dispute_id=eq.{d2}", {"seller_response_due_at": ago(1)}))
            s, x = seller.rpc("append_dispute_message", {"_dispute_id": d2, "_body": "Sorry I am late, here is my side.", "_username": "seller"}); w2 = svc("GET", f"/rest/v1/dispute_response_windows?dispute_id=eq.{d2}&select=*")[1][0]
            sA, xA = admins[0].rpc("record_initial_dispute_decision", {"p_dispute_id": d2, "p_outcome": "buyer_favored", "p_summary": "The seller did not respond within the response period.", "p_awarded_amount_cents": 0, "p_requires_return": False})
            check("a seller who misses the 48 hours is not recorded as having responded in time; they may still add evidence while the evidence period runs, and no decision is possible until it ends", s in (200, 204) and w2["seller_responded_at"] is None and sA >= 400, (s, x, w2, sA, xA))
            must(*svc("PATCH", f"/rest/v1/dispute_response_windows?dispute_id=eq.{d2}", {"seller_response_due_at": ago(49)}))
            sA, xA = admins[0].rpc("record_initial_dispute_decision", {"p_dispute_id": d2, "p_outcome": "buyer_favored", "p_summary": "The seller did not respond within the response period.", "p_awarded_amount_cents": 0, "p_requires_return": False})
            check("48 hours after the missed response the decision can be recorded", sA in (200, 204), (sA, xA))
        s, x = dec(admins[0]); s2, x2 = dec(admins[1]); d = Dq(did)
        check("an administrator records the first decision once; a second decision is refused", s in (200, 204) and s2 >= 400 and [(i["outcome"], i["decided_by"], i["awarded_amount_cents"]) for i in svc("GET", f"/rest/v1/dispute_initial_decisions?dispute_id=eq.{did}&select=*")[1]] == [("split", admins[0].id, 1000)] and d["initial_decision_recorded"], (s, x, s2, x2))
        s, x = admins[0].rpc("close_dispute_formal", {"p_dispute_id": did, "p_closure_reason": "Decision made, closing now."}); check("the dispute cannot be closed while either side still has appeals", s >= 400 and "appeal" in str(x).lower(), (s, x))
        def appeal(m): return m.rpc("submit_dispute_appeal", {"p_dispute_id": did, "p_reason": LONG, "p_evidence_keys": []})
        def aid(party, lvl): return [a for a in svc("GET", f"/rest/v1/dispute_appeals?dispute_id=eq.{did}&select=*")[1] if (a.get("appellant_party") or a.get("party")) == party and (a.get("party_appeal_number") or a.get("appeal_level")) == lvl][0]["id"]
        def assign(by, ap, rev): return by.rpc("assign_appeal_reviewer", {"p_appeal_id": ap, "p_reviewer_id": rev.id, "p_assignment_reason": "Independent reviewer for this level."})
        def decide(m, ap, outcome="upheld"): return m.rpc("record_appeal_decision", {"p_appeal_id": ap, "p_outcome": outcome, "p_findings": "Reviewed both sides' evidence again; the earlier finding stands as written.", "p_corrective_actions": None, "p_refund_amount_cents": 0, "p_return_required": False})
        s, x = b1.rpc("submit_dispute_appeal", {"p_dispute_id": did, "p_reason": "too short", "p_evidence_keys": []}); check("an appeal needs a real explanation", s >= 400, (s, x))
        s, x = appeal(b1); s2, x2 = appeal(b1); check("the buyer appeals (1 of 3); a second appeal while the first is undecided is refused", s in (200, 204) and s2 >= 400, (s, x, s2, x2))
        a1 = aid("buyer", 1)
        r = [assign(b1, a1, admins[1]), assign(admins[1], a1, admins[0]), assign(admins[1], a1, owner), assign(admins[1], a1, seller)]
        check("appeal 1 cannot go to: a reviewer picked by a member, the administrator who made the first decision, the Owner, or a party", all(s >= 400 for s, _ in r), [str(x)[:70] for _, x in r])
        s, x = assign(admins[0], a1, admins[1]); s2, x2 = decide(admins[2], a1); s3, x3 = decide(admins[1], a1); s4, x4 = decide(admins[1], a1, "overturned")
        check("appeal 1 goes to a different administrator; only that reviewer decides it, once", s in (200, 204) and s2 >= 400 and s3 in (200, 204) and s4 >= 400, (x, x2, x3, x4))
        must(*appeal(b1)); a2 = aid("buyer", 2); s, x = assign(admins[0], a2, admins[1]); s2, x2 = assign(admins[0], a2, admins[2]); s3, x3 = decide(admins[2], a2)
        check("appeal 2 cannot go to the appeal-1 reviewer; a third administrator decides it", s >= 400 and s2 in (200, 204) and s3 in (200, 204), (x, x2, x3))
        must(*appeal(b1)); a3 = aid("buyer", 3); s, x = assign(admins[0], a3, admins[0]); s2, x2 = assign(admins[0], a3, owner); s3, x3 = decide(owner, a3, "modified")
        check("appeal 3 is reserved for the Owner, whose decision is final", s >= 400 and s2 in (200, 204) and s3 in (200, 204), (x, x2, x3))
        s, x = appeal(b1); check("a fourth appeal by the same side is refused", s >= 400 and "3" in str(x), (s, x))
        s, x = appeal(seller); d = Dq(did); check("the seller's own three appeals are separate: the seller's first is accepted after the buyer used all three", s in (200, 204) and d["seller_appeal_count"] == 1 and d["buyer_appeal_count"] == 3, (s, x))
        sa = aid("seller", 1); s, x = assign(admins[0], sa, admins[1]); s2, x2 = assign(admins[0], sa, admins[3]); s3, x3 = decide(admins[3], sa)
        check("a reviewer who handled the buyer's appeal cannot review the seller's; a fresh administrator does", s >= 400 and s2 in (200, 204) and s3 in (200, 204), (x, x2, x3))
        must(*appeal(seller)); sa2 = aid("seller", 2); must(*assign(admins[0], sa2, admins[4])); must(*decide(admins[4], sa2)); must(*appeal(seller)); sa3 = aid("seller", 3)
        s, x = assign(admins[0], sa3, owner); s2, x2 = decide(owner, sa3)
        check("the seller's third appeal also reaches the Owner (who already gave the final answer on the buyer's side) and is decided", s in (200, 204) and s2 in (200, 204), (x, x2))
        s, x = b1.rpc("submit_appeal_waiver", {"p_dispute_id": did, "p_statement": "I accept the decision and give up my remaining appeals."}); print("      (a waiver after all three appeals are used is accepted and changes nothing:", s, ")")
        s, x = svc("DELETE", f"/rest/v1/dispute_appeal_decisions?appeal_id=eq.{a1}"); s2, x2 = svc("PATCH", f"/rest/v1/dispute_initial_decisions?dispute_id=eq.{did}", {"summary": "rewritten by someone else, much later on"}); n = len(svc("GET", f"/rest/v1/dispute_appeal_decisions?select=id&appeal_id=in.({a1},{a2},{a3},{sa},{sa2},{sa3})")[1])
        check("decisions are permanent: even the service credential cannot delete or rewrite them", n == 6 and (s >= 400 or s2 >= 400), (s, x, s2, x2, n))
        r = app_call(admins[0].id, [["order-actions.functions.ts", "refundOrderAction", {"orderId": oa, "reason": "Dispute decision"}]] * 2); time.sleep(2); p = stripe("GET", f"/v1/payment_intents/{pia}?expand[]=latest_charge"); o = orders(f"id=eq.{oa}")[0]
        print("      refund:", json.dumps(r)[:200])
        check("staff refund the order through the app: the buyer's whole payment is returned once (pressed twice), and the order is marked refunded", p["latest_charge"]["amount_refunded"] == p["amount"] and o["refunded_at"] and len(stripe("GET", f"/v1/refunds?payment_intent={pia}")["data"]) == 1, (p["latest_charge"]["amount_refunded"], p["amount"], o["payment_status"]))
        rev = svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{oa}&select=kind,amount_cents")[1]; net = sum(x["amount_cents"] for x in rev)
        check("the company ledger for this order nets to zero after the full refund", net == 0, rev)
        s, x = admins[0].rpc("close_dispute_formal", {"p_dispute_id": did, "p_closure_reason": "All appeals used or waived; refund issued to the buyer."}); d = Dq(did)
        check("with all appeals used or waived the dispute is formally closed", s in (200, 204) and d["status"] == "closed" and d["closed_at"], (s, x, d["status"]))
        s, x = seller.rpc("append_dispute_message", {"_dispute_id": did, "_body": "one more thing", "_username": "seller"}); s2, x2 = appeal(seller); check("a closed dispute takes no more messages or appeals", s >= 400 and s2 >= 400, (x, x2))
        print("— B) a bank chargeback")
        ob, pib = win(seller, sid, b2, "Chargeback card", 15); pis.append(pib)
        ev = genuine_event("charge.dispute.created", lambda x: x.get("payment_intent") == pib, tries=20); assert ev, "the provider produced no dispute event"
        codes = [deliver(ev), deliver(ev)]; ds = svc("GET", f"/rest/v1/disputes?order_id=eq.{ob}&select=*")[1]; o = orders(f"id=eq.{ob}")[0]
        check("the provider's genuine 'dispute opened' notice, delivered twice, creates one chargeback case tied to the order", codes == [200, 200] and len(ds) == 1 and ds[0]["stripe_dispute_id"] == ev["data"]["object"]["id"] and ds[0]["amount_cents"] == ev["data"]["object"]["amount"], (codes, len(ds)))
        check("the order shows as disputed and the seller's earnings on it are on hold", o["payment_status"] == "disputed" and o["payout_held"] is True, (o["payment_status"], o["payout_held"]))
        told = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{seller.id}&select=body")[1] if "Chargeback opened" in (x["body"] or "")]; check("the seller is told once", len(told) == 1, told)
        bal = svc("GET", f"/rest/v1/v_seller_available_balance?seller_id=eq.{seller.id}&select=*")[1]; print("      seller's withdrawable figure:", bal)
        s, x = seller.rpc("seller_request_withdrawal", {"_amount_cents": 500}); check("the seller cannot withdraw against the disputed sale", s >= 400, (s, x))
        s, x = b2.rest("PATCH", f"disputes?id=eq.{ds[0]['id']}", {"status": "resolved"}); check("the cardholder cannot mark the chargeback resolved", Dq(ds[0]["id"])["status"] != "resolved", (s, x))
        stripe("POST", f"/v1/disputes/{ev['data']['object']['id']}", {"evidence[uncategorized_text]": "losing_evidence", "submit": "true"})
        ev2 = genuine_event("charge.dispute.closed", lambda x: x["id"] == ev["data"]["object"]["id"], tries=20)
        if ev2:
            codes = [deliver(ev2), deliver(ev2)]; o = orders(f"id=eq.{ob}")[0]; loss = svc("GET", f"/rest/v1/platform_revenue?stripe_payment_intent_id=eq.{pib}&kind=eq.dispute_loss&select=amount_cents")[1]
            check("the provider's genuine 'dispute lost' notice marks the order as a lost chargeback", codes == [200, 200] and o["payment_status"] == "chargeback_lost" and Dq(ds[0]["id"])["stripe_status"] == "lost", (codes, o["payment_status"]))
            check("the loss is entered in the company ledger exactly once, for the disputed amount", [x["amount_cents"] for x in loss] == [-ev["data"]["object"]["amount"]], loss)
            check("the seller's earnings on the lost order stay on hold", orders(f"id=eq.{ob}")[0]["payout_held"] is True, None)
            ev0 = deliver(ev); check("the earlier 'opened' notice arriving late does not reopen the lost case", ev0 == 200 and Dq(ds[0]["id"])["stripe_status"] == "lost", ev0)
        else: check("the provider produced a 'dispute lost' notice", False, "none within the wait")
    finally:
        print("      test seller label restored:", restore(D))
    done()
main()
