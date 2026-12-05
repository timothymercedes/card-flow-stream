import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
BASE="http://localhost:8080"
OUT=Path("/tmp/browser/storeshots/out")
PID="7f2ee3f1-189f-4360-a32e-d98ffc07910d"
SETS={"ios-6.9-1320x2868":(440,956),"android-phone-1080x1920":(360,640)}
IMGS_READY="""() => Array.from(document.images).filter(i => { const r=i.getBoundingClientRect(); return r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth && r.width>20; }).every(i => i.complete && i.naturalWidth>0)"""
COUNT_READY="""(n) => Array.from(document.images).filter(i => { const r=i.getBoundingClientRect(); return r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth && r.width>60 && i.complete && i.naturalWidth>0; }).length >= n"""
async def shot(page, path, route, ready_text, scroll_to=None, min_imgs=1, dismiss=False, extra=None):
    await page.goto(BASE+route, wait_until="domcontentloaded")
    await expect(page.get_by_text(ready_text).first).to_be_visible()
    if dismiss:
        nn = page.get_by_role("button", name="Not now")
        await expect(nn).to_be_visible()
        await nn.click()
        await expect(nn).to_have_count(0)
    async def scroll():
        if scroll_to:
            await page.wait_for_function("""(t) => { const el=[...document.querySelectorAll('h1,h2,h3')].find(h=>h.textContent.trim().startsWith(t)); if(!el) return false; const y=el.getBoundingClientRect().top; if (Math.abs(y-190)>6 && !(y>190 && innerHeight+scrollY >= document.documentElement.scrollHeight-4)) { window.scrollTo(0, y+scrollY-190); return false; } return true; }""", arg=scroll_to, timeout=30000, polling=700)
    await scroll()
    if extra: await page.wait_for_function(extra, timeout=30000)
    await page.wait_for_function(COUNT_READY, arg=min_imgs, timeout=40000)
    await page.wait_for_timeout(5000)
    await scroll()
    await page.wait_for_function(COUNT_READY, arg=min_imgs, timeout=40000)
    await page.wait_for_function(IMGS_READY, timeout=30000)
    await page.screenshot(path=str(path), type="png")
    print("saved", path.name)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        for name,(w,h) in SETS.items():
            d=OUT/name; d.mkdir(parents=True, exist_ok=True)
            opts=dict(viewport={"width":w,"height":h}, device_scale_factor=3, is_mobile=True, has_touch=True)
            g = await b.new_context(**opts)
            page = await g.new_page()
            try:
                await shot(page, d/"01-home.png", "/", "Shop by category", min_imgs=3, extra="() => !/—\\s*LIVE NOW/i.test(document.body.innerText)")
                await shot(page, d/"02-marketplace.png", "/market", "Dark Dugtrio", scroll_to="All listings", min_imgs=1)
                await shot(page, d/"03-bazaar-shop.png", "/bazaar", "in stock", scroll_to="All products", min_imgs=4)
                await shot(page, d/"04-bazaar-product.png", f"/bazaar/products/{PID}", "Pet Communication Button", min_imgs=5)
                await shot(page, d/"06-communities.png", "/communities", "Pokémon Collectors", min_imgs=0)
            except Exception:
                print("FAILED", page.url); print((await page.locator("body").aria_snapshot())[:2500]); raise
            await g.close()
            m = await signed_in_context(b, **opts)
            page = await m.new_page()
            try:
                await shot(page, d/"05-vault.png", "/vault", "UNLIMITED", dismiss=True, min_imgs=0)
            except Exception:
                print("FAILED", page.url); print((await page.locator("body").aria_snapshot())[:2500]); raise
            await m.close()
        await b.close()
asyncio.run(main())
