#!/usr/bin/env python3
"""Marketplace on screen, as real signed-in members in a browser: a seller fills in the listing form with two real photos
and publishes, edits the price, a buyer finds it by search, sends an offer, the seller counters on the item page, the buyer
accepts on the Offers page, the cart shows the agreed price, the buyer pays in the real test payment form and the provider's
genuine event settles it. Draft backend, TEST mode only."""
import asyncio, os, sys, uuid, subprocess, re, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from pay_form import pay_embedded
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
D = "/tmp/browser/marketscreen"; BASE = "http://localhost:8080"
def photo(path, seed):
    from PIL import Image; import random
    r = random.Random(seed); im = Image.new("RGB", (640, 880)); im.putdata([(r.randrange(256), r.randrange(256), r.randrange(256)) for _ in range(640 * 880)]); im.save(path, "JPEG", quality=70)
def q(path): return svc("GET", "/rest/v1/" + path)[1]
async def page_for(p, user_id):
    subprocess.run(["lovable", "auth-session", "--user", user_id, "--json"], capture_output=True, check=True)
    br = await p.chromium.launch(headless=True); ctx = await signed_in_context(br, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
    async def body(r):
        try: print("      BODY", (await r.text())[:400], "| SENT", (r.request.post_data or "")[:900])
        except Exception as e: print("      BODY?", e)
    pg.on("response", lambda r: asyncio.ensure_future(body(r)) if r.status >= 400 and "listings" in r.url else None)
    pg.on("response", lambda r: print("      HTTP", r.status, r.request.method, r.url[:140]) if (r.status >= 400 or (r.request.method != "GET" and "listings" in r.url)) else None)
    pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:300])); pg.on("dialog", lambda d: (print("      DIALOG:", d.message[:200]), asyncio.ensure_future(d.accept())))
    return br, pg
async def through_gates(pg, target, timeout=60000):
    """Passes whatever stands before the page for this member (beta gate, first-visit agreement), until `target` shows."""
    gate = pg.get_by_label("Beta password"); agree = pg.get_by_role("button", name="I Agree & Continue")
    acc = pg.get_by_role("button", name="Accept & Continue")
    for _ in range(6):
        await expect(gate.or_(agree).or_(acc).or_(target).first).to_be_visible(timeout=timeout)
        if await gate.is_visible():
            await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000); continue
        if await agree.is_visible():   # the first-visit agreement sits on top of everything else
            box = agree.locator("xpath=ancestor::div[.//input[@type='checkbox'] or .//*[@role='checkbox']][1]")
            for c in await box.get_by_role("checkbox").all(): await c.check()
            await agree.click(); await expect(agree).to_be_hidden(timeout=20000); continue
        if await acc.is_visible():
            await pg.get_by_role("checkbox", name=re.compile("Seller & Host Agreement")).filter(visible=True).first.check(); await acc.click(); await expect(acc).to_be_hidden(timeout=20000); continue
        return
    await expect(target.first).to_be_visible(timeout=timeout)
async def close_reward(pg):
    """The daily login reward can open over any page; close it when it is there."""
    r = pg.get_by_role("dialog").filter(has_text="streak").get_by_role("button", name="Close")
    try: await expect(r).to_be_visible(timeout=2500); await r.click(); await expect(r).to_be_hidden()
    except AssertionError: pass
async def enter(pg, url, target):
    await pg.goto(BASE + url, wait_until="domcontentloaded"); await through_gates(pg, target); await close_reward(pg)
