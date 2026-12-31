"""Runs steps like drive.py while reading every response body the page receives, and reports any that contain a private marker."""
import sys, asyncio, re; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
from playwright.async_api import async_playwright
async def main(who, steps, markers):
    hits = []; seen = 0
    async with async_playwright() as pw:
        b = await pw.chromium.launch(headless=True, args=CHROME_ARGS); ctx = await context(b, None if who == "guest" else who); page = await ctx.new_page()
        async def on(r):
            nonlocal seen
            if r.request.resource_type in ("image", "font", "stylesheet", "script", "media"): return
            try: t = await r.text()
            except Exception: return
            seen += 1
            for m in markers:
                if m in t: hits.append((m, r.request.method, r.url[:120]))
        page.on("response", lambda r: asyncio.ensure_future(on(r)))
        for st in steps:
            if st[0] == "goto": await page.goto(APPB + st[1])
            elif st[0] == "pause": await page.wait_for_timeout(st[1])
            elif st[0] == "click": await page.get_by_role(st[1], name=re.compile(st[2], re.I)).filter(visible=True).first.click()
            elif st[0] == "snap": print((await page.locator(st[1]).first.aria_snapshot())[:st[2]])
            elif st[0] == "shot": await page.screenshot(path=f"/tmp/browser/iso/{st[1]}-{who}.png", full_page=False)
        body = await page.locator("body").inner_text()
        for m in markers:
            if m in body: hits.append((m, "ON SCREEN", page.url))
        await b.close()
    print(f"responses read: {seen}; private markers found: {len(hits)}"); [print("  LEAK", h) for h in sorted(set(hits))]
if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], json.load(open(sys.argv[2])), json.load(open(sys.argv[3]))))
