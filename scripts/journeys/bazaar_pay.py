#!/usr/bin/env python3
"""PB Bazaar Buy Now in the app as the signed-in buyer: address, live stock/price/tax recheck, test payment. Draft, TEST mode."""
import asyncio, os, json, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
from pay_form import pay_embedded
D = "/tmp/browser/bazaarj"; fx = json.load(open(f"{D}/fx.json")); out = {}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
        try:
            await pg.goto(f"http://localhost:8080/bazaar/checkout?product={fx['product']}&variant={fx['variant']}&qty=2", wait_until="domcontentloaded")
            await expect(pg.get_by_label("Beta password")).to_be_visible(timeout=20000)
            await pg.get_by_label("Beta password").fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click()
            go = pg.get_by_role("button", name="Continue to payment"); await expect(go).to_be_enabled(timeout=60000)
            out["summary"] = (await pg.locator("#main-content").inner_text())[:700]
            agree = pg.get_by_role("button", name="I Agree & Continue")
            try: await expect(agree).to_be_visible(timeout=8000)
            except AssertionError: pass
            if await agree.count():
                for c in await pg.get_by_role("checkbox").all(): await c.check()
                await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
            for label, value in (("Full name", "Test Buyer"), ("Street address", "1 Centre St"), ("City", "New York"), ("State (e.g. CA)", "NY"), ("ZIP code", "10007")):
                await pg.get_by_label(label, exact=True).fill(value)
            streak = pg.get_by_role("dialog").get_by_role("button", name="Close")   # the daily login reward can open over the page
            try: await expect(streak).to_be_visible(timeout=4000); await streak.click(); await expect(streak).to_be_hidden()
            except AssertionError: pass
            try: await go.click(timeout=8000)
            except Exception as e:
                print("CLICK", str(e)[-900:]); d = pg.get_by_role("dialog"); print("DIALOGS", await d.count(), (await d.first.inner_text())[:400] if await d.count() else "")
                raise
            await expect(pg.get_by_role("region", name="Payment")).to_be_visible(timeout=90000)
            out["form_total"] = await pay_embedded(pg, "**/bazaar/orders/**")
            out["return_url"] = pg.url
            await expect(pg.locator("#main-content")).to_contain_text(re.compile("order|paid|confirm|thank", re.I), timeout=60000)
            out["return_text"] = (await pg.locator("#main-content").inner_text())[:600]
        except Exception as e:
            out["err"] = str(e)[:500]; out["page"] = (await pg.locator("body").aria_snapshot())[:2500]
        json.dump(out, open(f"{D}/pay_out.json", "w")); print(json.dumps(out)[:2200]); await b.close()
asyncio.run(main())
