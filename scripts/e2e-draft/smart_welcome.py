import asyncio, datetime, re, json, os, urllib.request
A=json.load(open("/tmp/e2e/accounts.json"))
def fresh_state(who):
    st=json.load(open(f"/tmp/e2e/state-{who}.json"))
    r=urllib.request.Request("http://127.0.0.1:8001/auth/v1/token?grant_type=password",data=json.dumps({"email":A[who]["email"],"password":A[who]["password"]}).encode(),headers={"apikey":os.environ["SUPABASE_PUBLISHABLE_KEY"],"Content-Type":"application/json"},method="POST")
    sess=json.loads(urllib.request.urlopen(r).read())
    for o in st["origins"]:
        for kv in o["localStorage"]:
            if "auth-token" in kv["name"]: kv["value"]=json.dumps(sess)
    return st
from playwright.async_api import async_playwright, expect
B="http://localhost:8080"
async def greet(browser, who, when, vp=(1280,1800)):
    c=await browser.new_context(viewport={"width":vp[0],"height":vp[1]},storage_state=fresh_state(who) if who!="guest" else None)
    p=await c.new_page(); errs=[]
    p.on("pageerror", lambda e: errs.append(str(e)))
    await p.clock.install(time=when)
    try:
        await p.goto(B+"/", wait_until="domcontentloaded")
        if who=="guest":
            await expect(p.get_by_role("heading", level=1).first).to_be_visible()
            await expect(p.get_by_test_id("smart-welcome-title")).to_have_count(0)
            return None, p, c, errs
        sub=p.get_by_test_id("smart-welcome-subtitle")
        await expect(sub).to_have_text(re.compile(r"\w{3,}"), timeout=20000)
        t=await p.get_by_test_id("smart-welcome-title").inner_text(); s=await sub.inner_text()
        return (t,s), p, c, errs
    except Exception:
        print(p.url); print((await p.locator("body").aria_snapshot())[:3000]); await p.screenshot(path="/tmp/browser/smart-welcome/failure.png"); raise
async def main():
    d1=datetime.datetime(2026,12,11,23,58,0); d2=datetime.datetime(2026,12,12,10,0,0)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(headless=True)
        g,p,c,e=await greet(b,"guest",d1); print("check 1 ok: guest sees the public heading, no member greeting", e); await c.close()
        for who in ("buyera","seller"):
            a,p,c,e=await greet(b,who,d1); print(who,"day 1:",a)
            assert "@example" not in a[0] and ".com" not in a[0], a
            assert await p.locator("h1").count()==1
            await p.get_by_test_id("smart-welcome-title").screenshot(path=f"/tmp/browser/smart-welcome/{who}-title.png")
            await p.reload(wait_until="domcontentloaded")
            await expect(p.get_by_test_id("smart-welcome-subtitle")).to_have_text(a[1], timeout=20000)
            await expect(p.get_by_test_id("smart-welcome-title")).to_have_text(a[0])
            print(f"check ok: {who} same greeting after refresh")
            # stay on the page across local midnight
            await p.clock.fast_forward("00:03:00")
            await expect(p.get_by_test_id("smart-welcome-subtitle")).not_to_have_text(a[1], timeout=10000)
            n=(await p.get_by_test_id("smart-welcome-title").inner_text(), await p.get_by_test_id("smart-welcome-subtitle").inner_text())
            print(f"check ok: {who} changed at midnight without reload ->", n, "errors:", e); await c.close()
            a2,p,c,e=await greet(b,who,d2); assert a2==n,(a2,n); print(f"check ok: {who} next-day load matches the post-midnight greeting"); await c.close()
        a,p,c,e=await greet(b,"buyera",d1,(390,844))
        box=await p.get_by_test_id("smart-welcome-title").bounding_box(); sw=await p.evaluate("document.documentElement.scrollWidth")
        assert box["x"]+box["width"]<=390 and sw<=390,(box,sw); print("check ok: phone fits, no sideways scroll", box["height"])
        await p.screenshot(path="/tmp/browser/smart-welcome/phone.png", clip={"x":0,"y":0,"width":390,"height":420}); await c.close()
        await b.close()
asyncio.run(main())
