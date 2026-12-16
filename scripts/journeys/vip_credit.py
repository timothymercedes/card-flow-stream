#!/usr/bin/env python3
"""An approved VIP credit becomes withdrawable: worked out on eligible delivered merchandise only, sent to the seller's
test payout account ONCE by a genuine test transfer from PullBid Live's own test balance, counted only after the provider
confirms, withdrawn after order earnings, reversible, and stopped for review when a refund arrives after approval.
Draft backend + the Owner's payment account in TEST mode only."""
import sys, os, json, uuid, datetime, zoneinfo, threading
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def q(path): return svc("GET", "/rest/v1/" + path)[1]
def rpc(fn, a): return svc("POST", "/rest/v1/rpc/" + fn, a)
ET = zoneinfo.ZoneInfo("America/New_York"); D = "/tmp/browser/vipcredit"; os.makedirs(D, exist_ok=True)
def week_of_sales(run, tag, buyer, monday, plan):
    seller = Member(tag, run, SELLER); at = lambda d, h=12: (monday + datetime.timedelta(days=d, hours=h)).astimezone(datetime.UTC).isoformat(); out = []
    for cents, day, delivered in plan:
        oid = must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": seller.id, "buyer_id": buyer.id, "title": f"VIPC {run}", "amount": cents / 100, "payment_status": "pending", "status": "pending", "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
        s, r = rpc("allocate_seller_weekly_commission", {"_order_id": oid, "_seller_id": seller.id, "_sale_cents": cents, "_at": at(day)}); c = (r[0] if isinstance(r, list) else r)["commission_cents"]
        body = {"payment_status": "paid", "paid_at": at(day), "commission_amount": c / 100, "seller_payout_amount": (cents - c) / 100}
        if delivered: body.update({"status": "delivered", "delivered_at": at(day + 3)})
        must(*svc("PATCH", f"/rest/v1/orders?id=eq.{oid}", body)); out.append((oid, cents, c))
    return seller, out