async def snap(pg, name):
    await pg.screenshot(path=f"{D}/{name}.png"); s = await pg.locator("body").aria_snapshot(); print(s[-1500:])
    print("ALERTS:", await pg.get_by_role("alert").all_inner_texts(), "| TOASTS:", await pg.locator("[data-sonner-toast]").all_inner_texts())
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("mss", run, {**SELLER, "shop_name": f"Shop {run}"}); buyer = Member("msb", run, ADDRESS); title = f"Charizard holo screen {run}"
    must(*svc("POST", "/rest/v1/stripe_accounts", {"seller_id": seller.id, "stripe_account_id": f"acct_fixture_{run}", "charges_enabled": True, "payouts_enabled": True, "details_submitted": True}))
    accept_agreements(seller, seller=True); accept_agreements(buyer)
    test_seller_account(seller.id, D); photo(f"{D}/a.jpg", run + "a"); photo(f"{D}/b.jpg", run + "b")
    try:
        async with async_playwright() as p:
            # ---- seller creates the listing on the form
            br, pg = await page_for(p, seller.id)
            try:
                acc = pg.get_by_role("button", name="Accept & Continue"); ed = pg.get_by_test_id("listing-editor")
                await enter(pg, "/listings/new", acc.or_(ed))
                if await acc.is_visible():
                    await pg.get_by_role("checkbox", name=re.compile("Seller & Host Agreement")).filter(visible=True).first.check(); await acc.click()
                await expect(ed).to_be_visible(timeout=40000)
                await pg.get_by_role("button", name="Publish listing").click()
                check("publishing an empty form is refused with a reason, and nothing is created", await pg.get_by_role("alert").first.is_visible() and not q(f"listings?seller_id=eq.{seller.id}&select=id"), None)
                await pg.get_by_label("Title", exact=True).fill(title)
                await pg.get_by_label("Description").fill("Near mint holo from a smoke-free home. Journey test listing; ships in a top loader.")
                cond = pg.get_by_role("radiogroup", name="Card condition")
                if await cond.count(): await cond.get_by_role("radio").first.click()
                await pg.locator('input[type="file"][aria-label$="file picker"]').set_input_files([f"{D}/a.jpg", f"{D}/b.jpg"])
                await expect(pg.get_by_role("button", name="Remove photo 2")).to_be_visible(timeout=60000)
                bn = pg.get_by_label("Buy Now", exact=True)
                if not await bn.is_checked(): await bn.check()
                await pg.get_by_label("Buy Now price").fill("40")
                mo = pg.get_by_label("Make Offer", exact=True)
                if not await mo.is_checked(): await mo.check()
                await pg.get_by_role("button", name="Publish listing").click()
                try: await expect(pg.get_by_role("button", name="Publishing…")).to_be_visible(timeout=5000); print("      publishing started")
                except Exception: print("      no Publishing state; toasts:", await pg.locator("[data-sonner-toast]").all_inner_texts(), "| alerts:", await pg.get_by_role("alert").all_inner_texts()); await pg.screenshot(path=f"{D}/afterclick.png")
                try: await expect(pg.get_by_test_id("listing-editor")).to_be_hidden(timeout=25000)
                except Exception:
                    print("STATUS:", await pg.get_by_test_id("listing-editor-actions").inner_text(), "| TOASTS:", await pg.locator("[data-sonner-toast]").all_inner_texts()); raise
            except Exception:
                await snap(pg, "create"); raise
            rows = q(f"listings?seller_id=eq.{seller.id}&select=id,title,price,visibility,listing_type,accepts_offers,product_details,shipping_price")
            print("      listing:", [{k: (v if k != "product_details" else {"photos": len((v or {}).get("photos", []))}) for k, v in r.items()} for r in rows])
            check("the form created one listing with the title, $40.00 Buy Now, offers on and two stored photos", len(rows) == 1 and rows[0]["title"] == title and float(rows[0]["price"]) == 40 and rows[0]["accepts_offers"] and len((rows[0]["product_details"] or {}).get("photos", [])) == 2, rows)
            lid = rows[0]["id"]; check("the safety screening published it", rows[0]["visibility"] == "public", rows[0]["visibility"])
            if rows[0]["visibility"] != "public": must(*svc("PATCH", f"/rest/v1/listings?id=eq.{lid}", {"visibility": "public"})); print("      note: screening did not publish the listing; released with the staff credential for the rest of the run")
            # ---- seller edits the price
            try:
                await pg.goto(f"{BASE}/listings/{lid}/edit", wait_until="domcontentloaded"); price = pg.get_by_label("Buy Now price"); await expect(price).to_have_value(re.compile(r"^40(\.0+)?$"), timeout=40000)
                await price.fill("38"); await pg.get_by_role("button", name="Save changes").click()
                await expect(pg.get_by_text("Changes saved").first).to_be_visible(timeout=40000)
            except Exception:
                await snap(pg, "edit"); raise
            check("editing on the form changes the price to $38.00", float(q(f"listings?id=eq.{lid}&select=price")[0]["price"]) == 38, q(f"listings?id=eq.{lid}&select=price"))
            await br.close()
            # ---- buyer finds it, opens it, sends an offer
            br, pg = await page_for(p, buyer.id)
            try:
                await enter(pg, f"/market?q={title.replace(' ', '%20')}", pg.get_by_text(title))
                card = pg.get_by_text(title).first; await expect(card).to_be_visible(timeout=40000); check("the buyer finds the new listing by search", True)
                await pg.goto(f"{BASE}/market/{lid}", wait_until="domcontentloaded"); await expect(pg.get_by_role("heading", name=title).first).to_be_visible(timeout=40000)
                offer = pg.get_by_label("Your offer"); await expect(offer).to_be_visible(timeout=20000); await offer.fill("1"); await pg.get_by_role("button", name="Offer", exact=True).click()
                await expect(pg.get_by_text("Offer must be more than $1").first).to_be_visible(timeout=15000); check("an offer of $1.00 is refused on screen", not q(f"offers?listing_id=eq.{lid}&select=id"), None)
                await offer.fill("30"); await pg.get_by_role("button", name="Offer", exact=True).click(); await expect(pg.get_by_text("Offer sent").first).to_be_visible(timeout=20000)
            except Exception:
                await snap(pg, "offer"); raise
            of = q(f"offers?listing_id=eq.{lid}&select=id,amount,status,buyer_id,expires_at"); check("the $30.00 offer is recorded for this buyer, pending", len(of) == 1 and float(of[0]["amount"]) == 30 and of[0]["status"] == "pending" and of[0]["buyer_id"] == buyer.id, of)
            await br.close()
            # ---- seller counters on the item page
            br, pg = await page_for(p, seller.id)
            try:
                row = pg.get_by_test_id("listing-offer-row"); await enter(pg, f"/market/{lid}", row)
                await expect(row).to_be_visible(timeout=40000); await row.get_by_role("button", name="Counteroffer").click()
                form = pg.get_by_test_id("listing-counter-form"); await form.get_by_placeholder("Your price, e.g. 45.00").fill("25"); send = form.get_by_role("button", name="Send counteroffer")
                check("a counteroffer below the buyer's offer cannot be sent", await send.is_disabled(), None)
                await form.get_by_placeholder("Your price, e.g. 45.00").fill("35"); await send.click(); await expect(row.get_by_text("You countered at $35.00")).to_be_visible(timeout=30000)
            except Exception:
                await snap(pg, "counter"); raise
            of = q(f"offers?id=eq.{of[0]['id']}&select=status,counter_amount,expires_at"); check("the seller's $35.00 counteroffer is recorded with a response window", of[0]["status"] == "countered" and float(of[0]["counter_amount"]) == 35, of)
            await br.close()
            # ---- buyer accepts on the Offers page, the cart carries the agreed price, pays
            br, pg = await page_for(p, buyer.id)
            try:
                mine = pg.get_by_test_id("my-listing-offer"); await enter(pg, "/offers", mine)
                await expect(mine).to_be_visible(timeout=40000); await mine.get_by_role("button", name=re.compile(r"Accept \$35\.00")).click()
                pay = mine.get_by_role("link", name=re.compile(r"Pay Now \$35\.00")); await expect(pay).to_be_visible(timeout=40000)
                await pg.goto(f"{BASE}/cart", wait_until="domcontentloaded"); await expect(pg.get_by_text(title).first).to_be_visible(timeout=40000)
                txt = " ".join((await pg.locator("main, #main-content").first.inner_text()).split()); print("      cart:", txt[:500])
                check("the cart shows the item at the agreed $35.00, not the $38.00 list price", "$35.00" in txt, txt[:400])
                L = q(f"listings?id=eq.{lid}&select=closed_at")[0]; od = q(f"orders?buyer_id=eq.{buyer.id}&select=id,amount,shipping_amount,payment_status,title")
                check("accepting closed the listing for everyone else, and the cart holds one unpaid order at the agreed $35.00", len(od) == 1 and od[0]["payment_status"] != "paid" and round((float(od[0]["amount"]) - float(od[0]["shipping_amount"] or 0)) * 100) == 3500 and L["closed_at"] is not None, (od, L))
                await pg.get_by_test_id("cart-checkout").click()
                dl = pg.get_by_role("region", name="Choose delivery"); go = dl.get_by_role("button", name=re.compile("Continue")); await expect(go).to_be_enabled(timeout=60000)
                opts = [" ".join(t.split()) for t in await dl.locator("label").all_inner_texts()]; print("      delivery choices:", opts[:6])
                check("the buyer is offered carrier delivery choices with prices before paying", len(opts) >= 2 and all("$" in o or "Free" in o for o in opts), opts)
                radios = dl.get_by_role("radio"); await radios.nth(1).check(); chosen = opts[1]; await go.click()
                totals = await pay_embedded(pg); print("      chosen:", chosen, "| paid in the test form:", totals[:4])
            except Exception:
                await snap(pg, "pay"); raise
            await br.close()
        o = q(f"orders?buyer_id=eq.{buyer.id}&select=*")[0]
        check("returning from the payment form alone does not mark the order paid", o["payment_status"] != "paid", o["payment_status"])
        ev = genuine_event("checkout.session.completed", lambda s: o["id"] in json.dumps(s.get("metadata") or {}))
        check("the provider holds a genuine completed-checkout event for this order", ev is not None, None)
        if ev:
            codes = [deliver(ev), deliver(ev)]; o = q(f"orders?id=eq.{o['id']}&select=*")[0]; pi = stripe("GET", f"/v1/payment_intents/{ev['data']['object']['payment_intent']}")
            item = round((float(o["amount"]) - float(o["shipping_amount"] or 0)) * 100)
            check("the genuine event, delivered twice, settles the order once; the card paid exactly the recorded total", codes == [200, 200] and o["payment_status"] == "paid" and pi["amount_received"] == o["final_charged_total_cents"], (codes, o["payment_status"], pi["amount_received"], o["final_charged_total_cents"]))
            check("item $35.00 = commission + seller earnings + seller-paid processing, to the cent", item == 3500 and round(float(o["commission_amount"]) * 100) + round(float(o["seller_payout_amount"]) * 100) + (o["seller_processing_fee_cents"] or 0) == item, (o["commission_amount"], o["seller_payout_amount"], o["seller_processing_fee_cents"]))
            led = q(f"platform_revenue?order_id=eq.{o['id']}&select=kind,amount_cents"); check("commission is in the company ledger once", sum(1 for x in led if x["kind"] == "marketplace_commission") == 1, led)
            rf = stripe("POST", "/v1/refunds", {"payment_intent": pi["id"]}); print("      tidy-up: test payment returned:", rf.get("status"))
    finally:
        print("      test seller label restored:", restore(D))
    done()
if __name__ == "__main__": asyncio.run(main())
