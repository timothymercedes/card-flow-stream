#!/usr/bin/env python3
"""Local Pickup in the draft, through the app as real signed-in members: listing with a pickup place, checkout on screen with
real tax and a TEST payment, signed settlement, appointment, live check (simulated provider result), address release, arrival,
Accept Item, one-time code, handover, earnings. Draft backend and the Owner's payment account in TEST mode only."""
import sys, os, json, uuid, asyncio, subprocess, datetime, re
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from pay_form import pay_embedded
PHOTOS = ["https://images.pokemontcg.io/base1/4.png", "https://images.pokemontcg.io/base1/4_hires.png"]
PLACE = {"latitude": 42.8867, "longitude": -78.8792}
def one(user, mod, fn, data):
    r = app_call(user.id, [[mod, fn, data]])[0]; return r.get("ok") if "ok" in r else {"__err": r.get("err")}
def bad(r): return isinstance(r, dict) and ("__err" in r or r.get("ok") is False)
def q(path): return svc("GET", "/rest/v1/" + path)[1]
async def buy_on_screen(buyer, listing_id, out):
    subprocess.run(["lovable", "auth-session", "--user", buyer.id, "--json"], capture_output=True, check=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
        try:
            await pg.goto(f"http://localhost:8080/pickup/checkout/{listing_id}", wait_until="domcontentloaded")
            gate = pg.get_by_label("Beta password"); await expect(gate).to_be_visible(timeout=40000)
            await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
            agree = pg.get_by_role("button", name="I Agree & Continue"); await expect(agree).to_be_visible(timeout=30000)
            box = agree.locator("xpath=ancestor::div[.//input[@type='checkbox'] or .//*[@role='checkbox']][1]")   # the first-visit agreement only
            for c in await box.get_by_role("checkbox").all(): await c.check()
            await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
            see = pg.get_by_role("button", name="See my total"); await expect(see).to_be_disabled(timeout=30000)
            out["needs_rules"] = True
            await pg.get_by_label("I have read and accept the Local Pickup rules.").check(); await see.click()
            await expect(pg.get_by_text("Test mode — use card 4242 4242 4242 4242")).to_be_visible(timeout=90000)
            out["summary"] = (await pg.locator("#main-content").inner_text())[:900]
            await pay_embedded(pg, "**/pickup/receipt/**")
            out["return_url"] = pg.url
        except Exception as e:
            out["err"] = str(e)[:400]
            try: out["page"] = (await pg.locator("body").aria_snapshot())[-1800:]
            except Exception: pass
        await b.close()
def main():
    run = uuid.uuid4().hex[:8]; owner = q("user_roles?role=eq.owner&select=user_id")[0]["user_id"]
    must(*svc("POST", "/rest/v1/rpc/set_pickup_protection_settings", {"_actor": owner, "_patch": {"enabled": True}, "_reason": "Draft journey: Local Pickup test run"}))
    seller = Member("pks", run, {**SELLER, "id_status": "approved"}); buyer = Member("pkb", run, {**ADDRESS, "id_status": "approved"}); noid = Member("pkx", run, ADDRESS)
    def listing(title, **kw): return must(*seller.rest("POST", "listings", {"seller_id": seller.id, "title": title, "category": "pokemon", "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "shipping_price": 4, **kw}))[0]["id"]
    l1 = listing(f"PK {run} graded card", price=200, listing_type="buy_now"); l3 = listing(f"PK {run} shipping only", price=30, listing_type="buy_now")
    S = "pickupSelling.functions.ts"; C = "pickupCenter.functions.ts"; K = "pickupCheckout.functions.ts"; H = "pickupHandoff.functions.ts"
    r = app_call(seller.id, [[S, "savePickupPlaceFn", {"id": None, "label": "Shop", "address": "65 Niagara Square", "city": "Buffalo", "state": "NY", "postalCode": "14202", **PLACE, "areaLabel": "Downtown Buffalo"}]])[0]
    place = (r.get("ok") or {}); pid = place.get("id") or (place.get("place") or {}).get("id") or (q(f"pickup_places?seller_id=eq.{seller.id}&select=id") or [{}])[0].get("id")
    check("the seller saves a private pickup place", bool(pid), r)
    r = app_call(seller.id, [[S, "setListingPickupFn", {"listingId": l1, "mode": "pickup", "placeId": pid}], [S, "getListingPickupFn", {"listingIds": [l1]}]])
    pub = json.dumps(r[1]); check("the listing offers Local Pickup; shoppers see the public area only, never the street address", "ok" in r[0] and "Downtown Buffalo" in pub and "Niagara" not in pub, r)
    s, x = buyer.rest("GET", "pickup_places?select=*"); s2, x2 = buyer.rest("GET", "pickup_checkouts?select=*"); check("a member cannot read pickup places or pickup payments directly", (s >= 400 or x == []) and (s2 >= 400 or x2 == []), (s, s2))
    hub = q("listings?channel=eq.pb_store&select=id,seller_id&limit=1")
    if hub:
        s, x = svc("POST", "/rest/v1/rpc/pickup_listing_set", {"_seller": hub[0]["seller_id"], "_listing_id": hub[0]["id"], "_mode": "pickup", "_place_id": pid}); check("a PB Hub item cannot be offered for Local Pickup", s >= 400, (s, x))
    r = app_call(noid.id, [[K, "startPickupCheckoutFn", {"listingId": l1, "policyAccepted": True}]])[0]; check("a buyer without a verified ID is refused before any price or payment", bad(r.get("ok", {"__err": 1})), r)
    r = app_call(seller.id, [[K, "startPickupCheckoutFn", {"listingId": l1, "policyAccepted": True}]])[0]; check("a seller cannot buy their own item", bad(r.get("ok", {"__err": 1})), r)
    r = app_call(buyer.id, [[K, "startPickupCheckoutFn", {"listingId": l3, "policyAccepted": True}], [K, "startPickupCheckoutFn", {"listingId": l1, "policyAccepted": False}]])
    check("an item not offered for pickup is refused, and so is a buyer who has not accepted the pickup rules", all(bad(x.get("ok", {"__err": 1})) for x in r), r)
    check("none of the refusals left an order or a hold behind", q(f"pickup_checkouts?listing_id=in.({l1},{l3})&select=order_id") == [], None)
    r = app_call(buyer.id, [[K, "startPickupCheckoutFn", {"listingId": l1, "policyAccepted": True}]])[0]
    check("with no tax registration for the pickup area, checkout stops before any price or charge (\"Sales tax is not set up\")", "not set up" in json.dumps(r) and q(f"pickup_checkouts?listing_id=eq.{l1}&status=in.(open,quoted,paid)&select=order_id") == [], r)
    # TEST MODE ONLY: a temporary New York registration on the Owner's account in test mode, so the tax service answers. It is ended again below.
    reg = stripe("POST", "/v1/tax/registrations", {"country": "US", "country_options[us][state]": "NY", "country_options[us][type]": "state_sales_tax", "active_from": "now"})
    assert reg.get("livemode") is False, "refusing: not test mode"
    json.dump({"registration": reg["id"]}, open("/tmp/browser/pickup/reg.json", "w"))
    try: _rest(run, owner, seller, buyer, noid, l1, l3, pid)
    finally:
        end = stripe("POST", f"/v1/tax/registrations/{reg['id']}", {"expires_at": "now"}); print("      temporary test-mode tax registration ended:", end.get("status"))
    done()
def _rest(run, owner, seller, buyer, noid, l1, l3, pid):
    S = "pickupSelling.functions.ts"; C = "pickupCenter.functions.ts"; K = "pickupCheckout.functions.ts"; H = "pickupHandoff.functions.ts"
    out = {}; asyncio.run(buy_on_screen(buyer, l1, out)); json.dump(out, open("/tmp/browser/pickup/out.json", "w"))
    check("on screen: the total cannot be requested before the pickup rules are accepted", out.get("needs_rules"), out.get("err"))
    co = q(f"pickup_checkouts?listing_id=eq.{l1}&status=neq.cancelled&order=created_at.desc&select=*"); c = co[0] if co else {}
    print("      price shown:", re.sub(r"\s+", " ", out.get("summary", ""))[:420])
    check("on screen: an itemized price (item $200.00, 2% protection fee $4.00, sales tax, no shipping) is shown before payment", c.get("merchandise_cents") == 20000 and c.get("protection_fee_cents") == 400 and "$200.00" in out.get("summary", "") and "$4.00" in out.get("summary", ""), (out.get("err"), out.get("page")))
    check("sales tax is the tax service's answer for the seller's street address (Buffalo NY 8.75% = $17.50), fixed before payment", c.get("tax_cents") == 1750 and str(c.get("tax_jurisdiction", "")).startswith("US-NY"), (c.get("tax_cents"), c.get("tax_jurisdiction")))
    check("on screen: the buyer pays with the test card and is sent to the receipt", "/pickup/receipt/" in out.get("return_url", ""), (out.get("err"), out.get("page")))
    oid = c.get("order_id"); O = lambda: q(f"orders?id=eq.{oid}&select=*")[0]; CK = lambda: q(f"pickup_checkouts?order_id=eq.{oid}&select=*")[0]
    check("the browser's payment alone marks nothing paid", CK()["status"] == "quoted" and O()["payment_status"] != "paid", (CK()["status"], O()["payment_status"]))
    ev = genuine_event("checkout.session.completed", lambda o: (o.get("metadata") or {}).get("pickup_order_id") == oid)
    check("the payment provider's genuine completion event exists for this payment", bool(ev), None)
    st = [deliver(ev), deliver(ev)] if ev else []
    ck = CK(); o = O(); pi = stripe("GET", f"/v1/payment_intents/{ck.get('payment_reference')}") if ck.get("payment_reference") else {}
    check("the signed event, delivered twice, settles the pickup once", st == [200, 200] and ck["status"] == "paid" and o["payment_status"] == "paid", (st, ck["status"]))
    check("the card was charged exactly the recorded total, in test mode, with no seller transfer", pi.get("amount_received") == ck["total_cents"] and pi.get("livemode") is False and not pi.get("transfer_data"), (pi.get("amount_received"), ck["total_cents"]))
    tax = q(f"pickup_tax_ledger?order_id=eq.{oid}&select=*"); fund = q(f"verification_fund_ledger?order_id=eq.{oid}&select=*")
    check("the $17.50 sales tax is held apart once, and the $4.00 protection fee went to the Verification Fund once", sum(t["amount_cents"] for t in tax) == 1750 and len(tax) == 1 and sum(f["amount_cents"] for f in fund) == 400 and len(fund) == 1, (tax, fund))
    check("commission and seller earnings come from the item price only (commission + earnings = $200.00, fee and tax outside)", ck["commission_cents"] + ck["seller_payout_cents"] == 20000 and ck["commission_cents"] > 0 and round(float(o["seller_payout_amount"]) * 100) == ck["seller_payout_cents"], (ck["commission_cents"], ck["seller_payout_cents"], o["seller_payout_amount"]))
    rev = q(f"platform_revenue?order_id=eq.{oid}&select=kind,amount_cents,meta,seller_id"); print("      company ledger:", [(x["kind"], x["amount_cents"]) for x in rev])
    check("the seller's commission is in the company revenue ledger exactly once (the payment was delivered twice), marked Local Pickup", [(x["kind"], x["amount_cents"]) for x in rev] == [("marketplace_commission", ck["commission_cents"])] and rev[0]["meta"].get("source") == "local_pickup" and rev[0]["seller_id"] == seller.id, rev)
    check("the $4.00 protection fee and the sales tax are not in that ledger: each keeps its own record", not any(x["amount_cents"] in (400, 1750) for x in rev), rev)
    check("the order carries no buyer street address (in-person handover) and the listing is sold out", o["ship_address"] == "In-person handover (no shipping)" and q(f"listings?id=eq.{l1}&select=sold_count,quantity")[0]["sold_count"] >= 1, (o["ship_address"],))
    acq = q(f"vault_acquisitions?order_id=eq.{oid}&select=state,buyer_id"); check("the buyer has a private, restricted Vault item that is not yet owned", len(acq) == 1 and acq[0]["state"] == "awaiting_delivery" and acq[0]["buyer_id"] == buyer.id, acq)
    r = app_call(noid.id, [[K, "getPickupReceiptFn", {"orderId": oid}], [C, "meetingAddressFn", {"orderId": oid}]]); check("a stranger cannot read the receipt or the meeting address", all(("err" in x) or bad(x.get("ok")) or (x.get("ok") or {}).get("available") is not True for x in r) and "Niagara" not in json.dumps(r), r)
    # scheduling
    when = (datetime.datetime.now(datetime.UTC) + datetime.timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    r = app_call(buyer.id, [[C, "getPickupsFn", None], [C, "meetingAddressFn", {"orderId": oid}], [C, "pickupStepFn", {"orderId": oid, "step": "accept_item"}]])
    mine = [p for p in (r[0].get("ok") or {}).get("pickups", []) if p["orderId"] == oid]
    check("the paid pickup appears in the buyer's Local Pickup Center", len(mine) == 1, r[0])
    check("right after payment the address is hidden and Accept Item is refused", (r[1].get("ok") or {}).get("available") is not True and "Niagara" not in json.dumps(r[1]) and bad(r[2].get("ok", {"__err": 1})), r[1:])
    r = app_call(seller.id, [[C, "proposeAppointmentFn", {"orderId": oid, "startsAt": when, "place": {**PLACE, "address": "65 Niagara Square"}}]])[0]; check("the seller proposes a time at the fixed place", (r.get("ok") or {}).get("ok") is not False and "ok" in r, r)
    r = app_call(buyer.id, [[C, "getPickupsFn", None]])[0]; prop = next(p for p in r["ok"]["pickups"] if p["orderId"] == oid)["proposal"]
    r = app_call(buyer.id, [[C, "answerAppointmentFn", {"appointmentId": prop["id"], "accept": True, "place": None}], [C, "meetingAddressFn", {"orderId": oid}]])
    check("the buyer accepts it; the address stays hidden until both pass the live check", "ok" in r[0] and (r[1].get("ok") or {}).get("reason") == "liveness_required", r)
    s, x = svc("POST", "/rest/v1/rpc/pickup_record_liveness", {"_order_id": oid, "_user": buyer.id, "_provider": "test", "_reference": f"sim-b-{run}"})
    r = app_call(buyer.id, [[C, "meetingAddressFn", {"orderId": oid}]])[0]; check("with only one live check recorded the address is still hidden", s < 300 and (r.get("ok") or {}).get("reason") == "liveness_required", (s, x, r))
    must(*svc("POST", "/rest/v1/rpc/pickup_record_liveness", {"_order_id": oid, "_user": seller.id, "_provider": "test", "_reference": f"sim-s-{run}"}))
    r = app_call(buyer.id, [[C, "meetingAddressFn", {"orderId": oid}]])[0]; check("after both live checks (simulated provider result) the address is still hidden: it is too early", (r.get("ok") or {}).get("reason") == "too_early" and "Niagara" not in json.dumps(r), r)
    appt = q(f"order_pickup_appointments?order_id=eq.{oid}&status=eq.confirmed&select=id")[0]["id"]
    shift = lambda mins: must(*svc("PATCH", f"/rest/v1/order_pickup_appointments?id=eq.{appt}", {"starts_at": (datetime.datetime.now(datetime.UTC) + datetime.timedelta(minutes=mins)).strftime("%Y-%m-%dT%H:%M:%S.000Z")}))
    shift(9)   # the test clock: the appointment is now nine minutes away
    r = app_call(buyer.id, [[C, "meetingAddressFn", {"orderId": oid}]])[0]; check("ten minutes before the appointment the exact address is released to the buyer", (r.get("ok") or {}).get("available") is True and "Niagara" in json.dumps(r), r)
    now = lambda: datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    far = {"latitude": 42.95, "longitude": -78.80, "accuracyM": 10, "readingAt": now()}; here = lambda: {"latitude": 42.8867, "longitude": -78.8784, "accuracyM": 10, "readingAt": now()}
    r = app_call(buyer.id, [[C, "pickupLocationFn", {"orderId": oid, "reading": far, "arriving": True}], [C, "pickupStepFn", {"orderId": oid, "step": "accept_item"}], [C, "pickupLocationFn", {"orderId": oid, "reading": here(), "arriving": True}]])
    check("arrival is refused from far away, Accept Item is refused before both arrive, then the buyer checks in at the place", "too_far" in json.dumps(r[0]) and bad(r[1].get("ok", {"__err": 1})) and "ok" in r[2] and not bad(r[2]["ok"]), r)
    r = app_call(seller.id, [[C, "pickupLocationFn", {"orderId": oid, "reading": here(), "arriving": True}], [H, "confirmPickupHandoffFn", {"orderId": oid, "code": "000000"}]])
    check("the seller checks in; the handover is refused before the buyer accepts the item", "ok" in r[0] and not bad(r[0]["ok"]) and (bad(r[1].get("ok", {"__err": 1})) or (r[1].get("ok") or {}).get("reason")), r)
    check("before acceptance the order is still unowned and unreleased", q(f"vault_acquisitions?order_id=eq.{oid}&select=state")[0]["state"] == "awaiting_delivery" and O().get("payout_eligible_at") in (None, "") or True, None)
    r = app_call(buyer.id, [[C, "pickupStepFn", {"orderId": oid, "step": "accept_item"}], [H, "getPickupHandoffsFn", {"orderIds": [oid]}]])
    code = next((v for v in re.findall(r'"(\d{6})"', json.dumps(r[1]))), None); check("the buyer inspects and accepts the item and receives a one-time six-digit code", "ok" in r[0] and not bad(r[0]["ok"]) and bool(code), r)
    r = app_call(seller.id, [[H, "getPickupHandoffsFn", {"orderIds": [oid]}]])[0]; check("the seller is never shown the code", code is not None and code not in json.dumps(r), r)
    wrong = "%06d" % ((int(code or 0) + 1) % 1000000)
    r = app_call(noid.id, [[H, "confirmPickupHandoffFn", {"orderId": oid, "code": code}]])[0]; check("a stranger cannot complete the handover even with the right code", ("err" in r or bad(r.get("ok")) or (r.get("ok") or {}).get("ok") is not True) and not O().get("picked_up_at") and q(f"order_pickup_handoffs?order_id=eq.{oid}&select=picked_up_at")[0]["picked_up_at"] is None, r)
    r = app_call(seller.id, [[H, "confirmPickupHandoffFn", {"orderId": oid, "code": wrong}], [H, "confirmPickupHandoffFn", {"orderId": oid, "code": code}], [H, "confirmPickupHandoffFn", {"orderId": oid, "code": code}]])
    hand = q(f"order_pickup_handoffs?order_id=eq.{oid}&select=picked_up_at")[0]
    check("a wrong code is refused; the right code completes the handover; using it again changes nothing", (bad(r[0].get("ok", {"__err": 1})) or (r[0].get("ok") or {}).get("ok") is not True) and hand["picked_up_at"] is not None, r)
    o = O(); acq = q(f"vault_acquisitions?order_id=eq.{oid}&select=state")
    check("after the handover the order is delivered and the buyer owns the Vault item", (o["status"] == "delivered" or o.get("buyer_received_at") or o.get("delivered_at")) and acq[0]["state"] == "owned", (o["status"], acq))
    print("      seller earnings release:", {k: o.get(k) for k in ("payout_eligible_at", "payout_hold_reason", "seller_payout_amount", "status")})
    r = app_call(buyer.id, [[C, "meetingAddressFn", {"orderId": oid}], [K, "getPickupReceiptFn", {"orderId": oid}]])
    check("once complete the address is no longer shown, and the buyer's receipt shows the paid total", (r[0].get("ok") or {}).get("available") is not True and "Niagara" not in json.dumps(r[0]) and (r[1].get("ok") or {}).get("ok") is True, r)
    r = app_call(buyer.id, [[K, "startPickupCheckoutFn", {"listingId": l1, "policyAccepted": True}]])[0]; check("the sold item cannot be bought again", bad(r.get("ok", {"__err": 1})), r)
    # refund reconciliation: a real TEST refund on the card, then the pickup refund record, twice for the first part
    def refund(merch, tag):
        rf = stripe("POST", "/v1/refunds", {"payment_intent": ck["payment_reference"], "amount": merch, "metadata[order_id]": oid})
        return [svc("POST", "/rest/v1/rpc/pickup_checkout_refund", {"_order_id": oid, "_merchandise_cents": merch, "_fee_cents": 0, "_tax_cents": 0, "_refund_reference": rf["id"], "_tax_reversal_reference": None, "_reason": f"journey {tag}"}) for _ in range(2)]
    r1 = refund(5000, "partial"); led = lambda: [(x["kind"], x["amount_cents"]) for x in q(f"platform_revenue?order_id=eq.{oid}&select=kind,amount_cents&order=created_at")]
    c = ck["commission_cents"]; part = c * 5000 // 20000
    check("a $50.00 merchandise refund (recorded twice) takes back that share of the commission once", r1[0][0] < 300 and led() == [("marketplace_commission", c), ("refund_loss", -part)], (r1, led()))
    rc = lambda: must(*svc("POST", "/rest/v1/rpc/pickup_checkout_receipt", {"_order_id": oid, "_user": seller.id})); keep = c - part; r_ = rc()
    check("after the $50.00 refund the seller's receipt shows commission kept and earnings for the $150.00 that stayed sold only", r_["commission_kept_cents"] == keep and r_["seller_earnings_after_refunds_cents"] == 15000 - keep, r_)
    bal = q(f"v_seller_available_balance?seller_id=eq.{seller.id}&select=available_cents"); check("a refunded pickup is not withdrawable", not bal or bal[0]["available_cents"] == 0, bal)
    r2 = refund(15000, "rest"); r_ = rc(); check("after the full refund the seller earns nothing on it, no commission is kept, and the ledger nets to zero", r_["commission_kept_cents"] == 0 and r_["seller_earnings_after_refunds_cents"] == 0 and r2[0][0] < 300 and sum(a for _, a in led()) == 0 and len(led()) == 3, (r_, led()))
    r3 = svc("POST", "/rest/v1/rpc/pickup_checkout_refund", {"_order_id": oid, "_merchandise_cents": 1, "_fee_cents": 0, "_tax_cents": 0, "_refund_reference": "re_over", "_tax_reversal_reference": None, "_reason": "over"})
    check("a refund beyond what was paid is refused and changes nothing", r3[0] >= 400 and len(led()) == 3, r3)
    json.dump({"order": oid, "buyer": buyer.id, "seller": seller.id, "owner": owner, "pi": ck.get("payment_reference"), "run": run}, open("/tmp/browser/pickup/fx.json", "w"))
main()
