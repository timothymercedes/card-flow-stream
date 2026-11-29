"""Visual/interaction review with fully intercepted disposable data; no remote writes."""
import asyncio
import json
import re
import sys
from pathlib import Path
from playwright.async_api import async_playwright

sys.dont_write_bytecode = True
import fixture_base as F

D = Path('/tmp/browser/premium-polish')
D.mkdir(parents=True, exist_ok=True)
F.D = D
errors = []

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for width in [1280, 390, 360]:
            F.mode = 'populated'
            context = await browser.new_context(viewport={'width': width, 'height': 1800 if width == 1280 else 844}, permissions=['clipboard-read', 'clipboard-write'])
            await context.route('**/*', F.handle)
            page = await context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto('http://localhost:8080/@layout.review')
            await page.get_by_text('This profile isn’t available to you.').wait_for()
            assert await page.get_by_role('button', name='Edit profile', exact=True).count() == 0
            await F.capture(page, f'{width}-visitor-locked')
            await F.signin(page)
            await page.get_by_role('button', name='Edit profile', exact=True).wait_for()
            await page.locator('.personal-cover img').first.wait_for()
            await F.capture(page, f'{width}-personal-owner')
            nav = page.get_by_role('navigation', name='Personal profile sections')
            for tab in ['Posts', 'About', 'Photos', 'Videos', 'Collectibles', 'Activity']:
                await nav.get_by_role('button', name=tab).click()
                assert await nav.get_by_role('button', name=tab).get_attribute('aria-pressed') == 'true'
                if tab in ['Photos', 'Videos', 'Collectibles']:
                    await page.get_by_role('button', name='Create a story', exact=True).wait_for()
            await nav.get_by_role('button', name='Videos').click()
            await page.locator('.personal-timeline').scroll_into_view_if_needed()
            await F.capture(page, f'{width}-personal-empty-video')
            await page.get_by_role('button', name='Create a story', exact=True).click()
            await page.get_by_role('textbox', name='Your story', exact=True).fill('Disposable review draft; never submitted.')
            await F.capture(page, f'{width}-composer')
            await page.get_by_role('dialog').get_by_role('button', name='Close', exact=True).click()
            await page.goto('http://localhost:8080/seller/layout.review')
            await page.get_by_role('button', name='Customize Store', exact=True).wait_for()
            await F.capture(page, f'{width}-store-owner')
            await page.get_by_role('button', name='Preview as Buyer', exact=True).click()
            assert await page.get_by_role('button', name='Customize Store', exact=True).count() == 0
            await F.capture(page, f'{width}-store-buyer')
            store_nav = page.get_by_role('navigation', name='Store sections')
            for tab in ['Trade', 'Live', 'Reviews', 'Sold', 'About', 'Shop']:
                await store_nav.get_by_role('button', name=re.compile('^' + tab)).click()
            await page.get_by_role('textbox', name='Search this storefront').fill('unmatched fixture')
            await page.get_by_role('button', name='Clear filters', exact=True).click()
            assert await page.get_by_role('textbox', name='Search this storefront').input_value() == ''
            await page.locator('.store-inventory').scroll_into_view_if_needed()
            await F.capture(page, f'{width}-inventory')
            await page.get_by_role('button', name='Copy store link').click()
            assert '/seller/layout.review' in await page.evaluate('navigator.clipboard.readText()')
            await page.keyboard.press('Tab')
            assert await page.evaluate('document.activeElement !== document.body')
            F.mode = 'empty'
            await page.reload()
            await page.get_by_text('No active listings right now.').wait_for()
            await page.locator('.store-empty').scroll_into_view_if_needed()
            await F.capture(page, f'{width}-store-empty')
            F.mode = 'store-error'
            await page.reload()
            await page.get_by_role('heading', name='Store unavailable').wait_for()
            await F.capture(page, f'{width}-store-error')
            await context.close()
        await browser.close()
    assert not errors, errors
    (D / 'results.json').write_text(json.dumps({'widths': [1280,390,360], 'page_errors':errors, 'fixture_only':True, 'no_submitted_writes':True}, indent=2))
    print('PASS: owner/locked visitor, six tabs, draft composer, buyer preview, filter reset, share, focus, errors; all three widths; no overflow or page errors.')

asyncio.run(main())