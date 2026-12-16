#!/usr/bin/env python3
"""PB Trade on screen: two real members in real browsers accept, ship, confirm receipt, and the items appear in the other
member's Vault. Draft backend only; no money moves, no label is bought."""
import asyncio, os, sys, uuid, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
async def page_for(b, m):
    subprocess.run(["lovable", "auth-session", "--user", m.id, "--json"], capture_output=True, check=True)
    ctx = await signed_in_context(b, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
    await pg.goto("http://localhost:8080/trades", wait_until="domcontentloaded")
    gate = pg.get_by_label("Beta password")   # ordinary members always pass the beta gate once their sign-in has loaded
    await expect(gate).to_be_visible(timeout=40000)
    await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
    await expect(pg.get_by_role("tab", name="History").or_(pg.get_by_role("button", name="I Agree & Continue")).first).to_be_visible(timeout=30000)
    agree = pg.get_by_role("button", name="I Agree & Continue")   # first-visit agreement for a new member
    await expect(agree).to_be_visible(timeout=30000)
    for c in await pg.get_by_role("checkbox").all(): await c.check()
    await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
    try: await expect(pg.get_by_role("tab", name="History")).to_be_visible(timeout=30000)
    except AssertionError:
        print((await pg.locator("body").aria_snapshot())[:2500]); raise
    return pg
async def main():
    run = uuid.uuid4().hex[:8]; a = Member("ann", run, ADDRESS); b = Member("bob", run, ADDRESS)
    mk = lambda m, n: must(*m.rest("POST", "vault_cards?select=id", {"user_id": m.id, "name": n, "visibility": "public", "accept_trades": True}))[0]["id"]
    an, bn = f"Screen {run} Ann card", f"Screen {run} Bob card"; a1 = mk(a, an); b1 = mk(b, bn)
    b.rest("POST", "vault_settings?on_conflict=user_id", {"user_id": b.id, "visibility": "public"})
    s, t = a.rpc("trade_create", {"p_to": b.id, "p_from_cards": [a1], "p_to_cards": [b1], "p_cash": 0, "p_direction": "none", "p_message": "Swap?", "p_parent": None}); assert s == 200, t
    own = lambda c: svc("GET", f"/rest/v1/vault_cards?id=eq.{c}&select=user_id,is_sold")[1][0]
    async with async_playwright() as p:
        br = await p.chromium.launch(headless=True)
        pb = await page_for(br, b)
        try:
            await expect(pb.get_by_text(an).first).to_be_visible(timeout=20000)
            await pb.get_by_role("button", name="Accept", exact=True).click()
        except Exception:
            await pb.screenshot(path="/tmp/browser/trade/fail.png"); print((await pb.locator("body").aria_snapshot())[-2500:]); raise
        await pb.get_by_role("tab", name="Active").click()
        await expect(pb.get_by_role("button", name="Save shipment")).to_be_visible(timeout=20000)
        check("on screen: Bob accepts the offer and the trade moves to Active", True)
        check("after acceptance both items are still with their owners", own(a1)["user_id"] == a.id and own(b1)["user_id"] == b.id and not own(a1)["is_sold"])
        async def ship(pg, carrier, tracking):
            await pg.get_by_role("tab", name="Active").click()
            await pg.get_by_label("Your carrier").fill(carrier); await pg.get_by_label("Your tracking number").fill(tracking)
            await pg.get_by_role("button", name="Save shipment").click()
            await expect(pg.get_by_text(f"{carrier} · {tracking}")).to_be_visible(timeout=20000)
        await ship(pb, "UPS", "1Z999AA10123456799")
        pa = await page_for(br, a)
        await ship(pa, "USPS", "9400100000000000000099")
        check("on screen: both members save their shipment with carrier and tracking", True)
        check("after shipping both items are still with their owners", own(a1)["user_id"] == a.id and own(b1)["user_id"] == b.id and not own(b1)["is_sold"])
        async def receive(pg):
            await pg.reload(wait_until="domcontentloaded"); await expect(pg.get_by_role("tab", name="Active")).to_be_visible(timeout=30000)
            await pg.get_by_role("tab", name="Active").click()
            await pg.get_by_role("button", name="Confirm received cards").click()
            await expect(pg.get_by_text("move to each other’s Vaults")).to_be_visible()
            await pg.get_by_role("button", name="Confirm receipt", exact=True).click()
        await receive(pa)
        await expect(pa.get_by_role("button", name="Receipt confirmed")).to_be_visible(timeout=20000)
        check("one confirmation alone moves nothing", own(a1)["user_id"] == a.id and not own(a1)["is_sold"] and not own(b1)["is_sold"])
        await receive(pb)
        await pb.get_by_role("tab", name="History").click()
        await expect(pb.get_by_text("The traded items are now in each member’s Vault.")).to_be_visible(timeout=20000)
        check("on screen: after the second confirmation the trade shows as complete, with the Vault message", True)
        tr = svc("GET", f"/rest/v1/vault_trade_transfers?trade_id=eq.{t}&select=source_card_id,to_owner")[1]
        check("both items moved, once each", sorted((x["source_card_id"], x["to_owner"]) for x in tr) == sorted([(a1, b.id), (b1, a.id)]), tr)
        for pg, got, gave, who in ((pa, bn, an, "Ann"), (pb, an, bn, "Bob")):
            await pg.goto("http://localhost:8080/vault", wait_until="domcontentloaded")
            await expect(pg.get_by_text(got).first).to_be_visible(timeout=30000)
            await expect(pg.get_by_text(gave)).to_have_count(0)
            check(f"on screen: {who}'s Vault shows the item received and no longer the item traded away", True)
        await pa.screenshot(path="/tmp/browser/trade/ann-vault.png")
        await br.close()
    done()
asyncio.run(main())
