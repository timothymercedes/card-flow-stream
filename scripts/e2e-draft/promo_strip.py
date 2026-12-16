import asyncio, json, os, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright, expect
S = Path(__file__).parent / "screenshots"; S.mkdir(exist_ok=True)
expect.set_options(timeout=20_000)
B="http://localhost:8080"; A=json.load(open("/tmp/e2e/accounts.json"))
def fresh_state(who, theme):
    st=json.load(open(f"/tmp/e2e/state-{who}.json"))
    r=urllib.request.Request("http://127.0.0.1:8001/auth/v1/token?grant_type=password",data=json.dumps({"email":A[who]["email"],"password":A[who]["password"]}).encode(),headers={"apikey":os.environ["SUPABASE_PUBLISHABLE_KEY"],"Content-Type":"application/json"})
    sess=json.loads(urllib.request.urlopen(r).read())
    for o in st["origins"]:
        o["localStorage"]=[kv for kv in o["localStorage"] if kv["name"] not in ("pb-theme","pb-promo-strip-paused")]
        for kv in o["localStorage"]:
            if "auth-token" in kv["name"]: kv["value"]=json.dumps(sess)
        o["localStorage"].append({"name":"pb-theme","value":theme})
    return st
anim = "()=>{const t=document.querySelector('[data-testid=promo-track]');const s=getComputedStyle(t);return s.animationName+'|'+s.animationPlayState}"
overflow = "()=>document.documentElement.scrollWidth-document.documentElement.clientWidth"
async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(headless=True); errs=[]
        def watch(p): p.on("pageerror", lambda e: errs.append(str(e)[:200]))
        # 1 visitors and ordinary members never see it while the offer is off, even with the preview address
        c = await b.new_context(viewport={"width":1280,"height":1800}); p = await c.new_page(); watch(p)
        for path in ("/", "/?preview=promo-strip", "/market"):
            await p.goto(B+path, wait_until="domcontentloaded")
            await expect(p.get_by_role("banner").first).to_be_visible()
            await expect(p.get_by_test_id("promo-marquee")).to_have_count(0)
        print("check 1 ok: visitor sees no strip on Home, Marketplace or with the preview address")
        await p.goto(B+"/promotions/seller-launch", wait_until="domcontentloaded")
        await expect(p.get_by_role("heading", name="Seller launch offer", exact=True)).to_be_visible()
        await expect(p.get_by_test_id("promo-status")).to_contain_text("not available right now")
        for t in ("3%", "14 days", "Up to $3,000", "5% on the first $500", "approves your promotional enrollment"):
            await expect(p.get_by_text(t).first).to_be_visible()
        href = await p.get_by_test_id("promo-start").get_attribute("href")
        assert href.startswith("/auth") and "signup" in href and "returnTo" in href, href
        await expect(p.get_by_test_id("promo-marquee")).to_have_count(0)
        print("check 2 ok: terms page says the offer is not available, shows the approved figures, Sign Up ->", href)
        await p.wait_for_function("()=>Object.keys(document.querySelector('[data-testid=promo-start]')).some(k=>k.startsWith('__reactProps'))")
        await p.get_by_role("link", name="Read the Seller Agreement").click()
        await expect(p).to_have_url(B+"/legal/seller-agreement")
        print("check 3 ok: Seller Agreement link opens")
        await c.close()
        for who in ("buyera", "admin"):
            c = await b.new_context(viewport={"width":1280,"height":1800}, storage_state=fresh_state(who, "dark")); p = await c.new_page(); watch(p)
            async with p.expect_response(lambda r: "user_roles" in r.url) as ri:
                await p.goto(B+"/?preview=promo-strip", wait_until="domcontentloaded")
            await ri.value
            await expect(p.get_by_test_id("home-quick-access").or_(p.get_by_role("banner").first).first).to_be_visible()
            await expect(p.get_by_test_id("promo-marquee")).to_have_count(0)
            await c.close()
        print("check 4 ok: neither a signed-in member nor an administrator can preview it; only the Owner")
        # 2 Owner preview in both themes and three widths
        for theme in ("dark", "light"):
            for w,h in ((1280,1800),(768,1024),(390,844)):
                c = await b.new_context(viewport={"width":w,"height":h}, storage_state=fresh_state("owner", theme)); p = await c.new_page(); watch(p)
                await p.goto(B+"/?preview=promo-strip", wait_until="domcontentloaded")
                strip = p.get_by_test_id("promo-marquee"); await expect(strip).to_be_visible()
                assert await p.evaluate("(d)=>document.documentElement.classList.contains('dark')===d", theme=="dark")
                sb = await strip.bounding_box(); hb = await p.locator("header.app-header").bounding_box()
                assert sb["y"] == 0 and sb["width"] == w and abs(sb["y"]+sb["height"]-hb["y"]) < 1.5, (sb, hb)
                assert sb["height"] <= 40, sb
                assert await p.evaluate(overflow) == 0, "page scrolls sideways"
                await p.mouse.move(w/2, h-50)
                assert await p.evaluate(anim) == "promo-scroll|running", await p.evaluate(anim)
                x1 = (await p.get_by_test_id("promo-track").bounding_box())["x"]
                await p.wait_for_function("(x)=>document.querySelector('[data-testid=promo-track]').getBoundingClientRect().x < x - 3", arg=x1)
                await strip.screenshot(path=str(S/f"strip-{theme}-{w}.png"))
                print(f"check 5 ok: {theme} {w}px strip sits above the navigation, {round(sb['height'])}px tall, full width, moving right to left, no sideways scroll")
                if w == 1280:
                    await p.screenshot(path=str(S/f"top-{theme}.png"), clip={"x":0,"y":0,"width":1280,"height":260})
                    await p.mouse.move(300, sb["height"]/2)
                    await p.wait_for_function("()=>getComputedStyle(document.querySelector('[data-testid=promo-track]')).animationPlayState==='paused'")
                    await p.mouse.move(w/2, h-50)
                    await p.wait_for_function("()=>getComputedStyle(document.querySelector('[data-testid=promo-track]')).animationPlayState==='running'")
                    t = p.get_by_role("button", name="Pause the scrolling announcement"); await t.focus()
                    assert (await p.evaluate(anim)).endswith("paused"), "focus did not pause"
                    o = await p.evaluate("(()=>{const s=getComputedStyle(document.activeElement);return s.outlineStyle+' '+s.outlineWidth})()")
                    await p.keyboard.press("Enter")
                    play = p.get_by_role("button", name="Play the scrolling announcement")
                    await expect(play).to_have_attribute("aria-pressed", "true")
                    await p.evaluate("document.activeElement.blur()"); await p.mouse.move(w/2, h-50)
                    assert (await p.evaluate(anim)).endswith("paused")
                    await p.reload(wait_until="domcontentloaded")
                    await expect(play).to_be_visible(); assert (await p.evaluate(anim)).endswith("paused")
                    await play.click(); await p.mouse.move(w/2, h-50)
                    await expect(t).to_be_visible()
                    print(f"check 6 ok: {theme} pauses on hover, on keyboard focus (outline {o}) and with the button; Pause is remembered after reload; Play resumes")
                    await p.get_by_test_id("promo-cta").click()
                    await expect(p).to_have_url(B+"/promotions/seller-launch")
                    await expect(p.get_by_test_id("promo-status")).to_be_visible()
                    await expect(strip).to_be_visible()
                    await p.screenshot(path=str(S/f"terms-{theme}.png"), clip={"x":0,"y":0,"width":1280,"height":1100})
                    href = await p.get_by_test_id("promo-start").get_attribute("href"); assert href == "/sell", href
                    for quiet in ("/cart", "/admin", "/legal/tos"):
                        await p.goto(B+quiet, wait_until="domcontentloaded")
                        await expect(p.locator("main, #main-content").first).to_be_visible()
                        await expect(p.get_by_test_id("promo-marquee")).to_have_count(0)
                    print(f"check 7 ok: {theme} link opens the terms page (signed-in button -> /sell); hidden on cart, Owner Portal and policy pages")
                await c.close()
        # 3 reduced motion
        for w in (1280, 390):
            c = await b.new_context(viewport={"width":w,"height":900}, storage_state=fresh_state("owner","light"), reduced_motion="reduce"); p = await c.new_page(); watch(p)
            await p.goto(B+"/?preview=promo-strip", wait_until="domcontentloaded")
            strip = p.get_by_test_id("promo-marquee"); await expect(strip).to_be_visible()
            assert (await p.evaluate(anim)).startswith("none"), await p.evaluate(anim)
            await expect(p.get_by_test_id("promo-toggle")).to_be_hidden()
            clipped = await p.evaluate("()=>{const v=document.querySelector('.promo-viewport').getBoundingClientRect();return [...document.querySelectorAll('.promo-copy:not([aria-hidden]) .promo-line')].filter(l=>{const r=l.getBoundingClientRect();if(!r.width)return false;return r.left<v.left-1||r.right>v.right+1||r.bottom>v.bottom+1}).length}")
            assert clipped == 0, f"{clipped} sentences cut off"
            assert await p.evaluate(overflow) == 0
            await strip.screenshot(path=str(S/f"reduced-{w}.png"))
            print(f"check 8 ok: reduced motion {w}px is still, every sentence fully readable, no Pause button, height {round((await strip.bounding_box())["height"])}px"); assert (await strip.bounding_box())["height"] <= 110
            await c.close()
        print("page errors:", errs)
        await b.close()
asyncio.run(main())
