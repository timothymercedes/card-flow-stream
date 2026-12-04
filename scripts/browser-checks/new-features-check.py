import asyncio, json, re, time
from pathlib import Path
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context

SHOTS = Path(__file__).parent / "screenshots"; SHOTS.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=20_000)
BASE = "http://localhost:8080"
QUERY = f"zzcheck{int(time.time())}"
STAND_INS = [{"id": f"bbbbbbbb-0000-4000-8000-00000000000{i}", "title": f"Stand-in item {i}", "price": 5 + i, "image_url": None, "department": "collectibles", "is_auction": False, "product_details": {}} for i in range(1, 5)]

async def open_first_listing(page):
    await page.goto(f"{BASE}/market", wait_until="domcontentloaded")
    first = page.locator('a[href^="/market/"]').first
    await expect(first).to_be_visible()
    await first.click()
    await expect(page).to_have_url(re.compile(r"/market/[0-9a-f-]{36}"))
    await expect(page.get_by_text("Price", exact=True).first).to_be_visible()
    return page.url.rsplit("/", 1)[-1].split("?")[0]

async def recommendations(page, who):
    # Today the Marketplace has a single public item, so there is nothing else to recommend.
    current = await open_first_listing(page)
    await expect(page.get_by_text("You may also like")).to_have_count(0)
    print(f"{who} rec-a ok: with no other public items the product page shows no empty 'You may also like' row")
    # Same page with stand-in search results served to this browser only (the item itself + one repeat included).
    async def rpc(route):
        body = {"items": [{**STAND_INS[0], "id": current}, STAND_INS[0], STAND_INS[1], STAND_INS[0], STAND_INS[2], STAND_INS[3]], "total": 6}
        await route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
    await page.route("**/rest/v1/rpc/search_marketplace*", rpc)
    await page.reload(wait_until="domcontentloaded")
    rec = page.get_by_role("region", name="You may also like")
    await expect(rec).to_be_visible()
    links = rec.locator('a[href^="/market/"]')
    await expect(links).to_have_count(4)
    hrefs = await links.evaluate_all("els => els.map(e => e.getAttribute('href'))")
    assert all(current not in h for h in hrefs), hrefs
    assert len(set(hrefs)) == 4, hrefs
    await rec.screenshot(path=str(SHOTS / f"{who}_recommendations.png"))
    print(f"{who} rec-b ok: with other items available it shows 4 related items, never the item itself, no repeats")
    await page.unroute("**/rest/v1/rpc/search_marketplace*")

async def signed_out(browser):
    ctx = await browser.new_context(viewport={"width": 1280, "height": 1800})
    page = await ctx.new_page()
    page.on("pageerror", lambda e: print("PAGEERROR(out):", e))
    try:
        await page.goto(f"{BASE}/saved-searches", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="Saved searches")).to_be_visible()
        await expect(page.get_by_text("to see your saved searches.")).to_be_visible()
        await expect(page.get_by_role("button", name="Remove saved search")).to_have_count(0)
        print("out 1 ok: signed-out visitor sees the sign-in prompt and no saved searches")
        await page.goto(f"{BASE}/market", wait_until="domcontentloaded")
        save = page.get_by_role("button", name="Save search and get alerts")
        await expect(save).to_be_visible()
        await save.click()
        await expect(page.get_by_text("Sign in to save searches and get alerts.")).to_be_visible()
        print("out 2 ok: Save search asks a signed-out visitor to sign in")
        await recommendations(page, "out")
        await page.goto(f"{BASE}/store", wait_until="domcontentloaded")
        await expect(page.get_by_text("Sign in to manage your seller account.")).to_be_visible()
        await expect(page.get_by_text("Print labels together")).to_have_count(0)
        print("out 4 ok: signed-out visitor sees no label printing panel; landed on", page.url)
    except Exception:
        print("FAILED(out) at", page.url); print((await page.locator("body").aria_snapshot())[:5000]); await page.screenshot(path=str(SHOTS / "failure_out.png")); raise
    await ctx.close()

