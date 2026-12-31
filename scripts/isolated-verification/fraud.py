"""Sign-in signals: opens the app as a made-up member from an imitation device and place (edge headers), then reads back what was recorded."""
import sys, asyncio; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
from playwright.async_api import async_playwright
PLACES = {"nyc": {"cf-ipcountry": "US", "cf-iplatitude": "40.71", "cf-iplongitude": "-74.00", "cf-connecting-ip": "198.51.100.10", "cf-region-code": "NY", "cf-ipcity": "New York"},
          "paris": {"cf-ipcountry": "FR", "cf-iplatitude": "48.85", "cf-iplongitude": "2.35", "cf-connecting-ip": "203.0.113.77", "cf-region-code": "IDF", "cf-ipcity": "Paris"}}
UAS = {"chrome": None, "safari": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"}
async def visit(kind, device, place, ua="chrome"):
    async with async_playwright() as pw:
        b = await pw.chromium.launch(headless=True, args=CHROME_ARGS); ctx = await context(b, kind, ua=UAS[ua], headers=PLACES[place], device=device); page = await ctx.new_page()
        async with page.expect_response(lambda r: "_serverFn" in r.url and r.request.method == "POST" and "deviceId" in (r.request.post_data or ""), timeout=40000) as info: await page.goto(APPB + "/")
        r = await info.value; print(f"{kind} {device[:8]} {place} {ua}: {r.status} {(await r.text())[:120]}"); await b.close()
if __name__ == "__main__":
    asyncio.run(visit(*sys.argv[1:]))
