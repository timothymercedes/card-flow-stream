"""Guest RPC rejection is real; page data are fully intercepted fixtures, no remote writes."""
import asyncio,sys,json
from pathlib import Path
from playwright.async_api import async_playwright
sys.dont_write_bytecode=True
import fixture_base as F
D=Path('/tmp/browser/store-guardrails');D.mkdir(parents=True,exist_ok=True);F.D=D

async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  c=await b.new_context();page=await c.new_page()
  await page.goto('http://localhost:8080/shop')
  denial=await page.evaluate('''async()=>{const {saveStoreBranding}=await import('/src/lib/storeStudio.functions.ts');const result=await saveStoreBranding({data:{bio:null,accent_color:'#10b981',social_links:{},featured_listing_ids:[]}});return result instanceof Response ? result.status : 200;}''')
  assert denial==401;await c.close()
  c=await b.new_context();page=await c.new_page();await page.goto('http://localhost:8080/shop')
  denials=await page.evaluate('''async()=>{const {savePersonalLook}=await import('/src/lib/personalCustomization.functions.ts');const {savePersonalIdentity,preparePersonalMedia}=await import('/src/lib/personalProfileCandidate.functions.ts');const results=[];for(const [fn,data] of [[savePersonalLook,{profile_layout:'classic',profile_cover_position:50}],[savePersonalIdentity,{username:'collector',display_name:'Collector',bio:'',audience:'only_me'}],[preparePersonalMedia,{post_id:null,slot:'avatar',kind:'image',extension:'jpg'}]]){const result=await fn({data});results.push(result instanceof Response?result.status:200);}return results;}''')
  assert denials==[401,401,401],denials;await c.close()
  errors=[]
  for width in [1280,390,360]:
   F.mode='populated';c=await b.new_context(viewport={'width':width,'height':1800 if width==1280 else 844});await c.route('**/*',F.handle)
   page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto('http://localhost:8080/shop');await page.get_by_role('heading',name='PB Store',exact=True).wait_for()
   await page.get_by_text('PB Store is not open for purchases.',exact=True).wait_for();await F.capture(page,f'{width}-pb-store')
   await page.goto('http://localhost:8080/bazaar');await page.get_by_role('heading',name='PB Bazaar',exact=True).wait_for()
   await page.get_by_text('Loading stores…',exact=True).wait_for(state='hidden')
   await page.get_by_text('Loading products…',exact=True).wait_for(state='hidden')
   await page.get_by_role('link',name='Bazaar cart').wait_for();await F.capture(page,f'{width}-bazaar')
   for label in ['Make Offer','Auctions','Place bid','Buy Now']:
    assert await page.get_by_role('button',name=label,exact=True).count()==0
   await page.goto('http://localhost:8080/seller/layout.review');await page.get_by_role('heading',name='Review Card Studio',exact=True).wait_for()
   assert await page.get_by_role('button',name='Customize Store',exact=True).count()==0
   assert await page.get_by_role('textbox',name='Studio store bio').count()==0
   await page.get_by_role('textbox',name='Search this storefront').wait_for()
   for name in ['All','Buy Now','Auctions','Make Offer']:await page.get_by_role('button',name=name,exact=True).wait_for()
   await F.capture(page,f'{width}-store-guest')
   await c.close()
  assert not errors,errors
  (D/'results.json').write_text(json.dumps({'widths':[1280,390,360],'guest_real_rpc':'denied','remote_writes':0,'page_errors':errors,'authenticated_cross_account':'isolated handler tests only'},indent=2))
  print('PASS real guest store, personal appearance/identity/media RPC HTTP 401; separate retail pages/carts; marketplace modes retained; guest editor absent; 1280/390/360; no overflow/errors.')
  await b.close()
asyncio.run(main())