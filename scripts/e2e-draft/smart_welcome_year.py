import asyncio, datetime, re, json
from playwright.async_api import async_playwright, expect
src=open('check.py').read().split('async def main')[0]; exec(src)
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(headless=True)
        # 1) a whole year on screen without reloading: advance the clock day by day
        c=await b.new_context(viewport={"width":1280,"height":1800},storage_state=fresh_state("buyera")); p=await c.new_page(); errs=[]
        p.on("pageerror", lambda e: errs.append(str(e)))
        await p.clock.install(time=datetime.datetime(2026,12,11,23,59,30))
        await p.goto(B+"/", wait_until="domcontentloaded")
        sub=p.get_by_test_id("smart-welcome-subtitle"); ttl=p.get_by_test_id("smart-welcome-title")
        await expect(sub).to_have_text(re.compile(r"\w{3,}"), timeout=20000)
        seen=[]; titles=[]
        for d in range(365):
            cur=await sub.inner_text(); seen.append(cur); titles.append(await ttl.inner_text())
            await p.clock.fast_forward("24:00:00")
            await expect(sub).not_to_have_text(cur, timeout=10000)
        print("days shown:",len(seen),"distinct subtitles:",len(set(seen)),"distinct greetings:",len(set(titles)),"adjacent greeting repeats:",sum(1 for i in range(1,365) if titles[i]==titles[i-1]),"errors:",errs)
        assert len(set(seen))==365
        en=json.load(open("/dev-server/src/i18n/inspiration/en.json")); allen={s for v in en.values() for s in v}
        assert all(s in allen for s in seen); print("check ok: every subtitle shown is from the library; sample:",seen[:3])
        await c.close()
        # 2) Spanish and Japanese show the translated sentence for the same day
        day=datetime.datetime(2026,12,11,12,0,0); shown={}
        for lang in ("en","es","ja"):
            st=fresh_state("buyera")
            for o in st["origins"]: o["localStorage"]=[kv for kv in o["localStorage"] if kv["name"]!="pbl_lang"]+[{"name":"pbl_lang","value":lang}]
            c=await b.new_context(viewport={"width":390,"height":844},storage_state=st); p=await c.new_page()
            await p.clock.install(time=day); await p.goto(B+"/", wait_until="domcontentloaded")
            sub=p.get_by_test_id("smart-welcome-subtitle"); await expect(sub).to_have_text(re.compile(r"\S{2,}"), timeout=20000)
            shown[lang]=(await p.get_by_test_id("smart-welcome-title").inner_text(), await sub.inner_text())
            await p.screenshot(path=f"/tmp/browser/smart-welcome/lang-{lang}.png", clip={"x":0,"y":0,"width":390,"height":380}); await c.close()
        print(shown)
        lib,idx=next((k,v.index(shown["en"][1])) for k,v in en.items() if shown["en"][1] in v)
        for lang in ("es","ja"):
            assert json.load(open(f"/dev-server/src/i18n/inspiration/{lang}.json"))[lib][idx]==shown[lang][1]
        print("check ok: es and ja show the same day's sentence in their language")
        await b.close()
asyncio.run(main())
