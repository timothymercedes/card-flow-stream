#!/usr/bin/env python3
"""PB Bazaar fulfilment on screen: staff approve, mark shipped (carrier + tracking), mark delivered and return part of the
payment from the staff page in a real browser; the shopper then sees the tracking and the refund on their order page.
One real test payment made in the browser and settled by the provider's GENUINE event. No supplier is contacted."""
import asyncio, os, sys, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from bazaar_after import paid_order, O, refunds
from market_screen import through_gates
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
ANS = [("Carrier", "USPS"), ("Tracking", "9400100000000000000001"), ("Amount to return", "3.00"), ("Reason", "Box arrived dented")]
async def page(p, uid):
    subprocess.run(["lovable", "auth-session", "--user", uid, "--json"], capture_output=True, check=True)
    br = await p.chromium.launch(headless=True); ctx = await signed_in_context(br, viewport={"width": 1280, "height": 1800}); pg = await ctx.new_page()
    async def dlg(d):
        ans = next((v for k, v in ANS if k in d.message), None); print("      DIALOG:", d.message[:90], "->", ans or "OK")
        await (d.accept(ans) if ans else d.accept())
    pg.on("dialog", lambda d: asyncio.ensure_future(dlg(d))); pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:300])); return br, pg
async def main():
    # TEST MODE ONLY: a temporary New York registration on the Owner's account in test mode, so the tax service returns tax. Ended again below.
    reg = stripe("POST", "/v1/tax/registrations", {"country": "US", "country_options[us][state]": "NY", "country_options[us][type]": "state_sales_tax", "active_from": "now"})
    try: fx, oid, pi = paid_order()
    finally: print("      temporary test-mode tax registration ended:", stripe("POST", f"/v1/tax/registrations/{reg['id']}", {"expires_at": "now"}).get("status"))
    o = O(oid); num = o["order_number"]; print("      paid order", num, o["status"], "tax", o["tax_cents"], o.get("tax_jurisdiction"))
    check("with a (temporary, test-mode) New York registration the paid PB Bazaar order carries destination sales tax from the tax service, and the buyer paid items + shipping + tax", o["tax_cents"] > 0 and o["total_cents"] == stripe("GET", f"/v1/payment_intents/{pi}")["amount_received"], (o["tax_cents"], o["total_cents"]))
    async with async_playwright() as p:
        br, pg = await page(p, fx["admin"])
        try:
            await pg.goto("http://localhost:8080/admin/bazaar-orders", wait_until="domcontentloaded")
            row = pg.get_by_role("listitem").filter(has_text=num); code = pg.get_by_label("New access code", exact=True)
            await through_gates(pg, row.or_(code).first)
            if await code.is_visible():
                await code.fill("628491"); await pg.get_by_label("Enter the new code again", exact=True).fill("628491"); await pg.get_by_role("button", name="Save code", exact=True).click()
            await expect(row).to_be_visible(timeout=40000); await expect(row).to_contain_text("tax")
            check("staff see the paid order with its tax and destination on the fulfilment page", True)
            await row.get_by_role("button", name="Approve fulfillment").click(); await expect(row.get_by_role("button", name="Mark shipped")).to_be_visible(timeout=30000)
            check("staff approve it on screen", O(oid)["status"] == "fulfillment_authorized", O(oid)["status"])
            await row.get_by_role("button", name="Partial refund").click(); await expect(pg.get_by_text("Refund issued")).to_be_visible(timeout=40000)
            rf = [x for x in refunds(oid) if x["state"] == "confirmed"]; pr = stripe("GET", f"/v1/refunds?payment_intent={pi}")["data"]
            check("staff return $3.00 on screen: one provider refund of exactly $3.00, confirmed", [x["amount_cents"] for x in rf] == [300] and [x["amount"] for x in pr] == [300], (rf, [x["amount"] for x in pr]))
            await row.get_by_role("button", name="Mark shipped").click(); await expect(row.get_by_role("button", name="Mark delivered")).to_be_visible(timeout=30000)
            sh = svc("GET", f"/rest/v1/bazaar_order_shipments?order_id=eq.{oid}&select=*")[1]; check("staff record the shipment on screen with carrier and tracking", O(oid)["status"] == "shipped" and len(sh) == 1 and sh[0]["carrier"] == "USPS" and sh[0]["tracking_number"] == "9400100000000000000001", sh)
            await row.get_by_role("button", name="Mark delivered").click(); await expect(pg.get_by_text("Marked delivered")).to_be_visible(timeout=30000)
            check("staff mark it delivered on screen", O(oid)["status"] == "delivered", O(oid)["status"])
            ff = svc("GET", f"/rest/v1/bazaar_order_item_fulfillments?select=supplier_order_ref,bazaar_order_items!inner(order_id)&bazaar_order_items.order_id=eq.{oid}")[1]
            check("no supplier order was placed at any step", all(not f["supplier_order_ref"] for f in ff), ff)
        except Exception:
            s = await pg.locator("body").aria_snapshot(); print(s[-1800:]); raise
        finally: await br.close()
        br, pg = await page(p, fx["buyer"])
        try:
            await pg.goto(f"http://localhost:8080/bazaar/orders/{oid}", wait_until="domcontentloaded")
            track = pg.get_by_text("9400100000000000000001"); await through_gates(pg, track.first)
            body = " ".join((await pg.locator("main").first.inner_text()).split())
            check("the shopper's order page shows the carrier, tracking number and the $3.00 returned", "USPS" in body and "$3.00" in body, body[:600])
        except Exception:
            s = await pg.locator("body").aria_snapshot(); print(s[-1800:]); raise
        finally: await br.close()
    left = O(oid)["total_cents"] - 300
    if left > 0: stripe("POST", "/v1/refunds", {"payment_intent": pi, "amount": left}); print("      tidy-up: rest of the test payment returned")
    done()
asyncio.run(main())
