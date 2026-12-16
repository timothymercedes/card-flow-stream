"""Fills the provider's embedded test payment form inside the app (test card 4242…) and waits for the app's return page."""
import asyncio, re
async def pay_embedded(pg, return_glob="**/checkout/return?**"):
    frame = None
    for _ in range(90):
        for f in pg.frames:
            if "stripe" in f.url and await f.locator('[data-testid="hosted-payment-submit-button"]').count(): frame = f; break
        if frame: break
        await asyncio.sleep(1)
    if not frame: raise AssertionError("payment form did not render")
    usd = frame.get_by_role("button", name=re.compile(r"^US \$"))
    if await usd.count(): await usd.first.click()
    if not await frame.locator('input[name="cardNumber"]').count():
        await frame.locator('[data-testid="card-accordion-item-button"]').dispatch_event("click")
    await frame.locator('input[name="cardNumber"]').wait_for(timeout=20000)
    email = frame.locator('input[name="email"]')
    if await email.count() and not await email.input_value(): await email.fill("checkout-test@example.com")
    country = frame.locator('select[name="billingCountry"]')
    if await country.count(): await country.select_option("US")
    await frame.locator('input[name="cardNumber"]').fill("4242424242424242")
    await frame.locator('input[name="cardExpiry"]').fill("1230")
    await frame.locator('input[name="cardCvc"]').fill("123")
    for name, value in (("billingName", "Test Buyer"), ("billingPostalCode", "10007"), ("billingAddressLine1", "1 Centre St"), ("billingLocality", "New York")):
        x = frame.locator(f'input[name="{name}"]')
        if await x.count() and not await x.input_value(): await x.fill(value)
    state = frame.locator('select[name="billingAdministrativeArea"]')
    if await state.count(): await state.select_option("NY")
    totals = [t for t in await frame.get_by_text(re.compile(r"\$\d+\.\d\d")).all_inner_texts()][:10]
    try: await frame.wait_for_selector('[data-testid="hosted-payment-submit-button"].SubmitButton--complete', timeout=45000)
    except Exception:
        print("FORM", (await frame.locator(".FieldError, .ConfirmPaymentButton-Error").all_inner_texts())[:5], [await x.get_attribute("name") for x in await frame.locator('[aria-required="true"]').all()]); raise
    btn = frame.locator('[data-testid="hosted-payment-submit-button"]')
    for attempt in range(3):
        await btn.click()
        try: await pg.wait_for_url(return_glob, timeout=40000); break
        except Exception:
            errs = (await frame.locator(".FieldError, .ConfirmPaymentButton-Error").all_inner_texts())[:5]
            print("FORM AFTER SUBMIT", attempt, pg.url, errs, "button class:", await btn.get_attribute("class"))
            if attempt == 2 or errs: raise
            await frame.wait_for_selector('[data-testid="hosted-payment-submit-button"].SubmitButton--complete', timeout=30000)
    return totals