async def signed_in(browser):
    ctx = await signed_in_context(browser, viewport={"width": 1280, "height": 1800})
    page = await ctx.new_page()
    page.on("pageerror", lambda e: print("PAGEERROR(in):", e))
    try:
        await page.goto(f"{BASE}/saved-searches", wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="Saved searches")).to_be_visible()
        await expect(page.get_by_role("button", name="Help")).to_be_visible()
        await expect(page.get_by_text("to see your saved searches.")).to_have_count(0)
        print("in 1 ok: signed-in owner sees the saved-searches page without a sign-in prompt")
        await page.goto(f"{BASE}/market?q={QUERY}", wait_until="domcontentloaded")
        save = page.get_by_role("button", name="Save search and get alerts")
        await expect(save).to_be_visible()
        await save.click()
        await expect(page.get_by_text("Search saved")).to_be_visible()
        print("in 2 ok: search saved from the Marketplace")
        await page.goto(f"{BASE}/saved-searches", wait_until="domcontentloaded")
        row = page.get_by_role("listitem").filter(has_text=QUERY)
        await expect(row).to_have_count(1)
        await expect(row.get_by_role("link")).to_have_attribute("href", re.compile(rf"/market\?.*q={QUERY}"))
        print("in 3 ok: the saved search is listed once and links back to the same search")
        await row.get_by_role("button", name="Turn alerts off").click()
        await expect(row.get_by_role("button", name="Turn alerts on")).to_have_attribute("aria-pressed", "false")
        await page.reload(wait_until="domcontentloaded")
        row = page.get_by_role("listitem").filter(has_text=QUERY)
        await expect(row.get_by_role("button", name="Turn alerts on")).to_be_visible()
        print("in 4 ok: alerts turned off and still off after reloading")
        await row.get_by_role("button", name="Turn alerts on").click()
        await expect(row.get_by_role("button", name="Turn alerts off")).to_have_attribute("aria-pressed", "true")
        print("in 5 ok: alerts turned back on")
        await row.screenshot(path=str(SHOTS / "in_saved_row.png"))
        await row.get_by_role("button", name="Remove saved search").click()
        await expect(page.get_by_role("listitem").filter(has_text=QUERY)).to_have_count(0)
        await page.reload(wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="Saved searches")).to_be_visible()
        await expect(page.get_by_role("button", name="Help")).to_be_visible()
        await expect(page.get_by_role("listitem").filter(has_text=QUERY)).to_have_count(0)
        print("in 6 ok: saved search removed and still gone after reloading (test data cleaned up)")
        await recommendations(page, "in")

        # Seller Hub label printing: stand-in orders are served to this browser only; nothing is written.
        base = {"status": "pending", "payment_status": "paid", "amount": 10, "shipping_amount": 1, "created_at": "2026-12-01T00:00:00Z"}
        fake = [
            {**base, "id": "aaaaaaaa-0000-4000-8000-000000000001", "order_number": "PBL-TEST-1", "title": "Test order one", "label_url": "https://labels.invalid/one.pdf"},
            {**base, "id": "aaaaaaaa-0000-4000-8000-000000000002", "order_number": "PBL-TEST-2", "title": "Test order two", "label_url": "https://labels.invalid/two.pdf"},
            {**base, "id": "aaaaaaaa-0000-4000-8000-000000000003", "order_number": "PBL-TEST-3", "title": "Same label as two", "label_url": "https://labels.invalid/two.pdf"},
            {**base, "id": "aaaaaaaa-0000-4000-8000-000000000004", "order_number": "PBL-TEST-4", "title": "No label yet", "label_url": None},
        ]
        async def orders_route(route):
            req = route.request
            if req.method == "GET" and "seller_id=eq." in req.url:
                await route.fulfill(status=200, content_type="application/json", body=json.dumps(fake))
            elif req.method in ("GET", "HEAD"):
                await route.continue_()
            else:
                await route.abort()  # never let this check write an order
        await page.route("**/rest/v1/orders*", orders_route)
        await page.add_init_script("window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return {}; };")
        await page.goto(f"{BASE}/store", wait_until="domcontentloaded")
        panel = page.get_by_role("button", name=re.compile("Print labels together"))
        await expect(panel).to_be_visible()
        await expect(panel).to_contain_text("2 ready")
        await panel.click()
        box = panel.locator("xpath=..")
        boxes = box.get_by_role("checkbox")
        await expect(boxes).to_have_count(2)
        await expect(box.get_by_text("PBL-TEST-3")).to_have_count(0)
        await expect(box.get_by_text("PBL-TEST-4")).to_have_count(0)
        await expect(box.get_by_role("button", name="Open 2 labels to print")).to_be_visible()
        await box.screenshot(path=str(SHOTS / "in_label_panel.png"))
        print("in 8 ok: Seller Hub offers 2 labels (the repeated label file and the order without a label are left out)")
        await boxes.nth(1).uncheck()
        await expect(box.get_by_role("button", name="Open 1 label to print")).to_be_visible()
        await boxes.nth(0).uncheck()
        await expect(box.get_by_role("button", name="Open 0 labels to print")).to_be_disabled()
        await boxes.nth(0).check(); await boxes.nth(1).check()
        await box.get_by_role("button", name="Open 2 labels to print").click()
        opened = await page.evaluate("window.__opened")
        assert opened == ["https://labels.invalid/one.pdf", "https://labels.invalid/two.pdf"], opened
        await expect(box.get_by_role("alert")).to_have_count(0)
        print("in 9 ok: choosing labels changes the count; pressing the button opens exactly the 2 chosen label files")
        await page.evaluate("window.open = (u) => null")
        await box.get_by_role("button", name="Open 2 labels to print").click()
        await expect(box.get_by_role("alert")).to_contain_text("Your browser stopped 2 labels from opening")
        print("in 10 ok: a blocked pop-up is explained to the seller")
    except Exception:
        print("FAILED(in) at", page.url); print((await page.locator("body").aria_snapshot())[:6000]); await page.screenshot(path=str(SHOTS / "failure_in.png")); raise
    await ctx.close()

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        await signed_out(browser)
        await signed_in(browser)
        await browser.close()
asyncio.run(main())
