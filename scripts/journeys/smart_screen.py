#!/usr/bin/env python3
"""Live Smart Checkout on screen as a real buyer in a real browser: the consent window before the first bid, a declined
hold opening the private Fix Payment window inside the show, the retry, and the running authorized balance. Then the
host's private payment status. Draft backend, TEST mode only."""
import asyncio, os, sys, uuid, subprocess, re, time
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from live import soon
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
D = "/tmp/browser/smartscreen"; os.makedirs(D, exist_ok=True)
async def enter(pg):
    gate = pg.get_by_label("Beta password"); await expect(gate).to_be_visible(timeout=40000)
    await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("sss", run, SELLER); buyer = Member("ssb", run, ADDRESS)
    test_seller_account(seller.id, D); smart_checkout(True); accept_agreements(seller, seller=True)
    try:
        cus = stripe("POST", "/v1/customers", {"email": buyer.email, "metadata[userId]": buyer.id, "metadata[user_id]": buyer.id, "metadata[purpose]": "launch_readiness_test"})["id"]
        bad = stripe("POST", "/v1/payment_methods/pm_card_chargeCustomerFail/attach", {"customer": cus})["id"]; good = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]
        rb = must(*svc("POST", "/rest/v1/buyer_payment_methods?select=id", {"user_id": buyer.id, "stripe_customer_id": cus, "stripe_payment_method_id": bad, "brand": "visa", "last4": "0341", "is_default": True}))[0]["id"]
        rg = must(*svc("POST", "/rest/v1/buyer_payment_methods?select=id", {"user_id": buyer.id, "stripe_customer_id": cus, "stripe_payment_method_id": good, "brand": "visa", "last4": "4242", "is_default": False}))[0]["id"]
        sid = str(uuid.uuid4()); s, x = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": seller.id, "title": f"SS {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1, "shipping_price": 3}, {**seller.h, "Prefer": "return=minimal"}); assert s < 300, x
        must(*seller.rest("PATCH", f"live_streams?id=eq.{sid}", {"current_item": "Screen card", "current_bid": 0, "current_bidder_id": None, "winner_id": None, "winning_bid": None, "winner_username": None, "snipe_extends": 0, "sudden_death_active": False, "min_bid_increment": 1, "shipping_price": 3, "ends_at": soon(600)}))
        subprocess.run(["lovable", "auth-session", "--user", buyer.id, "--json"], capture_output=True, check=True)
        async with async_playwright() as p:
            br = await p.chromium.launch(headless=True); ctx = await signed_in_context(br, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page(); pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:300]))
            await pg.goto(f"http://localhost:8080/live/{sid}", wait_until="domcontentloaded")
            try:
                await enter(pg)
                agree = pg.get_by_role("button", name="I Agree & Continue"); await expect(agree).to_be_visible(timeout=40000)
                for c in await pg.get_by_role("checkbox").all(): await c.check()
                await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
                review = pg.get_by_test_id("smart-checkout-review"); await expect(review).to_be_visible(timeout=40000)
                check("before any bid the show page asks the buyer to review Smart Checkout", True)
                await review.click(); dlg = pg.get_by_role("dialog", name="Smart Checkout"); await expect(dlg).to_be_visible(timeout=15000)
                await expect(dlg.get_by_text("Estimated total")).to_be_visible(timeout=20000)
                text = " ".join((await dlg.inner_text()).split()); print("      window:", text[:420])
                check("the window shows the saved card, the estimated price (winning price, shipping, sales tax, processing, total), that there is no buyer platform fee, and the full consent text", all(w in text for w in ("•••• 0341", "Winning price", "Shipping", "Sales tax", "Card processing fee", "Estimated total", "No buyer platform fee", "authorize PullBid Live to place a hold")), text)
                acc = dlg.get_by_role("button", name="Accept and start bidding"); check("it cannot be accepted before the buyer ticks the box", await acc.is_disabled())
                check("nothing is recorded or held while the buyer only reads", svc("GET", f"/rest/v1/live_checkout_sessions?stream_id=eq.{sid}&select=id")[1] == [] and stripe("GET", f"/v1/payment_intents?customer={cus}&limit=3")["data"] == [])
                await dlg.get_by_role("checkbox").check(); await acc.click(); await expect(dlg).to_be_hidden(timeout=30000)
                se = svc("GET", f"/rest/v1/live_checkout_sessions?stream_id=eq.{sid}&buyer_id=eq.{buyer.id}&select=*")[1]; check("accepting records the consent and the window closes", len(se) == 1 and se[0]["payment_method_row"] == rb, se)
                await expect(review).to_be_hidden(timeout=15000)
                # the buyer bids and wins; the page itself asks for the hold, which the saved card declines
                must(*buyer.rpc("place_live_bid", {"_stream_id": sid, "_amount": 15})); must(*svc("PATCH", f"/rest/v1/live_streams?id=eq.{sid}", {"ends_at": soon(2)})); time.sleep(4); must(*buyer.rpc("finalize_auction_round", {"_stream_id": sid}))
                fix = pg.get_by_role("heading", name="Payment failed"); await expect(fix).to_be_visible(timeout=60000)
                url = pg.url; check("when the hold is declined the Fix Payment window opens inside the show, by itself, without leaving the page", f"/live/{sid}" in url, url)
                o = svc("GET", f"/rest/v1/orders?stream_id=eq.{sid}&select=*")[1][0]; check("…and the win is unpaid with nothing held", o["payment_status"] == "failed" and all(x["status"] != "requires_capture" for x in stripe("GET", f"/v1/payment_intents?customer={cus}&limit=5")["data"]), o["payment_status"])
                await expect(pg.get_by_text("Only you can see this")).to_be_visible(timeout=10000)
                await pg.get_by_role("button", name="Retry with saved card").click(); await expect(pg.get_by_text(re.compile(r"card was declined|Payment failed again")).first).to_be_visible(timeout=40000)
                check("retrying the same declined card keeps the window open and still holds nothing", await fix.is_visible() and svc("GET", f"/rest/v1/live_checkout_items?order_id=eq.{o['id']}&select=state")[1][0]["state"] == "declined")
                bal = pg.get_by_test_id("smart-checkout-balance")
                # the buyer makes their other saved card the default (card settings), then retries from the same window
                must(*svc("PATCH", f"/rest/v1/buyer_payment_methods?id=eq.{rb}", {"is_default": False})); must(*svc("PATCH", f"/rest/v1/buyer_payment_methods?id=eq.{rg}", {"is_default": True}))
                await pg.get_by_role("button", name="Retry with saved card").click(); await expect(fix).to_be_hidden(timeout=60000)
                await expect(bal.get_by_text("Authorized on your card")).to_be_visible(timeout=30000); await expect(bal.get_by_text("declined")).to_be_hidden(timeout=30000)
                await bal.get_by_role("button", expanded=False).click(); await expect(bal.get_by_text("Total authorized")).to_be_visible(timeout=10000)
                bt = " ".join((await bal.inner_text()).split()); print("      balance:", bt[:300])
                it = svc("GET", f"/rest/v1/live_checkout_items?order_id=eq.{o['id']}&select=*")[1][0]; pis = [x for x in stripe("GET", f"/v1/payment_intents?customer={cus}&limit=5")["data"] if x["status"] == "requires_capture"]
                check("after a working card the window closes and the running balance shows the win as Authorized with item, shipping, tax and the total, matching the real hold to the cent", it["state"] == "authorized" and len(pis) == 1 and f"${pis[0]['amount']/100:.2f}" in bt and "Authorized" in bt and "Screen card" in bt and "Sales tax" in bt, (bt, pis and pis[0]["amount"]))
                check("the buyer never left the show page", pg.url == url, pg.url)
                await ctx.close()
                subprocess.run(["lovable", "auth-session", "--user", seller.id, "--json"], capture_output=True, check=True)
                ctx = await signed_in_context(br, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page(); await pg.goto(f"http://localhost:8080/live/{sid}", wait_until="domcontentloaded"); await enter(pg)
                host = pg.get_by_test_id("smart-checkout-host")
                await expect(host).to_be_visible(timeout=40000); ht = " ".join((await host.inner_text()).split()); print("      host:", ht[:200])
                check("the host sees a private payment status for that buyer (1 authorized) in their own tools", "private to you" in ht and "1 authorized" in ht, ht)
                for x in pis: stripe("POST", f"/v1/payment_intents/{x['id']}/cancel", {})
            except Exception:
                await pg.screenshot(path=f"{D}/fail.png"); snap = await pg.locator("body").aria_snapshot(); print(snap[-2500:]); raise
    finally:
        smart_checkout(False); print("      test seller label restored:", restore(D))
    done()
asyncio.run(main())
