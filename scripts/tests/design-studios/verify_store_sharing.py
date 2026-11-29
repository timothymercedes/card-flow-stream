"""Isolated share action/alias browser tests; no remote mutations."""
import asyncio,sys,json,re
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.async_api import async_playwright
sys.dont_write_bytecode=True
import fixture_base as F
D=Path('/tmp/browser/store-sharing');D.mkdir(parents=True,exist_ok=True);F.D=D
async def handle(route):
 r=route.request
 body=r.post_data_json if r.post_data else {};query=parse_qs(urlparse(r.url).query)
 requested=body.get('_username') or query.get('_username',[''])[0]
 if 'public_profile_by_username' in r.url and requested=='former.review':return await route.fulfill(json=[])
 if 'resolve_former_username' in r.url:return await route.fulfill(json='layout.review')
 await F.handle(route)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True);results=[];errors=[]
  for width in [1280,390,360]:
   c=await b.new_context(viewport={'width':width,'height':1800 if width==1280 else 844},permissions=['clipboard-read','clipboard-write'],accept_downloads=True);await c.route('**/*',handle)
   page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto('http://localhost:8080/store/former.review')
   # Reconstruct navigation after dev-server module hydration; never bypass the alias itself.
   try:await page.wait_for_url('**/seller/layout.review',wait_until='domcontentloaded',timeout=12000)
   except Exception:
    await page.reload();await page.wait_for_url('**/seller/layout.review',wait_until='domcontentloaded')
   await page.get_by_role('heading',name='Review Card Studio').wait_for()
   assert await page.locator('link[rel=canonical]').get_attribute('href')=='https://pullbidlive.com/seller/layout.review'
   await page.goto('http://localhost:8080/@layout.review');await F.signin(page)
   await page.get_by_role('button',name='Design Studio',exact=True).wait_for(timeout=30000)
   await page.goto('http://localhost:8080/seller/layout.review');await page.get_by_role('button',name='Customize Store',exact=True).wait_for(timeout=30000)
   await page.get_by_role('button',name='Copy Store Link',exact=True).click()
   assert await page.evaluate('navigator.clipboard.readText()')=='https://pullbidlive.com/seller/layout.review'
   if width==1280:
    await page.evaluate("Object.defineProperty(navigator,'share',{configurable:true,value:undefined})")
    await page.get_by_role('button',name='Share Store',exact=True).click();assert await page.evaluate('navigator.clipboard.readText()')=='https://pullbidlive.com/seller/layout.review'
   else:
    await page.evaluate("window.shareCalls=[];Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.shareCalls.push({url:data.url,files:data.files?.map(f=>({name:f.name,size:f.size,type:f.type}))})}});Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true})")
    await page.get_by_role('button',name='Share Store',exact=True).click();assert (await page.evaluate('window.shareCalls'))[0]['url']=='https://pullbidlive.com/seller/layout.review'
   await page.get_by_role('button',name='Store QR & share',exact=True).click();dialog=page.get_by_role('dialog')
   await dialog.get_by_role('img',name='QR code for Review Card Studio').wait_for()
   await dialog.get_by_role('img',name='QR code for Review Card Studio').scroll_into_view_if_needed()
   await page.wait_for_function("()=>{const d=document.querySelector('[role=dialog]');if(!d)return false;const b=d.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight+1}")
   await F.capture(page,f'{width}-share-sheet')
   if width==1280:
    async with page.expect_download() as download:await dialog.get_by_role('button',name='Share QR image',exact=True).click()
    await (await download.value).save_as(str(D/'desktop-share-image.png'))
   else:
    await dialog.get_by_role('button',name='Share QR image',exact=True).click();await page.wait_for_function('window.shareCalls.some(call=>call.files?.length)');calls=await page.evaluate('window.shareCalls');assert calls[-1]['files'][0]['type']=='image/png';assert calls[-1]['files'][0]['size']>100
   await page.evaluate("Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async()=>{throw new Error('fixture-denied')}})")
   await dialog.get_by_role('button',name='Copy Store Link',exact=True).click();await page.get_by_text('Could not copy. Select the public store link and copy it manually.',exact=True).wait_for()
   results.append({'width':width,'former_alias_exact_store':True,'native_or_copy':True,'qr_file_share_or_download':True,'copy_failure_visible':True})
   await c.close()
  assert not errors,errors
  (D/'results.json').write_text(json.dumps({'results':results,'errors':errors,'scope':'intercepted fixtures; native sheet invocation mocked, not physical phone proof'},indent=2))
  print(results);await b.close()
asyncio.run(main())