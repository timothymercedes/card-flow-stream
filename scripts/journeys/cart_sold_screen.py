#!/usr/bin/env python3
"""An item in an open cart is bought by someone else: the cart page shows it WITHOUT a reload, never charges for it, and
checks out the rest after it is removed. Real browser, two real members. Draft backend; no payment is taken."""
import sys, os, uuid, asyncio, re, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from marketplace import listing, L, orders
from market_rules2 import offer
from market_screen import page_for, through_gates
from playwright.async_api import async_playwright, expect
D = "/tmp/browser/cartsold"; os.makedirs(D, exist_ok=True)
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("css", run, SELLER); b1 = Member("csa", run, ADDRESS); b2 = Member("csb", run, ADDRESS)
    test_seller_account(seller.id, D); accept_agreements(b2)
    try:
        x = must(*listing(seller, f"Contested {run}", price=40, listing_type="buy_now", accepts_offers=True))[0]; y = must(*listing(seller, f"Kept {run}", price=12, listing_type="buy_now"))[0]
        o1 = must(*offer(b1, x, seller, 38))[0]   # another buyer's offer is already waiting
        add = lambda l, amt: b2.rest("POST", "orders?select=id", {"listing_id": l["id"], "buyer_id": b2.id, "seller_id": seller.id, "title": l["title"], "amount": amt, "shipping_amount": 4, "quantity": 1, "item_image_url": l["image_url"], "status": "pending", "payment_status": "awaiting_payment", "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"})
        sx, ox = add(x, 44); sy, oy = add(y, 16); print("      cart adds:", sx, sy, json.dumps(ox)[:160])
        async with async_playwright() as p:
            br, pg = await page_for(p, b2.id)
            try:
                await pg.goto("http://localhost:8080/cart", wait_until="domcontentloaded"); items = pg.get_by_test_id("cart-item")
                await through_gates(pg, items.first); await expect(items).to_have_count(2, timeout=30000); await expect(pg.get_by_test_id("cart-sold-alert")).to_have_count(0)
                pay = pg.get_by_role("button", name=re.compile(r"^Checkout \$")); await expect(pay).to_be_visible(timeout=30000); before = await pay.inner_text()
                check("the open cart shows both items and one checkout total", True); print("      before:", before)
                s, r = seller.rpc("accept_listing_offer", {"_offer_id": o1["id"]}); print("      seller accepts the other buyer's offer:", s, json.dumps(r)[:200]); how = "the seller accepted another buyer's offer"
                if s >= 400:
                    how = "the listing closed for another buyer (set directly on the draft data; the seller's accept is refused while the item waits in a cart)"
                    must(*svc("PATCH", f"/rest/v1/listings?id=eq.{x['id']}", {"closed_at": "2026-12-12T18:50:00Z", "closed_by": "offer", "closed_winner_id": b1.id}))
                print("      sold by:", how)
                alert = pg.get_by_test_id("cart-sold-alert"); await expect(alert).to_be_visible(timeout=30000); await expect(alert).to_contain_text("has been sold")
                check("without reloading, the cart tells the buyer an item was sold", True)
                await expect(pg.get_by_test_id("cart-item-sold")).to_have_count(1); await expect(pg.get_by_test_id("cart-item-sold")).to_contain_text("Contested"); await expect(items).to_have_count(1)
                blocked = pg.get_by_role("button", name="Remove sold items to check out"); await expect(blocked).to_be_visible(); await expect(pay).to_have_count(0)
                check("the sold item is marked, the other stays, and checkout is replaced by 'Remove sold items to check out'", True)
                q = app_call(b2.id, [["stripe-connect.functions.ts", "createMarketplaceCheckout", {"sellerId": seller.id, "orderIds": [ox[0]["id"], oy[0]["id"]], "environment": "sandbox", "returnUrl": "http://localhost:8080/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}"}]])[0]; print("      server checkout with the sold item:", json.dumps(q)[:300])
                check("the server also refuses to start a payment that includes the sold item, so it can never be charged", "has been sold" in json.dumps(q), q)
                await pg.get_by_role("dialog").get_by_role("button", name="Close").click(timeout=3000) if await pg.get_by_role("dialog").count() else None
                await pg.get_by_role("button", name=re.compile("^Remove sold item Contested")).click()
                await expect(pg.get_by_test_id("cart-item-sold")).to_have_count(0, timeout=20000); await expect(alert).to_have_count(0); await expect(pay).to_be_visible(timeout=30000); after = await pay.inner_text(); print("      after:", after)
                amt = lambda t: round(float(re.search(r"\$([\d.]+)", t).group(1)) * 100)
                check("after removing it the cart checks out only the remaining item, for less than before", amt(after) < amt(before) and orders(f"id=eq.{ox[0]['id']}") == [] and len(orders(f"id=eq.{oy[0]['id']}")) == 1, (before, after))
                q = app_call(b2.id, [["cartQuote.functions.ts", "getCartQuote", {"sellerId": seller.id, "orderIds": [oy[0]["id"]], "environment": "sandbox"}]])[0]
                check("and the button's amount is the server's total to the cent", (q.get("ok") or {}).get("totalCents") == amt(after), (q, after))
            except Exception:
                print((await pg.locator("body").aria_snapshot())[-2500:]); raise
            finally: await br.close()
    finally: restore(D)
    done()
asyncio.run(main())
