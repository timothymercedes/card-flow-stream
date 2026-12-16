#!/usr/bin/env python3
"""A new Marketplace listing, created by an approved seller under the database's own listing rules, seen on screen by another
member: Marketplace search, the item page and the seller's store. A non-seller's listing is refused. Draft backend."""
import sys, os, json, uuid, asyncio, subprocess, re
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
PHOTOS = ["https://images.pokemontcg.io/base1/4.png", "https://images.pokemontcg.io/base1/4_hires.png"]
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("lvs", run, SELLER); buyer = Member("lvb", run, ADDRESS); plain = Member("lvp", run, ADDRESS)
    title = f"Zapdos holo test {run}"; body = {"title": title, "category": "pokemon", "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "shipping_price": 4, "price": 25, "listing_type": "buy_now"}
    s, r = plain.rest("POST", "listings", {**body, "seller_id": plain.id}); check("a member who is not an approved seller cannot create a listing", s >= 400, (s, r))
    s, r = seller.rest("POST", "listings", {**body, "seller_id": buyer.id}); check("a seller cannot create a listing in someone else's name", s >= 400, (s, r))
    s, r = seller.rest("POST", "listings", {**body, "seller_id": seller.id, "image_url": None, "back_image_url": None, "product_details": {}}); check("a listing without real photos is refused", s >= 400, (s, r))
    s, r = seller.rest("POST", "listings", {**body, "seller_id": seller.id}); check("an approved seller creates a fixed-price listing with photos", s == 201, (s, r)); lid = r[0]["id"]
    uname = svc("GET", f"/rest/v1/profiles?id=eq.{seller.id}&select=username")[1][0]["username"]
    subprocess.run(["lovable", "auth-session", "--user", buyer.id, "--json"], capture_output=True, check=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
        async def step(name, url, locate):
            try:
                await pg.goto("http://localhost:8080" + url, wait_until="domcontentloaded")
                gate = pg.get_by_label("Beta password")
                if name.startswith("Marketplace"):
                    await expect(gate).to_be_visible(timeout=40000); await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
                    agree = pg.get_by_role("button", name="I Agree & Continue"); await expect(agree).to_be_visible(timeout=30000)
                    box = agree.locator("xpath=ancestor::div[.//input[@type='checkbox'] or .//*[@role='checkbox']][1]")
                    for c in await box.get_by_role("checkbox").all(): await c.check()
                    await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
                await expect(locate()).to_be_visible(timeout=40000); check("on screen: " + name, True)
            except Exception as e:
                check("on screen: " + name, False, str(e)[:200] + " || " + (await pg.locator("main, #main-content").first.inner_text())[:300])
        await step("Marketplace search finds the new listing by its title", f"/market?q={title.replace(' ', '%20')}", lambda: pg.get_by_text(title).first)
        await step("the item page opens with its price and a way to buy", f"/market/{lid}", lambda: pg.get_by_role("heading", name=title).first)
        txt = await pg.locator("main, #main-content").first.inner_text(); check("the item page shows $25.00 and Add to Cart / Buy Now", "25" in txt and re.search(r"add to cart|buy now", txt, re.I), txt[:300])
        await step("the seller's store shows the listing", f"/store/{uname}", lambda: pg.get_by_text(title).first)
        await b.close()
    s, r = seller.rest("PATCH", f"listings?id=eq.{lid}&select=id", {"price": 22}); check("the seller can change their own price", s < 300 and svc("GET", f"/rest/v1/listings?id=eq.{lid}&select=price")[1][0]["price"] == 22, (s, r))
    s, r = buyer.rest("PATCH", f"listings?id=eq.{lid}&select=id", {"price": 1}); check("another member cannot", svc("GET", f"/rest/v1/listings?id=eq.{lid}&select=price")[1][0]["price"] == 22, (s, r))
    done()
asyncio.run(main())
