#!/usr/bin/env python3
"""PB Hub (PB Store) = company-owned retail. PullBid Live is the merchant: the staff member who posts a product needs no payout
account, receives no transfer, commission or earnings. Draft backend, TEST mode only.
  phase1            members, posting/editing permissions, fixed-price rules, the buyer's order, mixed checkout refused
  phase2 <session>  settle with the provider's GENUINE event; money, ledger and stock
  phase3            refund through the app; ledger and stock afterwards"""
import sys, os, json, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
D = "/tmp/browser/hubj"; PHOTOS = ["https://images.pokemontcg.io/base1/4.png", "https://images.pokemontcg.io/base1/4_hires.png"]
def product(run, name, price=25): return {"title": f"JR {run} {name}", "description": "Factory sealed booster box for the launch test.", "category": "pokemon", "condition": "NM", "price": price, "quantity": 2, "shippingPrice": 6, "photos": PHOTOS}
def L(i): return svc("GET", f"/rest/v1/listings?id=eq.{i}&select=*")[1][0]
def O(i): return svc("GET", f"/rest/v1/orders?id=eq.{i}&select=*")[1][0]
def ledger(order): return sorted((r["kind"], r["amount_cents"], r["seller_id"]) for r in svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{order}&select=kind,amount_cents,seller_id")[1])
def buy(h, uid, l, amount, ship, qty=1):
    return http("POST", URL + "/rest/v1/orders?select=id,payment_status,amount", {"listing_id": l["id"], "buyer_id": uid, "seller_id": l["seller_id"], "title": l["title"], "amount": amount, "shipping_amount": ship, "quantity": qty, "item_image_url": l["image_url"], "status": "pending", "payment_status": "awaiting_payment",
        "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"}, h)
def phase1():
    run = uuid.uuid4().hex[:8]; staff = Member("staff", run, ADDRESS); mod = Member("mod", run, ADDRESS); buyer = Member("buyer", run, ADDRESS); rival = Member("rival", run, ADDRESS)
    class owner: id = svc("GET", "/rest/v1/user_roles?role=eq.owner&select=user_id")[1][0]["user_id"]  # this draft's one Owner account
    for m, role in ((staff, "admin"), (mod, "moderator")): must(*svc("POST", "/rest/v1/user_roles", {"user_id": m.id, "role": role}))
    accts = svc("GET", f"/rest/v1/stripe_accounts?seller_id=eq.{staff.id}&select=seller_id")[1] + svc("GET", f"/rest/v1/stripe_test_accounts?seller_id=eq.{staff.id}&select=seller_id")[1]
    check("the staff member has no payout account of any kind, real or test", accts == [], accts)
    s, b = rival.rest("POST", "listings", {"seller_id": rival.id, "title": "fake hub item", "channel": "pb_store", "price": 5, "listing_type": "buy_now", "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}})
    check("an ordinary member cannot put a product into PB Hub directly", s >= 400, (s, b))
    make = lambda p: ["pbStore.functions.ts", "createPbStoreProduct", p]
    r = app_call(rival.id, [make(product(run, "member try"))])[0]; check("…nor through the app", "err" in r, r)
    r = app_call(mod.id, [make(product(run, "moderator try"))])[0]; check("a moderator cannot post to PB Hub", "err" in r, r)
    r = app_call(staff.id, [make(product(run, "sealed booster box"))])[0]; pid = (r.get("ok") or {}).get("id"); check("an administrator posts a PB Hub product", bool(pid), r)
    r = app_call(owner.id, [make(product(run, "owner single", 40))])[0]; oid = (r.get("ok") or {}).get("id"); check("the Owner posts a PB Hub product", bool(oid), r)
    edit = lambda i, p: ["pbStore.functions.ts", "updatePbStoreProduct", {"id": i, "product": p}]
    r = app_call(rival.id, [edit(pid, product(run, "hijacked", 1))])[0]; check("a shopper cannot edit a PB Hub product through the app", "err" in r and float(L(pid)["price"]) == 25, r)
    s, b = rival.rest("PATCH", f"listings?id=eq.{pid}", {"price": 1}); check("…or directly", float(L(pid)["price"]) == 25, (s, b))
    r = app_call(mod.id, [edit(pid, product(run, "hijacked", 1))])[0]; check("a moderator cannot edit it", "err" in r and float(L(pid)["price"]) == 25, r)
    r = app_call(staff.id, [edit(pid, {**product(run, "sealed booster box"), "description": "Factory sealed booster box, 36 packs."})])[0]; check("the posting administrator edits their product", "ok" in r and "36 packs" in L(pid)["description"], r)
    l = L(pid)
    check("it is a fixed-price PB Hub item: no auction, offers or trades", l["channel"] == "pb_store" and not l["is_auction"] and not l["accepts_offers"] and not l["accepts_trades"] and float(l["price"]) == 25, {k: l[k] for k in ("channel", "is_auction", "accepts_offers", "price")})
    s, b = rival.rpc("place_listing_bid", {"_listing_id": pid, "_amount": 30}); check("bids are refused on PB Hub", s >= 400, (s, b))
    s, b = rival.rest("POST", "offers", {"listing_id": pid, "buyer_id": rival.id, "buyer_username": "x", "seller_id": l["seller_id"], "amount": 10, "expires_at": (datetime.datetime.now(datetime.UTC) + datetime.timedelta(hours=2)).isoformat()}); check("offers are refused on PB Hub", s >= 400, (s, b))
    s, b = staff.rest("PATCH", f"listings?id=eq.{pid}", {"is_auction": True, "listing_type": "auction", "accepts_offers": True}); x = L(pid); check("even staff cannot turn a PB Hub item into an auction or offer listing", not x["is_auction"] and not x["accepts_offers"], (s, b))
    s, b = buy(buyer.h, buyer.id, l, 5, 0); check("a buyer cannot order it below its price", s >= 400, (s, b))
    s, b = buy(buyer.h, buyer.id, l, 56, 6, 2); check("the buyer orders both units ($25 × 2 + $6 shipping)", s == 201, (s, b)); order = b[0]["id"]
    check("the order is stamped company retail by the server", O(order)["company_retail"] is True, O(order)["company_retail"])
    s, b = buyer.rest("PATCH", f"orders?id=eq.{order}", {"company_retail": False}); check("the buyer cannot remove that stamp", O(order)["company_retail"] is True, (s, b))
    # the same staff member's OWN Marketplace item must never be paid together with company retail
    s, own = svc("POST", "/rest/v1/listings", {"seller_id": staff.id, "title": f"JR {run} staff's own card", "channel": "marketplace", "price": 9, "buy_now_price": 9, "listing_type": "buy_now", "quantity": 1, "shipping_price": 4, "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "category": "pokemon"})
    if s == 201:
        s, b = buy(buyer.h, buyer.id, own[0], 13, 4); mixed = b[0]["id"] if s == 201 else None
        check("an order for the staff member's own Marketplace item is NOT company retail", bool(mixed) and O(mixed)["company_retail"] is False, (s, b))
        pay = lambda ids: ["stripe-connect.functions.ts", "createMarketplaceCheckout", {"sellerId": staff.id, "orderIds": ids, "environment": "sandbox", "returnUrl": "http://localhost:8080/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}"}]
        r = app_call(buyer.id, [pay([order, mixed]), pay([mixed])])
        check("paying PB Hub and a member's item in one payment is refused", "separately" in str(r[0]), r[0])
        check("the staff member's own item still needs their own payout account (Marketplace rule unchanged)", "not ready to accept payments" in str(r[1]), r[1])
        buyer.rest("DELETE", f"orders?id=eq.{mixed}"); svc("DELETE", f"/rest/v1/orders?id=eq.{mixed}"); svc("DELETE", f"/rest/v1/listings?id=eq.{own[0]['id']}")
    else: print("      (mixed-cart case skipped: could not create a staff-owned Marketplace item)", s, own)
    json.dump({"run": run, "staff": staff.id, "owner": owner.id, "buyer": buyer.id, "rival": rival.id, "listing": pid, "order": order, "buyer_h": buyer.h, "rival_h": rival.h}, open(f"{D}/fx.json", "w")); done(); print(buyer.id)
def phase2(session):
    fx = json.load(open(f"{D}/fx.json")); sess = stripe("GET", f"/v1/checkout/sessions/{session}"); pi = stripe("GET", f"/v1/payment_intents/{sess['payment_intent']}"); o = O(fx["order"])
    check("paying in the browser alone did not mark the order paid", o["payment_status"] == "awaiting_payment", o["payment_status"])
    check("the buyer paid items + shipping + tax and no processing or platform fee ($50 + $6 + tax)", sess["amount_total"] == 5600 + o["tax_cents"] == o["final_charged_total_cents"] and o["platform_fee_cents"] == 0 and o["buyer_processing_fee_cents"] == 0, (sess["amount_total"], o["tax_cents"], o["final_charged_total_cents"]))
    check("the payment is PullBid Live's own: no transfer to anyone and no application fee", not pi.get("transfer_data") and not pi.get("application_fee_amount") and not pi.get("on_behalf_of"), (pi.get("transfer_data"), pi.get("application_fee_amount")))
    ev = genuine_event("checkout.session.completed", lambda x: x["id"] == session); a = deliver(ev); b = deliver(ev); o = O(fx["order"])
    check("the provider's genuine payment notice (delivered twice) marks the order paid once", a == 200 and b == 200 and o["payment_status"] == "paid", (a, b, o["payment_status"]))
    print("      order:", {k: o[k] for k in ("amount", "shipping_amount", "tax_cents", "commission_amount", "seller_payout_amount", "seller_stripe_account_id", "seller_processing_fee_cents", "processing_fee_cents", "final_charged_total_cents", "company_retail")})
    check("the order records no commission, no seller earnings and no payout account", float(o["commission_amount"]) == 0 and float(o["seller_payout_amount"]) == 0 and o["seller_stripe_account_id"] is None, (o["commission_amount"], o["seller_payout_amount"]))
    lg = ledger(fx["order"]); print("      ledger:", lg)
    check("the owner's ledger holds the retail sale ($56.00) for PullBid Live and the tax apart, each once, with no seller on either", lg == sorted([("retail_sale", 5600, None), ("sales_tax_collected", o["tax_cents"], None)]), lg)
    check("no seller commission was entered", not any(k == "marketplace_commission" for k, _, _ in lg), lg)
    s, payable = svc("POST", "/rest/v1/rpc/compute_seller_payable", {"_user_id": fx["staff"]}); alloc = svc("GET", f"/rest/v1/seller_commission_allocations?seller_id=eq.{fx['staff']}&select=order_id")[1]
    print("      staff payable:", payable)
    pay = payable[0] if isinstance(payable, list) else payable
    check("the staff member has nothing available, pending, locked or payable, and used no weekly-commission allowance", all(pay[k] == 0 for k in ("available_cents", "pending_cents", "locked_cents", "in_flight_cents", "payable_cents")) and alloc == [], (payable, alloc))
    s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{fx['order']}", {"seller_payout_amount": 10}); check("even a trusted server write cannot give the order seller earnings", s >= 400 and float(O(fx["order"])["seller_payout_amount"]) == 0, (s, b))
    s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{fx['order']}", {"seller_stripe_account_id": "acct_x"}); check("…or attach a payout account to it", s >= 400, (s, b))
    transfers = [t for t in stripe("GET", "/v1/transfers?limit=20")["data"] if t.get("source_transaction") == pi.get("latest_charge") or (t.get("metadata") or {}).get("order_id") == fx["order"]]
    check("no transfer exists for this payment at the provider", transfers == [], transfers)
    l = L(fx["listing"]); check("both units are counted as sold and the product is sold out", l["sold_count"] == 2, (l["sold_count"], l["quantity"]))
    s, b = buy(fx["rival_h"], fx["rival"], l, 31, 6, 1); check("another shopper can no longer order it", s >= 400, (s, b))
    s, al = svc("POST", "/rest/v1/rpc/run_financial_reconciliation", {}); drift = svc("GET", f"/rest/v1/financial_integrity_alerts?order_id=eq.{fx['order']}&select=kind")[1]
    check("the money check raises no alarm for the retail order", drift == [], (s, al, drift))
    fx["pi"] = pi["id"]; json.dump(fx, open(f"{D}/fx.json", "w")); done()
def phase3():
    fx = json.load(open(f"{D}/fx.json")); c = ["order-actions.functions.ts", "refundOrderAction", {"orderId": fx["order"], "reason": "launch test"}]
    r = app_call(fx["buyer"], [c])[0]; check("the buyer cannot refund their own order", "err" in r or (r.get("ok") or {}).get("refunded") is False, r)
    r = app_call(fx["owner"], [c, c]); o = O(fx["order"]); refunds = stripe("GET", f"/v1/refunds?payment_intent={fx['pi']}")["data"]
    check("the Owner refunds it through the app; a second press sends nothing more", (r[0].get("ok") or {}).get("refunded") is True and len(refunds) == 1 and refunds[0]["amount"] == o["final_charged_total_cents"], (r, [(x["amount"], x["status"]) for x in refunds]))
    check("the order shows refunded for the full $56.00 plus tax", o["payment_status"] == "refunded" and float(o["refunded_amount"]) == 56 and o["refunded_tax_cents"] == o["tax_cents"], (o["payment_status"], o["refunded_amount"], o["refunded_tax_cents"]))
    lg = ledger(fx["order"]); print("      ledger:", lg); net = {}
    for k, c_, _ in lg: net[k.replace("_collected", "").replace("_refund", "").replace("_sale", "")] = net.get(k.replace("_collected", "").replace("_refund", "").replace("_sale", ""), 0) + c_
    check("the ledger reverses the retail sale and the tax once each; nothing is charged to a seller", sorted(k for k, _, _ in lg) == ["retail_refund", "retail_sale", "sales_tax_collected", "sales_tax_refund"] and all(v == 0 for v in net.values()) and all(s is None for _, _, s in lg), (lg, net))
    ev = genuine_event("charge.refunded", lambda x: x.get("payment_intent") == fx["pi"]); a = deliver(ev); b = deliver(ev)
    check("the provider's refund notice (delivered twice) changes nothing further", a == 200 and b == 200 and ledger(fx["order"]) == lg and O(fx["order"])["payment_status"] == "refunded", (a, b, ledger(fx["order"])))
    told = [x["body"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{fx['buyer']}&select=body,type")[1] if "efund" in (x["body"] or "")]
    check("the buyer is told about the refund once", len(told) == 1, told)
    l = L(fx["listing"]); print("      stock after refund: sold", l["sold_count"], "of", l["quantity"], "| closed:", bool(l.get("closed_at")))
    done()
if __name__ == "__main__": {"phase1": phase1, "phase3": phase3}.get(sys.argv[1], lambda: phase2(sys.argv[2]))()
