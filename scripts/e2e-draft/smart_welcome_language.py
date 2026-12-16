import asyncio, datetime, re, json, os, urllib.request
from playwright.async_api import async_playwright, expect
src=open('check.py').read().split('async def main')[0]; exec(src)
def setlang(lang):
    PK=os.environ["SUPABASE_PUBLISHABLE_KEY"]; U="http://127.0.0.1:8001"
    r=urllib.request.Request(U+"/auth/v1/token?grant_type=password",data=json.dumps({"email":A["buyera"]["email"],"password":A["buyera"]["password"]}).encode(),headers={"apikey":PK,"Content-Type":"application/json"},method="POST")
    t=json.loads(urllib.request.urlopen(r).read())["access_token"]
    r=urllib.request.Request(U+f"/rest/v1/profiles?id=eq.{A['buyera']['id']}",data=json.dumps({"preferred_language":lang}).encode(),headers={"apikey":PK,"Authorization":"Bearer "+t,"Content-Type":"application/json"},method="PATCH")
    print("set",lang,urllib.request.urlopen(r).status)
async def main():
    en=json.load(open("/dev-server/src/i18n/inspiration/en.json"))
    async with async_playwright() as pw:
        b=await pw.chromium.launch(headless=True); day=datetime.datetime(2026,12,11,12,0,0); shown={}
        try:
            for lang in ("en","es","ja"):
                setlang(lang)
                c=await b.new_context(viewport={"width":390,"height":844},storage_state=fresh_state("buyera")); p=await c.new_page()
                await p.clock.install(time=day); await p.goto(B+"/", wait_until="domcontentloaded")
                await expect(p.locator("html")).to_have_attribute("lang", lang, timeout=20000)
                sub=p.get_by_test_id("smart-welcome-subtitle"); want=None
                if lang!="en":
                    lib,idx=next((k,v.index(shown["en"][1])) for k,v in en.items() if shown["en"][1] in v)
                    want=json.load(open(f"/dev-server/src/i18n/inspiration/{lang}.json"))[lib][idx]
                    await expect(sub).to_have_text(want, timeout=20000)
                else: await expect(sub).to_have_text(re.compile(r"\S{2,}"), timeout=20000)
                shown[lang]=(await p.get_by_test_id("smart-welcome-title").inner_text(), await sub.inner_text()); print(lang, shown[lang])
                await p.screenshot(path=f"/tmp/browser/smart-welcome/lang-{lang}.png", clip={"x":0,"y":0,"width":390,"height":380}); await c.close()
            print("check ok: es and ja show the same day's sentence in their language")
        finally:
            setlang("en"); await b.close()
asyncio.run(main())
