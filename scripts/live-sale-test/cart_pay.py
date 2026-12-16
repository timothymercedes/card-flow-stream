import asyncio, os, json, re
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
D=os.environ.get("LS_DIR","/tmp/browser/mkt"); os.chdir(D)
fx=json.load(open("fx.json")); out={}
# Marketplace cart to a paid test payment in the real payment form, as the signed-in test buyer. Draft only.
async def checkout_frame(page):
    for _ in range(60):
        for frame in page.frames:
            if "stripe" in frame.url and await frame.get_by_role("button", name=re.compile("^Pay$")).count(): return frame
        await asyncio.sleep(1)
    raise AssertionError("payment form did not render")
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True); ctx=await signed_in_context(b, viewport={"width":1280,"height":1800}); pg=await ctx.new_page()
        try:
            await pg.goto("http://localhost:8080/cart", wait_until="domcontentloaded")
            await expect(pg.get_by_label("Beta password")).to_be_visible(timeout=20000)
            await pg.get_by_label("Beta password").fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click()
            await expect(pg.get_by_label("Beta password")).to_be_hidden(timeout=20000)
            await expect(pg.get_by_role("heading", name="My Cart")).to_be_visible(timeout=45000)
            agree = pg.get_by_role("heading", name="One quick check before you continue")
            try: await expect(agree).to_be_visible(timeout=8000)
            except AssertionError: pass
            if await agree.count():
                for c in await pg.get_by_role("checkbox").all(): await c.check()
                await pg.get_by_role("button", name="I Agree & Continue").click()
                await expect(agree).to_be_hidden(timeout=20000)
            d = pg.get_by_role("button", name="Let's go")
            if await d.count(): await d.click()
            btn = pg.get_by_role("button", name=re.compile(r"^(Checkout|Pay Now) \$"))
            await expect(btn).to_be_visible(timeout=45000)
            out["summary"] = await pg.get_by_role("complementary", name="Order summary").inner_text()
            out["button"] = await btn.inner_text()
            await btn.click()
            region = pg.get_by_role("region", name="Choose delivery")
            await expect(region).to_be_visible(timeout=60000)
            out["delivery"] = (await region.inner_text())[:600]
            await pg.screenshot(path="delivery.png")
            go = region.get_by_role("button", name=re.compile(r"^Continue (with existing shipping|to test payment)$"))
            await expect(go).to_be_enabled(timeout=150000)
            out["delivery"] = (await region.inner_text())[:900]
            await go.click()
            frame = await checkout_frame(pg)
            await pg.screenshot(path="form.png")
            out["notice"] = await pg.get_by_text(re.compile("Test mode")).first.inner_text()
            usd = frame.get_by_role("button", name=re.compile(r"^US \$"))
            if await usd.count(): await usd.first.click()
            await frame.get_by_role("button", name="Pay with card", exact=True).dispatch_event("click")
            try: await expect(frame.get_by_label("Card number", exact=True)).to_be_visible(timeout=15000)
            except Exception:
                print("FRAME", (await frame.locator("body").aria_snapshot())[:2500]); raise
            email = frame.locator('input[name="email"]')
            if await email.count() and not await email.input_value(): await email.fill("checkout-test@example.com")
            await frame.get_by_label("Card number", exact=True).fill("4242424242424242")
            await frame.get_by_label("Expiration", exact=True).fill("1230")
            await frame.get_by_role("textbox", name=re.compile("CVC")).fill("123")
            name = frame.get_by_placeholder("Full name on card")
            if await name.count(): await name.fill("Test Buyer")
            country = frame.locator('select[name="billingCountry"]')
            if await country.count(): await country.select_option("US")
            postal = frame.locator('input[name="billingPostalCode"]')
            if await postal.count(): await postal.fill("10007")
            if os.environ.get("LS_PROTECT"): pass
            out["form_total"] = [t for t in await frame.get_by_text(re.compile(r"\$\d+\.\d\d")).all_inner_texts()][:8]
            pay = frame.get_by_role("button", name="Pay", exact=True)
            # The provider ignores a click until its button reports the form complete.
            await frame.wait_for_selector('[data-testid="hosted-payment-submit-button"].SubmitButton--complete', timeout=45000)
            await pay.scroll_into_view_if_needed(); await pay.click()
            await pg.wait_for_url("**/checkout/return?**", timeout=90000)
            out["return_url"] = re.sub(r"cs_test_[A-Za-z0-9]+", lambda m: m.group(0), pg.url)
            await expect(pg.locator("#main-content")).to_contain_text(re.compile("confirmed|paid|Thank", re.I), timeout=60000)
            out["return_text"] = (await pg.locator("#main-content").inner_text())[:700]
            await pg.screenshot(path="return.png")
            json.dump(out, open("pay_out.json","w")); print(json.dumps(out)[:1800])
        except Exception as e:
            print("ERR", str(e)[:400]); s=await pg.locator("#main-content").aria_snapshot(); print(s[:2500]); await pg.screenshot(path="err.png")
        await b.close()
asyncio.run(main())
