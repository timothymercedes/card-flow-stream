"""Real, opt-in sandbox check of buyer delivery choices: python3 scripts/delivery-choice-e2e.py.

Same safety rules as marketplace-payment-e2e.py (reuses its helpers): localhost only,
sandbox Stripe only, one temporary unpaid order that is deleted in finally, no payouts.
Evidence stays under /tmp/browser/delivery-e2e. Never prints addresses or credentials.
"""
import asyncio
import importlib.util
import json
import os
from pathlib import Path
import re
import uuid

from playwright.async_api import async_playwright, expect

spec = importlib.util.spec_from_file_location("mpe2e", Path(__file__).parent / "marketplace-payment-e2e.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

ORIGIN = base.ORIGIN
EVIDENCE = Path("/tmp/browser/delivery-e2e")
EVIDENCE.mkdir(parents=True, exist_ok=True)
LISTING_ID = os.environ.get("DELIVERY_E2E_LISTING_ID", "09565329-3146-4895-9147-fbc54acf6592")
ITEM_CENTS = 200


async def run(page, user_id):
    order_id = str(uuid.uuid4())
    title = "Sandbox delivery check " + order_id
    created = False
    try:
        await page.evaluate("""async ([id,user,title,listing,amount]) => {
          const {supabase}=await import('/src/integrations/supabase/client.ts');
          const p=await supabase.from('profiles').select('full_name,address_line1,address_city,address_state,address_zip,address_country').eq('id',user).single();
          if(p.error) throw new Error(p.error.message);
          const a=p.data;
          if(!a.address_line1||!a.address_zip) throw new Error('Account has no shipping address');
          const r=await supabase.from('orders').insert({id,buyer_id:user,seller_id:user,title,listing_id:listing,
            amount,shipping_amount:0,ship_name:a.full_name||'Sandbox Check',ship_address:a.address_line1,
            ship_city:a.address_city,ship_state:a.address_state,ship_zip:a.address_zip,ship_country:a.address_country||'US'});
          if(r.error) throw new Error(r.error.message);
        }""", [order_id, user_id, title, LISTING_ID, ITEM_CENTS / 100])
        created = True
        before = await base.order_state(page, order_id)
        assert before["payment_status"] == "awaiting_payment"
        await page.goto(ORIGIN + "/cart")
        await expect(page.get_by_text(title, exact=True)).to_be_visible(timeout=45000)
        await page.get_by_role("button", name=re.compile(r"^Checkout \$")).click()
        choices = page.get_by_role("region", name="Choose delivery")
        await expect(choices).to_be_visible(timeout=30000)
        radios = choices.get_by_role("radio")
        try:
            await expect(radios.first).to_be_visible(timeout=45000)
        except AssertionError:
            print("Delivery status:", await choices.get_by_role("status").all_text_contents())
            raise
        labels = choices.locator("label")
        rows = [re.sub(r"\s+", " ", t).strip() for t in await labels.all_text_contents()]
        print(f"check 1 ok: {len(rows)} delivery choices offered")
        for row in rows[:6]:
            print("   ", row)
        assert len(rows) >= 2, "Expected the seller's standard plus at least one carrier upgrade"
        assert rows[0].startswith("Seller’s standard"), "Seller's standard must be listed first"
        # Pick the first carrier upgrade (never cheaper than the seller's standard).
        await radios.nth(1).check()
        chosen = rows[1]
        price = re.search(r"\$(\d+\.\d{2})$", chosen)
        assert price, "Chosen upgrade must show a price"
        chosen_cents = round(float(price.group(1)) * 100)
        std = re.search(r"\$(\d+\.\d{2})$", rows[0])
        std_cents = round(float(std.group(1)) * 100) if std else 0
        assert chosen_cents >= std_cents, "An upgrade can never cost less than the seller's standard"
        await choices.screenshot(path=str(EVIDENCE / "1_choices.png"))
        await choices.get_by_role("button", name="Continue to test payment", exact=True).click()
        await expect(page.get_by_text("Test mode — no real money charged; your orders remain unpaid.", exact=True)).to_be_visible(timeout=30000)
        await expect(page.get_by_text(f"Delivery: ${chosen_cents / 100:.2f}", exact=True)).to_be_visible()
        print(f"check 2 ok: chosen delivery ${chosen_cents / 100:.2f} carried into test payment")
        frame = await base.checkout_frame(page)
        await base.fill_card(frame, "4242424242424242")
        await page.wait_for_url("**/checkout/return?**", timeout=60000)
        await expect(page.get_by_text("Test payment confirmed — no real money charged", exact=True)).to_be_visible(timeout=45000)
        await page.locator("#main-content").screenshot(path=str(EVIDENCE / "2_confirmed.png"))
        sessions = base.stripe("checkout/sessions", {"limit": 100})["data"]
        matches = [s for s in sessions if s.get("metadata", {}).get("order_ids") == order_id and s["payment_status"] == "paid"]
        assert len(matches) == 1, f"Expected exactly one paid test checkout, found {len(matches)}"
        session = matches[0]
        assert session["livemode"] is False
        intent = base.stripe("payment_intents/" + session["payment_intent"])
        assert intent["livemode"] is False and intent["status"] == "succeeded"
        assert intent.get("transfer_data") is None and intent.get("application_fee_amount") is None
        meta = intent["metadata"]
        assert int(meta["shipping_cents"]) == chosen_cents, f"Charged shipping {meta['shipping_cents']} != chosen {chosen_cents}"
        assert int(meta["subtotal_cents"]) == ITEM_CENTS, "Merchandise amount changed"
        assert intent["amount"] >= ITEM_CENTS + chosen_cents
        print(f"check 3 ok: Stripe test charge ${intent['amount'] / 100:.2f} includes item $2.00 + chosen delivery ${chosen_cents / 100:.2f}")
        await base.notify(page, "payment_intent.succeeded", intent, order_id)
        after = await base.order_state(page, order_id)
        choice = after.pop("delivery_choice", None)
        before.pop("delivery_choice", None)
        assert after == before, "Test checkout changed the order's payment or amount fields"
        assert choice and choice.get("environment") == "sandbox", "Delivery choice was not recorded as a test selection"
        print("check 4 ok: order stays unpaid and unchanged; only the test delivery selection was recorded")
    finally:
        if created:
            deleted = await page.evaluate("""async ([id,title]) => {
              const {supabase}=await import('/src/integrations/supabase/client.ts');
              const r=await supabase.from('orders').delete().eq('id',id).eq('title',title)
                .eq('payment_status','awaiting_payment').select('id');
              if(r.error) throw new Error(r.error.message); return r.data.length;
            }""", [order_id, title])
            assert deleted == 1, f"Fixture {order_id} could not be safely cleaned up"
            print("cleanup ok: temporary order removed")


async def main():
    with open(Path.home() / ".cache/lovable-auth/session.json") as f:
        minted = json.load(f)
    session_json = json.dumps(minted["session"])
    storage_key, user_id = minted["storage_key"], minted["user_id"]
    cookies = minted.get("cookies") or []
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1280, "height": 1800})
        if cookies:
            await context.add_cookies([{**c, "url": ORIGIN} for c in cookies])
        page = await context.new_page()
        page.on("pageerror", lambda e: print("PAGEERROR:", e))
        try:
            await page.goto(ORIGIN)
            await page.evaluate("([k,v])=>localStorage.setItem(k,v)", [storage_key, session_json])
            await page.goto(ORIGIN + "/cart")
            await page.wait_for_timeout(10000)
            if await page.get_by_text("Pull Bid Live — Beta Access", exact=True).count():
                await page.locator('input[type="password"]').fill(os.environ["BETA_PASSWORD"])
                await page.get_by_role("button", name="Enter beta").click()
                await expect(page.get_by_text("Pull Bid Live — Beta Access", exact=True)).to_be_hidden(timeout=30000)
            count = await page.evaluate("""async user => {
              const {supabase}=await import('/src/integrations/supabase/client.ts');
              const r=await supabase.from('orders').select('id',{count:'exact',head:true})
                .eq('buyer_id',user).eq('payment_status','awaiting_payment');
              if(r.error) throw new Error(r.error.message); return r.count;
            }""", user_id)
            assert count == 0, "Use an account with an empty cart; never pay existing orders in checks"
            await run(page, user_id)
        except Exception:
            print("FAILED at", page.url)
            await page.screenshot(path=str(EVIDENCE / "failure.png"))
            raise
        finally:
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
