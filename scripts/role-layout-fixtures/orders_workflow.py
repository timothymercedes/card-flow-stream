"""Buyer order lifecycle with made-up orders only, on phone, tablet and desktop.

Uses the same isolation as run.py (made-up session, every backend read answered here, writes refused, nothing leaves
the sandbox). Six fixture orders, one per stage; each status filter must show exactly its own order, and the Refunded
filter must show the refunded order and nothing else.
Run: python3 scripts/role-layout-fixtures/orders_workflow.py
"""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright, expect
sys.path.insert(0, str(Path(__file__).parent))
import run as base

B = base.PEOPLE['buyer']['id']; S = base.PEOPLE['seller']['id']
def order(n, title, pay, status, **more):
    o = {'id': f'00000000-0000-4000-8000-00000000f{n:03d}', 'order_number': f'FIX-{n}', 'buyer_id': B, 'seller_id': S, 'title': title, 'amount': 12.5, 'payment_status': pay,
         'status': status, 'created_at': '2026-12-20T15:00:00Z', 'paid_at': '2026-12-20T15:05:00Z' if pay != 'awaiting_payment' else None, 'listing_id': f'00000000-0000-4000-8000-00000000e{n:03d}',
         'stream_id': None, 'company_retail': False, 'shipping_amount': 0.8, 'tax_amount': 0, 'refunded_amount': 0, 'ship_country': 'US'}
    o.update(more); return o
ORDERS = [
    order(1, 'Fixture awaiting payment', 'awaiting_payment', 'pending'),
    order(2, 'Fixture paid to ship', 'paid', 'pending'),
    order(3, 'Fixture shipped', 'paid', 'shipped', shipped_at='2026-12-22T15:00:00Z', tracking_number='FIXTRACK3', shipping_status='shipped'),
    order(4, 'Fixture delivered', 'paid', 'delivered', shipped_at='2026-12-22T15:00:00Z', delivered_at='2026-12-24T15:00:00Z', shipping_status='delivered'),
    order(5, 'Fixture cancelled', 'awaiting_payment', 'cancelled'),
    order(6, 'Fixture refunded', 'refunded', 'refunded', refunded_amount=12.5),
]
EXPECT = {'awaiting': 'Fixture awaiting payment', 'processing': 'Fixture paid to ship', 'shipped': 'Fixture shipped', 'delivered': 'Fixture delivered', 'cancelled': 'Fixture cancelled', 'refunded': 'Fixture refunded'}

async def main():
    base.EXTRA_ROWS['orders'] = ORDERS
    failures = []; checks = 0
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        for vp in base.VIEWPORTS:
            ctx, _ = await base.open_context(browser, 'buyer', vp)
            page = await ctx.new_page(); errors = []
            page.on('pageerror', lambda e: errors.append(str(e)[:160]))
            for tab, title in EXPECT.items():
                checks += 1
                try:
                    await page.goto(f'{base.APP}/orders?tab={tab}', wait_until='domcontentloaded')
                    await expect(page.get_by_text(title, exact=True).filter(visible=True).first).to_be_visible()
                    for other in EXPECT.values():
                        if other != title: await expect(page.get_by_text(other, exact=True).filter(visible=True)).to_have_count(0)
                    overflow = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
                    if overflow > 1: failures.append(f'{vp} {tab}: page scrolls sideways by {overflow}px')
                except Exception as e:
                    failures.append(f'{vp} {tab}: {type(e).__name__}: {str(e)[:300]}')
                    print((await page.locator('body').aria_snapshot())[:3000])
            if errors: failures.append(f'{vp}: page errors {errors[:2]}')
            await ctx.close()
        await browser.close()
    print(f'{checks} order-filter checks on {len(base.VIEWPORTS)} screen sizes, {len(failures)} failures')
    for f in failures: print('FAIL', f)
    sys.exit(1 if failures else 0)
asyncio.run(main())
