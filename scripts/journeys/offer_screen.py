#!/usr/bin/env python3
"""Live-show offer on screen as a real buyer: the offer window shows item, shipping, sales tax, card processing and the
total before the card is held, and the hold equals the total shown. Draft backend, TEST mode only."""
import asyncio, os, sys, uuid, subprocess, re
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
D = "/tmp/browser/offerscreen"
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("oss", run, SELLER); buyer = Member("osb", run, ADDRESS)
    test_seller_account(seller.id, D)
    try:
        cus = stripe("POST", "/v1/customers", {"email": buyer.email, "metadata[userId]": buyer.id, "metadata[user_id]": buyer.id, "metadata[purpose]": "launch_readiness_test"})["id"]
        pm = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]
        must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": buyer.id, "stripe_customer_id": cus, "stripe_payment_method_id": pm, "is_default": True}))
        sid = str(uuid.uuid4()); s, x = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"OS {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1, "shipping_price": 5}, {**seller.h, "Prefer": "return=minimal"}); assert s < 300, x
        title = f"OS {run} holo card"; qi = must(*seller.rest("POST", "auction_queue?select=id", {"stream_id": sid, "host_id": seller.id, "title": title, "starting_bid": 1, "sale_type": "offer", "min_offer": 5}))[0]["id"]
        subprocess.run(["lovable", "auth-session", "--user", buyer.id, "--json"], capture_output=True, check=True)
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True); ctx = await signed_in_context(br, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page(); pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:400])); pg.on("console", lambda m: print("      CONSOLE:", m.text[:300]) if m.type == "error" and "Error" in m.text else None)
            await pg.goto(f"http://localhost:8080/live/{sid}", wait_until="domcontentloaded")
            try:
                gate = pg.get_by_label("Beta password"); await expect(gate).to_be_visible(timeout=40000)
                await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
                agree = pg.get_by_role("button", name="I Agree & Continue"); pre = pg.get_by_role("button", name="Pre-Bid", exact=True)
                await expect(agree).to_be_visible(timeout=40000)   # a new member always gets the first-visit agreement
                for c in await pg.get_by_role("checkbox").all(): await c.check()
                await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
                await expect(pre).to_be_visible(timeout=30000); await pre.click()
                await expect(pg.get_by_text(title).first).to_be_visible(timeout=20000)
                await pg.get_by_role("button", name="Make a binding offer").click()
                amt = pg.get_by_label("Your offer (USD)"); await expect(amt).to_be_visible(timeout=15000); await amt.click(); await amt.fill("20")
                lines = pg.get_by_test_id("offer-price-lines"); await expect(lines).to_be_visible(timeout=20000)
                text = " ".join((await lines.inner_text()).split()); total = await pg.get_by_test_id("offer-total").inner_text(); print("      on screen:", text[:260])
                check("the offer window shows offer $20.00, shipping $5.00, sales tax, card processing and a total before any hold", "$20.00" in text and "$5.00" in text and "Sales tax" in text and "Card processing" in text and total.startswith("$"), text)
                check("nothing is held while the buyer is only looking at the price", svc("GET", f"/rest/v1/queue_offers?queue_item_id=eq.{qi}&select=id")[1] == [], None)
                submit = pg.get_by_role("button", name="Submit binding offer"); check("clicking inside the offer window keeps it open", await submit.is_visible(), None); check("the offer cannot be submitted before the commitment box is ticked", await submit.is_disabled(), None)
                await pg.get_by_role("checkbox").last.check(); await submit.click()
                await expect(pg.get_by_role("dialog", name=f"Make an offer on {title}")).to_be_hidden(timeout=40000)   # the window closes only after the server accepted the offer
                o = svc("GET", f"/rest/v1/queue_offers?queue_item_id=eq.{qi}&select=amount,auth_amount_cents,payment_intent_id,status")[1][0]; pi = stripe("GET", f"/v1/payment_intents/{o['payment_intent_id']}")
                cents = round(float(total.replace("$", "").replace(",", "")) * 100)
                check("the card hold equals the total shown on screen, to the cent, and nothing is charged", o["auth_amount_cents"] == cents == pi["amount"] and pi["status"] == "requires_capture" and pi["amount_received"] == 0 and float(o["amount"]) == 20, (o, cents, pi["amount"]))
                stripe("POST", f"/v1/payment_intents/{o['payment_intent_id']}/cancel", {})
            except Exception:
                await pg.screenshot(path=f"{D}/fail.png"); snap = await pg.locator("body").aria_snapshot(); i = snap.find("Notifications"); print(snap[i:i+900]); print(snap[-1500:]); raise
    finally:
        print("      test seller label restored:", restore(D))
    done()
asyncio.run(main())
