"""Drives the sealed copy as a made-up member. Usage: drive.py <who> <viewport> <steps.json | ->. Steps:
["goto", path] ["click", role, name, {"exact":bool,"nth":int,"in":css}] ["text", text] ["fill", role, name, value] ["fillph", placeholder, value]
["see", text|/regex/] ["gone", text] ["snap", chars, css?] ["grep", regex] ["shot", name] ["press", key] ["pause", ms] ["check", role, name] ["select", label, value]"""
import sys, asyncio, re, json; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
from playwright.async_api import async_playwright, expect
expect.set_options(timeout=int(os.environ.get("T", "20000")))
def rx(t): return re.compile(t[1:-1], re.I) if len(t) > 2 and t[0] == "/" and t[-1] == "/" else t
async def main():
    who, vp = sys.argv[1], sys.argv[2]; steps = json.loads(sys.stdin.read() if sys.argv[3] == "-" else open(sys.argv[3]).read())
    async with async_playwright() as pw:
        cam = os.environ.get("FAKECAM"); b = await pw.chromium.launch(headless=True, args=CHROME_ARGS + (["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"] if cam else [])); ctx = await context(b, None if who == "guest" else who, vp); page = await ctx.new_page()
        if cam: await ctx.grant_permissions(["camera"], origin=APPB)
        ans = {"v": None}
        def on_dialog(d):
            print("DIALOG:", d.type, d.message[:160]); asyncio.ensure_future(d.accept(ans["v"]) if d.type == "prompt" and ans["v"] is not None else d.accept())
        page.on("dialog", on_dialog)
        try:
            for st in steps:
                op = st[0]
                if op == "goto": await page.goto(APPB + st[1], wait_until="domcontentloaded")
                elif op == "click":
                    o = st[3] if len(st) > 3 else {}; root = page.locator(o["in"]) if o.get("in") else page
                    loc = root.get_by_role(st[1], name=rx(st[2]), exact=o.get("exact", False)).filter(visible=True)
                    loc = loc.nth(o["nth"]) if "nth" in o else loc
                    if o.get("opt"):
                        try: await loc.click(timeout=4000)
                        except Exception: print("optional click skipped:", st[2])
                    else: await loc.click()
                elif op == "text": await page.get_by_text(rx(st[1]), exact=len(st) > 2 and st[2]).filter(visible=True).first.click()
                elif op == "fill": await page.get_by_role(st[1], name=rx(st[2])).filter(visible=True).first.fill(st[3])
                elif op == "fillph": await page.get_by_placeholder(rx(st[1])).filter(visible=True).first.fill(st[2])
                elif op == "filllabel": await page.get_by_label(rx(st[1])).filter(visible=True).first.fill(st[2])
                elif op == "fillafter": await page.locator(f"xpath=//*[normalize-space(text())={json.dumps(st[1])}]/following::*[self::input or self::textarea][1]").first.fill(st[2])
                elif op == "check": await page.get_by_role(st[1], name=rx(st[2])).filter(visible=True).first.check()
                elif op == "select": await page.get_by_label(rx(st[1])).filter(visible=True).first.select_option(st[2])
                elif op == "tid": await page.get_by_test_id(st[1]).filter(visible=True).nth(st[2] if len(st) > 2 else 0).click()
                elif op == "clickin":
                    target = page.get_by_test_id(st[3]) if st[2] == "tid" else page.get_by_role(st[2], name=rx(st[3]))
                    row = page.locator("tr, li, article, section, div").filter(has_text=rx(st[1])).filter(has=target).last
                    await (row.get_by_test_id(st[3]) if st[2] == "tid" else row.get_by_role(st[2], name=rx(st[3]))).filter(visible=True).first.click()
                elif op == "unlock":
                    await page.get_by_role("textbox", name="Access code").fill(st[1]); await page.get_by_role("button", name="Unlock").click(); await expect(page.get_by_role("heading", name="Enter your personal access code")).to_have_count(0)
                elif op == "prompt": ans["v"] = st[1]
                elif op == "toast":
                    t = await page.locator("[data-sonner-toast]").all_inner_texts(); print("TOAST:", [x[:200] for x in t])
                elif op == "press": await page.keyboard.press(st[1])
                elif op == "see": await expect(page.get_by_text(rx(st[1])).filter(visible=True).first).to_be_visible(); print("SEE ok:", st[1])
                elif op == "gone": await expect(page.get_by_text(rx(st[1])).filter(visible=True)).to_have_count(0); print("GONE ok:", st[1])
                elif op == "pause": await page.wait_for_timeout(st[1])
                elif op == "snap":
                    loc = page.locator(st[2]).first if len(st) > 2 else page.locator("body"); print(f"--- snap {page.url}\n" + (await loc.aria_snapshot())[: st[1]])
                elif op == "snapfrom":
                    s = await page.locator("body").aria_snapshot(); i = s.find(st[1]); print(f"--- snapfrom {st[1]} {page.url}\n" + (s[i:i + st[2]].split("- contentinfo")[0] if i >= 0 else "(marker not on screen)\n" + s[-st[2]:]))
                elif op == "grep":
                    s = await page.locator("body").aria_snapshot(); print(f"--- grep {st[1]}\n" + "\n".join(l for l in s.splitlines() if re.search(st[1], l, re.I))[:3000])
                elif op == "shot":
                    f = OUT / f"{st[1]}-{who}-{vp}.png"; await page.screenshot(path=str(f)); print("shot", f)
                elif op == "overflow":
                    w = await page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]"); print("OVERFLOW" if w[0] > w[1] + 1 else "fits", w, page.url)
        except Exception as e:
            print("FAILED step", st, "at", page.url, "::", str(e)[:400]); print((await page.locator("body").aria_snapshot())[: int(os.environ.get("FSNAP", "3500"))]); await page.screenshot(path=str(OUT / f"failure-{who}-{vp}.png"))
        print("left sandbox (aborted):", sorted(set(ctx.left)), "| page errors:", ctx.errors[:3], "| http>=400:", [x for x in ctx.bad if "pullbid-logo-header" not in x][:6], "| egress log lines:", egress_count())
        await b.close()
asyncio.run(main())
