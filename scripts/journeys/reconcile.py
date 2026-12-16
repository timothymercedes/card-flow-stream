#!/usr/bin/env python3
"""Money checks on the draft's own data after the test journeys: weekly commission tiers, release of unpaid allocations, the
nightly reconciliation, and the card processor's ACTUAL fee against the app's estimate for today's test payments. Read-only at
the payment provider (TEST mode); draft backend only."""
import sys, os, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def q(path): return svc("GET", "/rest/v1/" + path)[1]
def alloc(order, seller, cents):
    s, r = svc("POST", "/rest/v1/rpc/allocate_seller_weekly_commission", {"_order_id": order, "_seller_id": seller, "_sale_cents": cents})
    row = r[0] if isinstance(r, list) and r else r; return s, (row or {}).get("commission_cents") if isinstance(row, dict) else row
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("cms", run, SELLER); buyer = Member("cmb", run, ADDRESS)
    # real unpaid orders: an allocation for an order that does not exist is released at once, by design
    mk = lambda cents: must(*svc("POST", "/rest/v1/orders?select=id", {"seller_id": seller.id, "buyer_id": buyer.id, "title": f"CM {run}", "amount": cents / 100, "payment_status": "pending", "status": "pending", "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_zip": "10007", "ship_state": "NY"}))[0]["id"]
    o = [mk(30000), mk(30000), mk(10000), mk(10000), str(uuid.uuid4())]
    ghost = str(uuid.uuid4()); alloc(ghost, seller.id, 40000)
    s, c1 = alloc(o[0], seller.id, 30000); check("an allocation for an order that does not exist holds no place in the week; the first real $300.00 is charged 5% ($15.00)", c1 == 1500, (s, c1))
    s, c2 = alloc(o[1], seller.id, 30000); check("the next $300.00 crosses $500: $200 at 5% + $100 at 8% = $18.00", c2 == 1800, (s, c2))
    s, c2b = alloc(o[1], seller.id, 30000); check("asking again for the same order gives the same commission and counts nothing twice", c2b == 1800, (s, c2b))
    s, c3 = alloc(o[2], seller.id, 10000); check("above $500 every further dollar is charged 8% ($8.00 on $100.00)", c3 == 800, (s, c3))
    s, r = svc("POST", "/rest/v1/rpc/release_commission_allocation", {"_order_id": o[1]}); s2, r2 = svc("POST", "/rest/v1/rpc/release_commission_allocation", {"_order_id": o[1]})
    s, c4 = alloc(o[3], seller.id, 10000); check("releasing an unpaid order's allocation (twice) gives its place back once: the next $100.00 is charged 5% again", c4 == 500, (s, s2, c4))
    s, x = seller.rpc("allocate_seller_weekly_commission", {"_order_id": o[4], "_seller_id": seller.id, "_sale_cents": 1}); s2, x2 = seller.rpc("release_commission_allocation", {"_order_id": o[0]})
    check("a member cannot allocate or release commission themselves", s >= 400 and s2 >= 400, (s, s2))
    # nightly reconciliation on everything the journeys created
    s, r = svc("POST", "/rest/v1/rpc/run_financial_reconciliation", {}); row = r[0] if isinstance(r, list) and r else r
    print("      nightly check:", row)
    # Known fixtures: the VIP journey marks orders paid directly (no payment), and pickups paid before the commission record existed.
    fx = {x["id"] for x in q("orders?title=like.VIP*&select=id")} | {x["order_id"] for x in q("pickup_checkouts?status=eq.paid&paid_at=lt.2026-12-12T15:00:00Z&select=order_id")}
    pk_new = [x["order_id"] for x in q("pickup_checkouts?status=eq.paid&paid_at=gte.2026-12-12T15:00:00Z&select=order_id")]
    mc = [a["order_id"] for a in q("financial_integrity_alerts?kind=eq.missing_commission_ledger&resolved_at=is.null&select=order_id") if a["order_id"] not in fx]
    check("Local Pickup payments made since the repair are no longer flagged by the nightly check", pk_new and not any(o in mc for o in pk_new), pk_new[:3])
    check("the nightly check runs over today's orders: no shipping-margin gap and no payout difference (seller-paid processing now counted)", s < 300 and isinstance(row, dict) and row.get("scanned_orders", 0) > 0 and not row.get("missing_shipping_margin") and not row.get("payout_drift"), (s, row))
    check("the nightly check finds every paid order's commission in the Owner ledger (only directly-marked test fixtures are missing)", mc == [], mc[:3])
    s, r = svc("POST", "/rest/v1/rpc/run_platform_reconciliation", {}); print("      platform reconciliation:", json.dumps(r)[:600]); check("the platform reconciliation runs", s < 300, (s, r))
    # tax apart: tax rows never inside commission/earnings
    paid = q("orders?payment_status=in.(paid,refunded)&stripe_payment_intent_id=not.is.null&select=id,amount,tax_cents,commission_amount,seller_payout_amount,final_charged_total_cents,buyer_processing_fee_cents,seller_processing_fee_cents,processing_fee_cents,stripe_payment_intent_id,company_retail,shipping_amount&order=created_at.desc&limit=60")
    over = [p["id"] for p in paid if round(float(p["commission_amount"] or 0) * 100) + round(float(p["seller_payout_amount"] or 0) * 100) > round(float(p["amount"] or 0) * 100)]
    check("on every paid test order commission + seller earnings never exceed the item and shipping amount (tax is never inside either)", over == [], over[:3])
    led = {r["order_id"]: r["amount_cents"] for r in q("platform_revenue?kind=eq.sales_tax_collected&select=order_id,amount_cents")}
    mism = [(p["id"], p["tax_cents"], led.get(p["id"])) for p in paid if (p["tax_cents"] or 0) > 0 and p["id"] in led and led[p["id"]] != p["tax_cents"]]
    check("the tax held apart in the Owner ledger equals the tax recorded on the order", mism == [], mism[:3])
    # actual processor fee vs estimate, per payment
    by = {}; fixtures = {x["stripe_payment_intent_id"] for x in q("orders?title=like.RS*&stripe_payment_intent_id=not.is.null&select=stripe_payment_intent_id")} | {x["stripe_payment_intent_id"] for x in q("orders?title=like.LO*&created_at=lt.2026-12-12T14:50:00Z&stripe_payment_intent_id=not.is.null&select=stripe_payment_intent_id")}   # + live offers accepted before today's repair (item-only charge, no recorded total)   # refund-test fixtures carry deliberately wrong totals
    for p in paid:
        if p["stripe_payment_intent_id"] not in fixtures: by.setdefault(p["stripe_payment_intent_id"], []).append(p)
    rows = []; unknown = 0
    for pi_id, os_ in list(by.items())[:25]:
        pi = stripe("GET", f"/v1/payment_intents/{pi_id}?expand[]=latest_charge.balance_transaction")
        bt = ((pi.get("latest_charge") or {}).get("balance_transaction") or {}) if isinstance(pi.get("latest_charge"), dict) else {}
        if not isinstance(bt, dict) or bt.get("fee") is None: unknown += 1; continue
        est = sum((x["processing_fee_cents"] or 0) or ((x["buyer_processing_fee_cents"] or 0) + (x["seller_processing_fee_cents"] or 0)) for x in os_)
        rows.append((pi.get("amount_received"), bt["fee"], est, est - bt["fee"], sum(x["final_charged_total_cents"] or 0 for x in os_)))
    print("      payments compared:", len(rows), "| not found in this test account:", unknown)
    for a in rows[:25]: print(f"        charged ${a[0]/100:.2f}  actual fee ${a[1]/100:.2f}  app estimate ${a[2]/100:.2f}  difference {a[3]:+d}c  recorded total ${a[4]/100:.2f}")
    check("every compared payment charged exactly the total recorded on its orders", all(a[0] == a[4] for a in rows) and rows, [a for a in rows if a[0] != a[4]][:3])
    short = [a for a in rows if a[2] and a[3] < -1]
    print("      estimate more than one cent below the actual fee on", len(short), "payment(s):", [(f"${a[0]/100:.2f}", f"{a[3]:+d}c") for a in short][:6])
    json.dump(rows, open("/tmp/browser/fee_compare.json", "w"))
    done()
main()
