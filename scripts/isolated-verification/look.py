"""Opens pages on the sealed copy as a made-up member and prints what the screen shows. Usage: look.py <who> <viewport> <path> [...]"""
import sys, asyncio, re; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
from playwright.async_api import async_playwright, expect
async def main():
    who, vp, paths = sys.argv[1], sys.argv[2], sys.argv[3:]
    async with async_playwright() as pw:
        b = await pw.chromium.launch(headless=True, args=CHROME_ARGS); ctx = await context(b, None if who == "guest" else who, vp)
        for path in paths:
            page = await ctx.new_page(); await page.goto(APPB + path, wait_until="domcontentloaded")
            await expect(page.locator("body")).to_be_visible(); await page.wait_for_timeout(int(os.environ.get("WAIT", "7000")))
            name = f"look-{who}-{vp}-{re.sub(r'[^a-z0-9]+', '_', path.lower()).strip('_') or 'home'}.png"; await page.screenshot(path=str(OUT / name))
            snap = await page.locator("main").first.aria_snapshot() if await page.locator("main").count() else await page.locator("body").aria_snapshot()
            print(f"===== {who} {vp} {path} -> {page.url}\n{snap[:int(os.environ.get('SNAP', '5000'))]}\nshot {OUT / name}")
            await page.close()
        print("left sandbox (aborted):", sorted(set(ctx.left)), "| page errors:", ctx.errors[:4], "| http>=400:", ctx.bad[:8], "| server egress refusals:", egress_count())
        await b.close()
asyncio.run(main())
