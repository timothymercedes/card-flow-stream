#!/usr/bin/env python3
"""VIP weekly commission end to end on the draft's own data: Monday-Sunday Eastern week, 5% on the first $500 and 8% above,
$6,500 of verified delivered sales with only the disputed amount left out, review inside 14 days, staff approval with a
reason, a flat-5% credit recorded once, and the company revenue ledger. No payment provider is involved."""
import sys, os, json, uuid, datetime, zoneinfo
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def q(path): return svc("GET", "/rest/v1/" + path)[1]
ET = zoneinfo.ZoneInfo("America/New_York")
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("vps", run, SELLER); buyer = Member("vpb", run, ADDRESS); staff = Member("vpa", run, ADDRESS); other = Member("vpo", run, ADDRESS)
    must(*svc("POST", "/rest/v1/user_roles", {"user_id": staff.id, "role": "admin"}))
    now = datetime.datetime.now(ET); monday = (now - datetime.timedelta(days=now.weekday() + 14)).replace(hour=0, minute=0, second=0, microsecond=0)
    week = monday.astimezone(datetime.UTC).isoformat(); at = lambda d, h=12: (monday + datetime.timedelta(days=d, hours=h)).astimezone(datetime.UTC).isoformat()
    def sale(cents, day, delivered=True, sunday_late=False):
        oid = must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": seller.id, "buyer_id": buyer.id, "title": f"VIP {run}", "amount": cents / 100, "payment_status": "pending", "status": "pending", "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
        paid = (monday + datetime.timedelta(days=6, hours=23, minutes=59)).astimezone(datetime.UTC).isoformat() if sunday_late else at(day)
        s, r = svc("POST", "/rest/v1/rpc/allocate_seller_weekly_commission", {"_order_id": oid, "_seller_id": seller.id, "_sale_cents": cents, "_at": paid}); c = (r[0] if isinstance(r, list) else r)["commission_cents"]
        body = {"payment_status": "paid", "paid_at": paid, "commission_amount": c / 100, "seller_payout_amount": (cents - c) / 100}
        if delivered: body.update({"status": "delivered", "delivered_at": at(day + 3)})
        must(*svc("PATCH", f"/rest/v1/orders?id=eq.{oid}", body)); return oid, c
    refresh = lambda: must(*svc("POST", "/rest/v1/rpc/refresh_seller_vip_review", {"_seller_id": seller.id, "_week_start": week}))
    a, ca = sale(200000, 0); b, cb = sale(200000, 1); c, cc = sale(200000, 2); d, cd = sale(100000, 3)
    check("commission across the week: 5% on the first $500.00, 8% on every dollar above", (ca, cb, cc, cd) == (2500 + 12000, 16000, 16000, 8000), (ca, cb, cc, cd))
    nxt = must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": seller.id, "buyer_id": buyer.id, "title": f"VIP {run} next week", "amount": 100, "payment_status": "pending", "status": "pending", "ship_name": "T", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
    s, r = svc("POST", "/rest/v1/rpc/allocate_seller_weekly_commission", {"_order_id": nxt, "_seller_id": seller.id, "_sale_cents": 10000, "_at": at(7, 0)}); check("Monday 00:00 Eastern starts a new week: the first $100.00 is charged 5% again", (r[0] if isinstance(r, list) else r)["commission_cents"] == 500, r)
    must(*svc("POST", "/rest/v1/disputes", {"order_id": d, "reporter_id": buyer.id, "reporter_username": "buyer", "reported_user_id": seller.id, "reason": "item_not_as_described", "description": "journey", "lifecycle_status": "under_review"}))
    v = refresh(); print("      week:", {k: v[k] for k in ("total_paid_sales_cents", "verified_delivered_cents", "disputed_excluded_cents", "eligible_vip_sales_cents", "standard_commission_cents", "potential_vip_rebate_cents", "status", "week_start", "review_deadline")})
    check("$7,000.00 delivered with a $1,000.00 order in dispute: only the disputed amount is left out ($6,000.00 eligible), so no review yet", v["verified_delivered_cents"] == 700000 and v["disputed_excluded_cents"] == 100000 and v["eligible_vip_sales_cents"] == 600000 and v["status"] == "in_progress", v["status"])
    dl = datetime.datetime.fromisoformat(v["review_deadline"]); check("the review window closes 14 days after the week ends (Monday 00:00 Eastern)", (dl - datetime.datetime.fromisoformat(v["week_start"])).days == 21, v["review_deadline"])
    r = app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "approve", "reason": "journey early approval"}]])[0]; check("staff cannot approve a week below $6,500.00 eligible", "err" in r and not q(f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=id"), r)
    e, ce = sale(60000, 6, sunday_late=True); f, cf = sale(50000, 4, delivered=False)
    v = refresh(); charged = ca + cb + cc + cd + ce + cf; print("      week:", {k: v[k] for k in ("total_paid_sales_cents", "verified_delivered_cents", "pending_delivery_cents", "eligible_vip_sales_cents", "standard_commission_cents", "potential_vip_rebate_cents", "status")})
    check("a sale paid Sunday 23:59 Eastern counts in the same week; an undelivered sale does not count: $6,600.00 eligible, waiting for review", v["eligible_vip_sales_cents"] == 660000 and v["pending_delivery_cents"] == 50000 and v["status"] == "pending_review", v)
    check("the commission charged for the week matches the orders, and the possible credit is the commission charged on eligible delivered orders less a flat 5% of them", v["standard_commission_cents"] == charged and v["potential_vip_rebate_cents"] == (charged - cf - cd) - round(v["eligible_vip_sales_cents"] * 0.05), (charged, v["potential_vip_rebate_cents"]))
    s1, x1 = seller.rpc("decide_seller_vip_review", {"_review_id": v["id"], "_admin_id": seller.id, "_action": "approve", "_reason": "self approval"}); s2, x2 = seller.rpc("decide_seller_vip_review", {"_review_id": v["id"], "_admin_id": staff.id, "_action": "approve", "_reason": "posing as staff"})
    r = app_call(seller.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "approve", "reason": "self approval"}]])[0]
    check("a seller cannot approve their own week, directly or by naming a staff member", s1 >= 400 and s2 >= 400 and "err" in r and not q(f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=id"), (s1, s2, r))
    s, x = seller.rest("POST", "seller_commission_adjustments", {"seller_id": seller.id, "adjustment_type": "vip_credit", "amount_cents": 99999, "reason": "self"}); check("a seller cannot write a credit for themselves", s >= 400, (s, x))
    r = app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "approve", "reason": "ab"}]])[0]; check("approval needs a written reason", "err" in r, r)
    rr = app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "approve", "reason": "Journey: verified delivered sales reviewed"}]] * 2)
    adj = q(f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=id,adjustment_type,amount_cents,review_id,admin_user_id"); print("      credit:", adj)
    check("staff approve with a reason: one VIP credit for exactly the difference, recorded with who approved it; approving again adds nothing", "ok" in rr[0] and "err" in rr[1] and len(adj) == 1 and adj[0]["amount_cents"] == v["potential_vip_rebate_cents"] and adj[0]["admin_user_id"] == staff.id and adj[0]["adjustment_type"] == "vip_credit", (rr, adj))
    led = q(f"platform_revenue?stripe_event_id=eq.commission-adjustment:{adj[0]['id']}&select=kind,amount_cents,seller_id") if adj else []
    check("the company revenue ledger is lowered by the same cents, once", len(led) == 1 and led[0]["amount_cents"] == -adj[0]["amount_cents"] and led[0]["seller_id"] == seller.id, led)
    r = app_call(staff.id, [["vipReview.functions.ts", "adminDecideVipReview", {"reviewId": v["id"], "action": "reopen", "reason": "Journey: try to reopen"}]])[0]; check("an approved week cannot be reopened to earn a second credit", "err" in r and len(q(f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=id")) == 1, r)
    ev = q(f"seller_vip_review_events?review_id=eq.{v['id']}&select=action,actor_id,reason"); check("the decision is in the permanent review history", any(x["action"] == "approve" and x["actor_id"] == staff.id for x in ev), ev)
    s, mine = seller.rest("GET", f"seller_commission_adjustments?select=amount_cents"); s2, theirs = other.rest("GET", f"seller_commission_adjustments?seller_id=eq.{seller.id}&select=amount_cents"); s3, rv = other.rest("GET", f"seller_weekly_vip_reviews?seller_id=eq.{seller.id}&select=id")
    check("the seller sees their own credit; another member sees neither the credit nor the review", len(mine) == 1 and theirs == [] and rv == [], (mine, theirs, rv))
    s, x = seller.rest("PATCH", f"seller_commission_adjustments?id=eq.{adj[0]['id']}", {"amount_cents": 1}); s2, x2 = seller.rest("DELETE", f"seller_commission_adjustments?id=eq.{adj[0]['id']}"); check("the credit cannot be edited or removed by the seller", q(f"seller_commission_adjustments?id=eq.{adj[0]['id']}&select=amount_cents")[0]["amount_cents"] == adj[0]["amount_cents"], (s, s2))
    bal = q(f"v_seller_available_balance?seller_id=eq.{seller.id}&select=available_cents"); print("      seller's withdrawable balance view:", bal, "| orders' recorded earnings unchanged:", sum(round(float(o["seller_payout_amount"]) * 100) for o in q(f"orders?seller_id=eq.{seller.id}&payment_status=eq.paid&select=seller_payout_amount")))
    # a second seller whose week misses the 14-day window
    late = Member("vpl", run, SELLER); old = (monday - datetime.timedelta(days=21)); 
    oid = must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": late.id, "buyer_id": buyer.id, "title": f"VIP {run} late", "amount": 7000, "payment_status": "pending", "status": "pending", "ship_name": "T", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
    p = (old + datetime.timedelta(days=1)).astimezone(datetime.UTC).isoformat(); svc("POST", "/rest/v1/rpc/allocate_seller_weekly_commission", {"_order_id": oid, "_seller_id": late.id, "_sale_cents": 700000, "_at": p})
    must(*svc("PATCH", f"/rest/v1/orders?id=eq.{oid}", {"payment_status": "paid", "paid_at": p, "status": "delivered", "delivered_at": (old + datetime.timedelta(days=23)).astimezone(datetime.UTC).isoformat()}))
    lv = must(*svc("POST", "/rest/v1/rpc/refresh_seller_vip_review", {"_seller_id": late.id, "_week_start": old.astimezone(datetime.UTC).isoformat()}))
    check("sales delivered after the 14-day window do not qualify the week", lv["status"] == "not_qualified" and lv["eligible_vip_sales_cents"] == 0, (lv["status"], lv["eligible_vip_sales_cents"]))
    done()
main()
