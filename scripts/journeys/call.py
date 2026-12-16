#!/usr/bin/env python3
"""Calls one of the app's server actions as the member signed in by `lovable auth-session`, in a real browser on the local
app, exactly as the screen would. Usage: call.py <module under src/lib> <action> '<json input>'  -> prints {"ok":…} or {"err":…}"""
import asyncio, os, json, sys
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
JS = """async ([mod, fn, data]) => { const m = await import('/src/lib/' + mod); try { return { ok: await m[fn]({ data }) }; } catch (e) { return { err: String(e && e.message || e) }; } }"""
async def main():
    calls = json.loads(sys.argv[1]) if len(sys.argv) == 2 else [[sys.argv[1], sys.argv[2], json.loads(sys.argv[3])]]
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 900}); pg = await ctx.new_page()
        await pg.goto("http://localhost:8080/", wait_until="domcontentloaded")
        # Staff accounts are let through the beta gate by the server; everyone else enters the beta password.
        gate = pg.get_by_label("Beta password"); shell = pg.get_by_role("navigation", name="Primary")
        await expect(gate.or_(shell).first).to_be_visible(timeout=30000)
        if await gate.count():
            await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click()
            await expect(gate).to_be_hidden(timeout=20000)
        out = [await pg.evaluate(JS, c) for c in calls]
        print("RESULT " + json.dumps(out)); await b.close()
asyncio.run(main())