def main():
    run = uuid.uuid4().hex[:8]; buyer = Member("vcb", run, ADDRESS); staff = Member("vca", run, ADDRESS); other = Member("vcx", run, ADDRESS)
    must(*svc("POST", "/rest/v1/user_roles", {"user_id": staff.id, "role": "admin"}))
    class O: id = q("user_roles?role=eq.owner&select=user_id")[0]["user_id"]
    owner = O
    now = datetime.datetime.now(ET); monday = (now - datetime.timedelta(days=now.weekday() + 14)).replace(hour=0, minute=0, second=0, microsecond=0); week = monday.astimezone(datetime.UTC).isoformat()
    # $2,000 x3 delivered, $600 delivered, $1,000 delivered but in dispute, $500 not delivered
    seller, o = week_of_sales(run, "vcs", buyer, monday, [(200000, 0, True), (200000, 1, True), (200000, 2, True), (60000, 3, True), (100000, 4, True), (50000, 5, False)])
    must(*svc("POST", "/rest/v1/disputes", {"order_id": o[4][0], "reporter_id": buyer.id, "reporter_username": "buyer", "reported_user_id": seller.id, "reason": "item_not_as_described", "description": "journey", "lifecycle_status": "under_review"}))
    v = must(*rpc("refresh_seller_vip_review", {"_seller_id": seller.id, "_week_start": week}))
    elig = sum(x[1] for x in o[:4]); eligc = sum(x[2] for x in o[:4]); allc = sum(x[2] for x in o)
    print("      week:", {k: v[k] for k in ("total_paid_sales_cents", "eligible_vip_sales_cents", "standard_commission_cents", "potential_vip_rebate_cents", "status")})
    check(f"the credit covers eligible delivered merchandise only: commission charged on it (${eligc/100:.2f}) less a flat 5% of ${elig/100:.2f}", v["eligible_vip_sales_cents"] == elig and v["potential_vip_rebate_cents"] == eligc - round(elig * 0.05), v["potential_vip_rebate_cents"])
    check("the disputed and the undelivered order earn no credit (the earlier calculation would have given more)", v["potential_vip_rebate_cents"] < allc - round(v["total_paid_sales_cents"] * 0.05), (v["potential_vip_rebate_cents"], allc - round(v["total_paid_sales_cents"] * 0.05)))
    r = app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "approve", "reason": "Journey: verified delivered sales reviewed"}]])[0]
    adj = q(f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=id,amount_cents"); credit = adj[0]["amount_cents"]; aid = adj[0]["id"]
    check("staff approval records one credit for that amount", "ok" in r and len(adj) == 1 and credit == v["potential_vip_rebate_cents"], (r, adj))
    pct = must(*rpc("seller_release_pct", {"_seller": seller.id})) if svc("POST", "/rest/v1/rpc/seller_release_pct", {"_seller": seller.id})[0] == 200 else must(*rpc("seller_release_pct", {"_seller_id": seller.id}))
    s, x = rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": 100, "_key": f"vc-{run}-early"})
    check("before the credit is sent it cannot be withdrawn", s >= 400 and must(*rpc("seller_credit_available_cents", {"_seller": seller.id})) == 0, (s, x))
    acct = test_seller_account(seller.id, D)
    # The withdrawal rule asks for a verified payout identity on record (fixture row, as the withdrawal checks use).
    must(*svc("POST", "/rest/v1/stripe_accounts", {"seller_id": seller.id, "stripe_account_id": f"acct_fixture_{run}", "charges_enabled": True, "payouts_enabled": True, "details_submitted": True}))
    try:
        r = app_call(staff.id, [["vipReview.functions.ts", "ownerSendCommissionCredit", {"adjustmentId": aid}]])[0]; r2 = app_call(seller.id, [["vipReview.functions.ts", "ownerSendCommissionCredit", {"adjustmentId": aid}]])[0]
        s3, x3 = seller.rpc("credit_fund_begin", {"_adjustment": aid, "_environment": "test", "_account": acct, "_worker": "seller"}); s4, x4 = seller.rest("POST", "seller_credit_funds", {"adjustment_id": aid, "seller_id": seller.id, "amount_cents": credit, "environment": "test", "provider_account_id": acct, "idempotency_key": "x" + run, "state": "funded", "transfer_id": "tr_fake" + run})
        check("an administrator, the seller and a direct write cannot send or fake a credit; only the Owner can", "err" in r and "err" in r2 and s3 >= 400 and s4 >= 400 and not q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=id"), (r, r2, s3, s4))
        before = stripe("GET", "/v1/balance")["available"][0]["amount"]
        outs = []; ths = [threading.Thread(target=lambda: outs.append(rpc("credit_fund_begin", {"_adjustment": aid, "_environment": "test", "_account": "acct_wrong" + run, "_worker": "journey"}))) for _ in range(1)]
        [t.start() for t in ths]; [t.join() for t in ths]
        check("a payout account that is not the seller's own is refused before anything is sent", outs[0][0] >= 400 and not q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=id"), outs)
        rr = app_call(owner.id, [["vipReview.functions.ts", "ownerSendCommissionCredit", {"adjustmentId": aid}]] * 3)
        fund = q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=*")[0]; trs = stripe("GET", f"/v1/transfers?transfer_group=seller-credit:{aid}&limit=10")["data"]
        print("      send x3:", rr, "| transfers at the provider:", [(t["id"][:10], t["amount"], t["destination"] == acct) for t in trs])
        check(f"the Owner sends it: ONE genuine test transfer of ${credit/100:.2f} to the seller's own payout account; sending again twice returns the same transfer", all("ok" in x and x["ok"]["outcome"] == "funded" for x in rr) and len(trs) == 1 and trs[0]["amount"] == credit and trs[0]["destination"] == acct and fund["state"] == "funded" and fund["transfer_id"] == trs[0]["id"], (rr, fund))
        check("it came from PullBid Live's own balance (source: the platform account, no customer payment or other seller)", trs[0].get("source_transaction") is None and stripe("GET", "/v1/balance")["available"][0]["amount"] == before - credit, (trs[0].get("source_transaction"), before))
        s, x = rpc("credit_fund_confirm", {"_adjustment": aid, "_transfer_id": "tr_other" + run, "_amount_cents": credit, "_account": acct, "_livemode": False})
        check("a second transfer cannot be recorded against the same credit", s >= 400 and q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=transfer_id")[0]["transfer_id"] == trs[0]["id"], (s, x))
        avail = must(*rpc("seller_credit_available_cents", {"_seller": seller.id})); want = credit * pct // 100
        check(f"withdrawable follows the seller's release percentage ({pct}%): ${want/100:.2f} of the credit", avail == want, (avail, want, pct))
        s, x = rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": want + 1, "_key": f"vc-{run}-over"}); check("one cent more than that is refused", s >= 400, (s, x))
        outs = []; ths = [threading.Thread(target=lambda i=i: outs.append(rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": want, "_key": f"vc-{run}-w{i}"}))) for i in range(6)]
        [t.start() for t in ths]; [t.join() for t in ths]; ok = [b for s, b in outs if s == 200]
        check("six withdrawal requests for the whole credit at once: exactly one is accepted", len(ok) == 1, [s for s, b in outs]); wid = ok[0]["id"] if ok else None
        # GENUINE test-mode bank payout on the seller's own test payout account, for exactly the withdrawn amount.
        import urllib.request, urllib.parse, fixtures
        def on_account(method, path, data=None):
            req = urllib.request.Request("https://api.stripe.com" + path, method=method, headers={"Authorization": "Bearer " + fixtures.K, "Stripe-Account": acct, "Idempotency-Key": f"vc-po-{run}"} if method == "POST" else {"Authorization": "Bearer " + fixtures.K, "Stripe-Account": acct}, data=None if data is None else urllib.parse.urlencode(data).encode())
            try:
                with urllib.request.urlopen(req, timeout=40) as r_: o_ = json.load(r_)
            except urllib.error.HTTPError as e_: o_ = json.load(e_)
            assert o_.get("livemode") is not True; return o_
        po = on_account("POST", "/v1/payouts", {"amount": want, "currency": "usd", "metadata[kind]": "seller_withdrawal_test", "metadata[withdrawal_id]": wid or ""}); print("      bank payout at the provider:", json.dumps({k: po.get(k) for k in ("id", "amount", "status", "livemode", "destination", "error")})[:300])
        seen = on_account("GET", f"/v1/payouts/{po.get('id')}") if po.get("id") else {}
        check("a GENUINE test-mode bank payout for exactly the withdrawn credit is created on the seller's own test account and can be read back at the provider", po.get("object") == "payout" and po["amount"] == want and po["livemode"] is False and seen.get("id") == po["id"] and seen.get("status") in ("pending", "in_transit", "paid"), po)
        s, x = rpc("complete_payout", {"_id": wid, "_transfer_id": po.get("id") or ("po_journeysim" + run)}); f2 = q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=paid_out_cents")[0]
        ev = q(f"payout_ledger_events?seller_id=eq.{seller.id}&event=eq.payout_allocated&select=amount_cents,order_id,details")
        check("completing it with that provider payout id marks that part of the credit withdrawn, with a history entry naming the credit", s == 200 and f2["paid_out_cents"] == want and any(e["order_id"] is None and e["details"].get("credit_fund_id") == fund["id"] and e["amount_cents"] == want for e in ev), (s, x, f2, ev))
        # GENUINE test-mode bank payout on the seller's own test payout account, for exactly the withdrawn amount.
        import urllib.request, urllib.parse, fixtures
        def on_account(method, path, data=None):
            req = urllib.request.Request("https://api.stripe.com" + path, method=method, headers={"Authorization": "Bearer " + fixtures.K, "Stripe-Account": acct, "Idempotency-Key": f"vc-po-{run}"} if method == "POST" else {"Authorization": "Bearer " + fixtures.K, "Stripe-Account": acct}, data=None if data is None else urllib.parse.urlencode(data).encode())
            try:
                with urllib.request.urlopen(req, timeout=40) as r_: o_ = json.load(r_)
            except urllib.error.HTTPError as e_: o_ = json.load(e_)
            assert o_.get("livemode") is not True; return o_
        po = on_account("POST", "/v1/payouts", {"amount": want, "currency": "usd", "metadata[kind]": "seller_withdrawal_test", "metadata[withdrawal_id]": wid or ""}); print("      bank payout at the provider:", json.dumps({k: po.get(k) for k in ("id", "amount", "status", "livemode", "destination", "error")})[:300])
        seen = on_account("GET", f"/v1/payouts/{po.get('id')}") if po.get("id") else {}
        check("a GENUINE test-mode bank payout for exactly the withdrawn credit is created on the seller's own test account and can be read back at the provider", po.get("object") == "payout" and po["amount"] == want and po["livemode"] is False and seen.get("id") == po["id"] and seen.get("status") in ("pending", "in_transit", "paid"), po)
        s, x = rpc("complete_payout", {"_id": wid, "_transfer_id": po.get("id") or ("po_journeysim" + run)}); check("completing again changes nothing", q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=paid_out_cents")[0]["paid_out_cents"] == want and must(*rpc("seller_credit_available_cents", {"_seller": seller.id})) == 0, (s, x))
        s, x = rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": 1, "_key": f"vc-{run}-again"}); check("nothing more can be withdrawn from it", s >= 400, (s, x))
        s, x = rpc("reverse_completed_payout", {"_id": wid, "_reason": "Journey: bank returned the payout"}); s2, x2 = rpc("reverse_completed_payout", {"_id": wid, "_reason": "Journey: bank returned the payout"})
        check("a returned bank payout puts the amount back on the credit, once", s == 200 and s2 == 200 and q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=paid_out_cents")[0]["paid_out_cents"] == 0 and must(*rpc("seller_credit_available_cents", {"_seller": seller.id})) == want, (s, x))
        # take-back by the Owner: provider first
        r = app_call(owner.id, [["vipReview.functions.ts", "ownerTakeBackCommissionCredit", {"adjustmentId": aid, "amountCents": credit + 1, "reason": "Journey: too much"}]])[0]
        check("more than the credit cannot be taken back, and the provider is not asked", "ok" in r and r["ok"]["ok"] is False and stripe("GET", f"/v1/transfers/{trs[0]['id']}")["amount_reversed"] == 0, r)
        part = 1000; r = app_call(owner.id, [["vipReview.functions.ts", "ownerTakeBackCommissionCredit", {"adjustmentId": aid, "amountCents": part, "reason": "Journey: order refunded after the credit"}]] * 2)
        t = stripe("GET", f"/v1/transfers/{trs[0]['id']}"); f3 = q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=reversed_cents,state")[0]
        check("the Owner takes back $10.00 after a refund: one genuine provider reversal, recorded once even when pressed twice", t["amount_reversed"] == part and f3["reversed_cents"] == part, (r, t["amount_reversed"], f3))
        check("the seller's withdrawable credit falls by the same amount", must(*rpc("seller_credit_available_cents", {"_seller": seller.id})) == max(0, want - part), must(*rpc("seller_credit_available_cents", {"_seller": seller.id})))
        s, x = seller.rest("PATCH", f"seller_credit_funds?adjustment_id=eq.{aid}", {"paid_out_cents": 0, "state": "funded", "reversed_cents": 0}); s2, mine = seller.rest("GET", "seller_credit_funds?select=amount_cents,state"); s3, theirs = other.rest("GET", f"seller_credit_funds?seller_id=eq.{seller.id}&select=id"); s4, hist = seller.rest("GET", "seller_credit_fund_events?select=id")
        check("the seller sees their own credit but cannot edit it; another member sees nothing; the history is staff-only", q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=reversed_cents")[0]["reversed_cents"] == part and len(mine) == 1 and theirs == [] and hist == [], (s, mine, theirs, hist))
        s, x = svc("DELETE", f"/rest/v1/seller_credit_funds?adjustment_id=eq.{aid}"); s2, x2 = svc("PATCH", f"/rest/v1/seller_credit_funds?adjustment_id=eq.{aid}", {"amount_cents": 1}); s3, x3 = svc("DELETE", f"/rest/v1/seller_credit_fund_events?adjustment_id=eq.{aid}")
        check("the record and its history cannot be removed or re-priced, even by the server", s >= 400 and s2 >= 400 and s3 >= 400, (s, s2, s3))
        # order earnings are used before the credit
        oid = must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": seller.id, "buyer_id": buyer.id, "title": f"VIPC {run} earn", "amount": 100, "payment_status": "paid", "status": "delivered", "seller_payout_amount": 95, "commission_amount": 5, "ship_name": "T", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
        past = (datetime.datetime.now(datetime.UTC) - datetime.timedelta(hours=6)).isoformat(); svc("PATCH", f"/rest/v1/orders?id=eq.{oid}", {"carrier_delivered_at": past, "payout_eligible_at": past, "delivered_at": past})
        ob = q(f"v_seller_available_balance?seller_id=eq.{seller.id}&select=available_cents"); from_orders = ob[0]["available_cents"] if ob else 0; cr = must(*rpc("seller_credit_available_cents", {"_seller": seller.id}))
        if from_orders > 0 and cr > 0:
            amt = from_orders + min(cr, 300); w = must(*rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": amt, "_key": f"vc-{run}-mix"})); must(*rpc("complete_payout", {"_id": w["id"], "_transfer_id": "po_journeymix" + run}))
            paid = q(f"orders?id=eq.{oid}&select=payout_paid_amount_cents")[0]["payout_paid_amount_cents"]; cr2 = must(*rpc("seller_credit_available_cents", {"_seller": seller.id}))
            check(f"a withdrawal of order earnings plus part of the credit uses the order earnings first (${from_orders/100:.2f}) and the credit for the rest", paid == from_orders and cr - cr2 == amt - from_orders, (paid, cr, cr2))
            must(*rpc("reverse_completed_payout", {"_id": w["id"], "_reason": "Journey: returned"})); check("reversing it returns each part to where it came from", q(f"orders?id=eq.{oid}&select=payout_paid_amount_cents")[0]["payout_paid_amount_cents"] == 0 and must(*rpc("seller_credit_available_cents", {"_seller": seller.id})) == cr, None)
        else: check("order earnings available for the mixed withdrawal check", False, (ob, cr))
        print("— a refund after the credit was sent")
        f0 = q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=*")[0]; due0 = must(*rpc("vip_credit_due_now", {"_review": v["id"]}))
        must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o[0][0]}", {"refunded_at": datetime.datetime.now(datetime.UTC).isoformat()})); due1 = must(*rpc("vip_credit_due_now", {"_review": v["id"]}))
        want_back = max(0, min((credit - f0["reversed_cents"]) - due1, credit - f0["paid_out_cents"] - f0["reversed_cents"]))
        c1 = cron("/api/public/hooks/financial-reconciliation"); c2 = cron("/api/public/hooks/financial-reconciliation")
        f1 = q(f"seller_credit_funds?adjustment_id=eq.{aid}&select=*")[0]; t = stripe("GET", f"/v1/transfers/{trs[0]['id']}"); evs = q(f"seller_credit_fund_events?adjustment_id=eq.{aid}&event=eq.reversed&select=amount_cents,details")
        print("      credit", credit, "| week earned before", due0, "after the refund", due1, "| taken back automatically", f1["reversed_cents"] - f0["reversed_cents"], "| nightly check:", (c1[1] or {}).get("credits"), (c2[1] or {}).get("credits"))
        check(f"a refund after the credit was sent lowers what the week earns, and the nightly check takes back exactly the excess still unwithdrawn (${want_back/100:.2f}) by one genuine provider reversal", due1 < due0 and want_back > 0 and c1[0] == 200 and f1["reversed_cents"] - f0["reversed_cents"] == want_back and t["amount_reversed"] == f1["reversed_cents"] and any("Automatic" in (e["details"] or {}).get("reason", "") for e in evs), (due0, due1, want_back, f1["reversed_cents"], t["amount_reversed"]))
        check("running the nightly check again takes nothing more", c2[0] == 200 and ((c2[1] or {}).get("credits") or {}).get("takenBackCents") == 0 and stripe("GET", f"/v1/transfers/{trs[0]['id']}")["amount_reversed"] == f1["reversed_cents"], c2)
        check("what the seller keeps now equals what the week earns", credit - f1["reversed_cents"] == due1 or f1["paid_out_cents"] > 0, (credit - f1["reversed_cents"], due1))
        must(*svc("POST", "/rest/v1/account_holds", {"user_id": seller.id, "status": "active", "reason": "journey hold"}))
        s, x = rpc("seller_request_withdrawal", {"_seller": seller.id, "_amount_cents": 100, "_key": f"vc-{run}-held"}); check("an account hold pauses withdrawal of a credit like any other earnings", s >= 400 and "hold" in json.dumps(x), (s, x))
    finally:
        # housekeeping: return the rest of the test transfer to the test balance so the run can be repeated
        for t in stripe("GET", f"/v1/transfers?transfer_group=seller-credit:{aid}&limit=5")["data"]:
            if t["amount"] - t["amount_reversed"] > 0: stripe("POST", f"/v1/transfers/{t['id']}/reversals", {"amount": t["amount"] - t["amount_reversed"]})
        print("      test seller label restored:", restore(D))
    # A refund after approval, before sending: nothing is sent
    s2, o2 = week_of_sales(run, "vct", buyer, monday, [(250000, 0, True), (250000, 1, True), (250000, 2, True)])
    v2 = must(*rpc("refresh_seller_vip_review", {"_seller_id": s2.id, "_week_start": week})); app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v2["id"], "action": "approve", "reason": "Journey: second seller"}]])
    a2 = q(f"seller_commission_adjustments?seller_id=eq.{s2.id}&select=id,amount_cents")[0]
    must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o2[2][0]}", {"refunded_at": datetime.datetime.now(datetime.UTC).isoformat()}))
    acct2 = test_seller_account(s2.id, D)
    try:
        r = app_call(owner.id, [["vipReview.functions.ts", "ownerSendCommissionCredit", {"adjustmentId": a2["id"]}]])[0]; trs2 = stripe("GET", f"/v1/transfers?transfer_group=seller-credit:{a2['id']}&limit=5")["data"]
        ev = q(f"seller_credit_fund_events?adjustment_id=eq.{a2['id']}&select=event,details")
        check("an order refunded after approval: the credit on record is now more than the week earns, so nothing is sent and it waits for staff review", "ok" in r and r["ok"]["outcome"] == "review" and trs2 == [] and any(e["event"] == "review_needed" for e in ev), (r, trs2, ev))
    finally:
        print("      test seller label restored:", restore(D))
    done()
main()
