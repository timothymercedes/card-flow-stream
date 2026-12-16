#!/usr/bin/env python3
"""Every staff page opened by an ordinary signed-in member in a real browser: the page must refuse or redirect, and no staff
data may be returned to the browser while it does. Draft backend."""
import sys, os, json, uuid, asyncio, subprocess, re, glob
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
def paths():
    out = []
    for f in sorted(glob.glob("/dev-server/src/routes/admin*.tsx")):
        n = os.path.basename(f)[:-4]
        if "$" in n: continue
        out.append("/" + "/".join(seg.rstrip("_") for seg in n.split(".") if seg != "index"))
    return sorted(set(out))
REFUSE = re.compile(r"not authori[sz]ed|access denied|owner only|staff only|admins? only|admin only|restricted to|don.t have (access|permission)|no access|forbidden|only the owner|access required|authori[sz]ed personnel only|owner and admins only|for staff|staff members only|not a staff|isn.t available to your account|need (admin|owner|staff) access", re.I)
async def main():
    global m
    run = uuid.uuid4().hex[:8]; m = Member("stf", run, ADDRESS)
    subprocess.run(["lovable", "auth-session", "--user", m.id, "--json"], capture_output=True, check=True)
    rows = []
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 1200}); pg = await ctx.new_page()
        await pg.goto("http://localhost:8080/", wait_until="domcontentloaded")
        gate = pg.get_by_label("Beta password"); await expect(gate).to_be_visible(timeout=40000)
        await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
        agree = pg.get_by_role("button", name="I Agree & Continue"); await expect(agree).to_be_visible(timeout=30000)
        box = agree.locator("xpath=ancestor::div[.//input[@type='checkbox'] or .//*[@role='checkbox']][1]")
        for c in await box.get_by_role("checkbox").all(): await c.check()
        await agree.click(); await expect(agree).to_be_hidden(timeout=20000)
        got = []
        async def on_resp(r):
            u = r.url
            if ("/rest/v1/" in u or "/_serverFn/" in u) and r.status == 200 and "/rest/v1/profiles" not in u:
                try: t = await r.text()
                except Exception: return
                got.append((u.split("?")[0][-70:], len(t), t[:900]))
        pg.on("response", lambda r: asyncio.ensure_future(on_resp(r)))
        for path in paths():
            got.clear()
            try:
                await pg.goto("http://localhost:8080" + path, wait_until="domcontentloaded")
                await pg.wait_for_function("() => { const m = document.querySelector('main, #main-content'); return m && m.innerText.trim().length > 20 && !/^\\s*(loading|checking)/i.test(m.innerText); }", timeout=20000)
            except Exception: pass
            await asyncio.sleep(1.0)
            text = (await pg.locator("body").inner_text())[:3000]; here = pg.url.replace("http://localhost:8080", "")
            rows.append({"path": path, "ended_at": here, "refused": bool(REFUSE.search(text)) or not here.startswith("/admin"), "head": re.sub(r"\s+", " ", (await pg.locator("main, #main-content").first.inner_text())[:700]) if await pg.locator("main, #main-content").count() else "", "data": [g for g in got if g[1] > 300][:6]})
        await b.close()
    json.dump(rows, open("/tmp/browser/staff/rows.json", "w"), indent=1)
    # The checkout-test page shows its one button to anyone; what matters is that the server refuses it for a member.
    r = app_call(m.id, [["checkoutConfirmation.functions.ts", "createSafeCheckoutTest", {"returnUrl": "http://localhost:8080/checkout/return"}]])[0]
    server_refuses = "Admin access required" in json.dumps(r); check("the checkout-test page shows a button to a member, but the server refuses it (\"Admin access required\")", server_refuses, r)
    notref = [r for r in rows if not r["refused"] and not (r["path"] == "/admin/checkout-test" and server_refuses)]
    leaked = [r["path"] for r in rows if any("Owner access required" not in d[2] and "access required" not in d[2].lower() and "denied" not in d[2].lower() for d in r["data"])]
    check("no staff page returned staff data to the member's browser", leaked == [], leaked)
    for r in rows: print(("ok   " if r["refused"] else "LOOK ") + r["path"], "->", r["ended_at"], "|", r["head"][:90], "| large answers:", len(r["data"]))
    check(f"all {len(rows)} staff pages refuse or send away an ordinary member", notref == [], [r["path"] for r in notref])
    done()
m = None
asyncio.run(main())
