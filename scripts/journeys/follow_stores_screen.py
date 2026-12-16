#!/usr/bin/env python3
"""Following Stores on a phone-width browser (390 x 844): a fresh approved seller with no design record opens, edits,
saves and publishes the store; a follower finds the tab, its unread marker, cards, filters, layout rating and store
management. This is a phone-width web browser, NOT an iPhone or Android device. Draft data only."""
import sys, os, uuid, asyncio, re, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from market_screen import through_gates
from follow_stores import item, events, look  # noqa: F401  (follow_stores runs its own checks first)
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
BASE = "http://localhost:8080"
async def phone(p, user_id):
    subprocess.run(["lovable", "auth-session", "--user", user_id, "--json"], capture_output=True, check=True)
    br = await p.chromium.launch(headless=True); ctx = await signed_in_context(br, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True); pg = await ctx.new_page()
    pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:300])); return br, ctx, pg
async def main():
    run = uuid.uuid4().hex[:8]
    seller = Member("fps", run, {**SELLER, "shop_name": f"Phone Shop {run}"}); fan = Member("fpf", run); accept_agreements(seller, seller=True); accept_agreements(fan)
    uname = svc("GET", f"/rest/v1/profiles?id=eq.{seller.id}&select=username")[1][0]["username"]
    must(*fan.rest("POST", "follows", {"follower_id": fan.id, "followee_id": seller.id})); fan.rpc("following_stores_mark_seen", {})
    async with async_playwright() as p:
        br, ctx, pg = await phone(p, seller.id)
        try:
            await pg.goto(BASE + "/store-editor", wait_until="domcontentloaded")
            bio = pg.get_by_label("Store description", exact=True); await through_gates(pg, bio)
            check("a fresh approved seller with no design record opens the Store Editor at phone width", look(seller) == [] and await bio.is_visible(), look(seller))
            await bio.fill(f"Cards and sealed boxes {run}"); await expect(pg.get_by_text("Draft saved · not published yet")).to_be_visible(timeout=30000)
            check("the edit is saved as a private draft, with no activity created", events(seller) == [] and look(seller)[0]["published_at"] is None, look(seller))
            wide = await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            check("the editor fits the phone width (no sideways scrolling)", not wide, wide)
            await pg.get_by_role("button", name="Save Changes", exact=True).click(); await expect(pg.get_by_text("Your store design is published.")).to_be_visible(timeout=30000)
            ev = events(seller, "store_update"); prof = svc("GET", f"/rest/v1/profiles?id=eq.{seller.id}&select=bio")[1][0]
            check("publishing from the phone-width editor works and creates exactly one first-publication activity", len(ev) == 1 and ev[0]["first_publication"] and prof["bio"] == f"Cards and sealed boxes {run}", (ev, prof))
            pages = len(ctx.pages); await pg.get_by_role("button", name="Preview as Buyer", exact=True).click(); await pg.wait_for_url(re.compile(r"/seller/" + uname + r"\?preview=draft"), timeout=30000)
            check("Preview as Buyer opens in the same view on a phone (no second window that would lose the sign-in)", len(ctx.pages) == pages, len(ctx.pages))
            await expect(pg.get_by_text(f"Phone Shop {run}").first).to_be_visible(timeout=30000)
            await pg.goto(BASE + "/store-editor", wait_until="domcontentloaded"); await expect(bio).to_be_visible(timeout=40000)
            await bio.fill(f"Now with graded cards {run}"); tick = pg.get_by_label("Announce this update to followers"); await expect(tick).to_be_visible(timeout=20000); await tick.check()
            await expect(pg.get_by_text("Draft saved · not published yet")).to_be_visible(timeout=30000)
            await pg.get_by_role("button", name="Save Changes", exact=True).click(); await expect(pg.get_by_text("Your store design is published.")).to_be_visible(timeout=30000)
            check("a later save the same day publishes the change and adds no second announcement", len(events(seller, "store_update")) == 1 and svc("GET", f"/rest/v1/profiles?id=eq.{seller.id}&select=bio")[1][0]["bio"].startswith("Now with"), events(seller))
        except Exception:
            print((await pg.locator("body").aria_snapshot())[-2500:]); raise
        finally: await br.close()
        a = item(seller, f"Phone card A {run}", 20); item(seller, f"Phone card B {run}", 12); must(*seller.rest("PATCH", f"listings?id=eq.{a['id']}", {"price": 15}))
        br, ctx, pg = await phone(p, fan.id)
        try:
            await pg.goto(BASE + "/feed", wait_until="domcontentloaded")
            menu = pg.get_by_role("navigation", name="Community"); tab = menu.get_by_role("button", name=re.compile("^Following Stores")).filter(visible=True)
            badge = pg.get_by_test_id("stores-unread").filter(visible=True); await through_gates(pg, badge)
            names = [" ".join(t.split()) for t in await menu.get_by_role("button").filter(visible=True).all_inner_texts()]
            check("on the phone the Community menu shows Following Stores right after Following", [n.rstrip("0123456789 +") for n in names][:3] == ["Feed", "Following", "Following Stores"], names)
            await expect(badge).to_have_text("3", timeout=30000)
            check("the tab shows an unread marker for the three new store activities", True)
            await tab.click(); box = pg.get_by_test_id("following-stores"); cards = box.get_by_test_id("store-activity"); await expect(cards).to_have_count(3, timeout=30000)
            kinds = [await c.get_attribute("data-kind") for c in await cards.all()]
            check("the follower sees the price drop, the grouped new items and the store update, newest first", kinds == ["price_drop", "new_arrivals", "store_update"], kinds)
            await expect(pg.get_by_role("textbox", name="Write a post")).to_be_hidden()
            t = " ".join((await box.inner_text()).split())
            check("cards show the real store name, handle, prices and saving", f"Phone Shop {run}" in t and "@" + uname in t and "$15.00" in t and "$20.00" in t and "25% off" in t and f"Phone Shop {run} added 2 new items." in t and "just published its store design" in t, t[:700])
            await expect(badge).to_have_count(0); check("opening the tab clears the unread marker", fan.rpc("following_stores_unread", {})[1] == 0)
            await box.get_by_role("button", name="Price Drops", exact=True).click(); await expect(cards).to_have_count(1, timeout=20000)
            link = await cards.first.get_by_role("link").last.get_attribute("href")
            check("the Price Drops filter shows only the price drop, and it opens the exact listing", link == "/market/" + a["id"], link)
            await box.get_by_role("button", name="Live Shows", exact=True).click(); await expect(box.get_by_text("Nothing here yet")).to_be_visible(timeout=20000)
            await box.get_by_role("button", name="Store Updates", exact=True).click(); await expect(cards).to_have_count(1, timeout=20000)
            await cards.first.get_by_role("button", name="5 of 5 stars", exact=True).click(); await expect(cards.first.get_by_test_id("layout-rating-summary")).to_have_text("5.0 from 1 ratings", timeout=20000)
            saved = svc("GET", f"/rest/v1/store_layout_ratings?seller_id=eq.{seller.id}&select=rater_id,rating,design_version")[1]
            check("the follower rates the layout from the card and the rating is saved once", len(saved) == 1 and saved[0]["rating"] == 5 and saved[0]["rater_id"] == fan.id, saved)
            await box.get_by_role("button", name="Manage stores", exact=True).click(); dlg = pg.get_by_role("dialog"); await expect(dlg.get_by_test_id("followed-store")).to_have_count(1, timeout=20000)
            sw = dlg.get_by_role("switch", name=f"Phone Shop {run}: Lowers a price", exact=True); await expect(sw).to_be_checked(); await sw.click(); await expect(sw).not_to_be_checked(timeout=20000)
            f = svc("GET", f"/rest/v1/follows?follower_id=eq.{fan.id}&select=notify_price_drop,notify_on_live")[1][0]
            check("Manage stores lists the followed store and its alert switch really saves", f == {"notify_price_drop": False, "notify_on_live": True}, f)
            wide = await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"); check("the tab and its dialog fit the phone width", not wide, wide)
            await pg.keyboard.press("Escape"); await expect(dlg).to_be_hidden()
            await cards.first.get_by_role("link", name="Visit store").click(); await pg.wait_for_url(re.compile(r"/seller/" + uname + "$"), timeout=30000)
            await expect(pg.get_by_test_id("layout-rating").first).to_be_visible(timeout=40000)
            check("Visit store opens the real store page, which shows the layout rating", "Your layout rating" in await pg.get_by_test_id("layout-rating").first.inner_text())
            await pg.goto(BASE + "/feed", wait_until="domcontentloaded"); post = pg.get_by_text(re.compile(f"Phone Shop {run} .* just published its store design")).first
            await expect(post).to_be_visible(timeout=40000); check("the general Community Feed still shows the store's announcement once", await pg.get_by_text(re.compile(f"Phone Shop {run} .* just published its store design")).count() == 1)
        except Exception:
            print((await pg.locator("body").aria_snapshot())[-3000:]); raise
        finally: await br.close()
    done()
if __name__ == "__main__": asyncio.run(main())
