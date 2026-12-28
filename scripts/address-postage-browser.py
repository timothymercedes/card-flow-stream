import asyncio,json,re
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright,expect
from lovable_playwright_defaults import signed_in_context
OUT=Path(__file__).parent
session=json.loads(Path('/root/.cache/lovable-auth/session.json').read_text())['session'];uid=session['user']['id']
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await signed_in_context(browser,viewport={'width':1280,'height':1800})
  counts={'quotes':0,'saves':0,'blocked':0}; ids={}
  async def intercept(route):
   req=route.request;u=urlparse(req.url)
   if u.path=='/api/public/beta-status':return await route.fulfill(json={'ok':True})
   if '/_serverFn/' in u.path:
    fid=u.path.split('/')[-1]
    result={'stiff':False} if fid==ids.get('envelopePackageDefaultsFn') else {'available':True,'test':True,'reason':None} if fid==ids.get('envelopePostageAccessFn') else [] if fid==ids.get('envelopeBundleMatesFn') else {'ok':False} if fid==ids.get('reprintEnvelopePostageFn') else None
    if fid==ids.get('quoteEnvelopePostageFn'):counts['quotes']+=1;result={'ok':True,'amountUsd':'0.78','nonmachinable':False}
    if fid==ids.get('checkDeliveryAddress'): result={'status':'unconfirmed','reasons':['Isolated test: address not found'],'suggestion':None}
    if fid==ids.get('saveVerifiedShippingAddress'):counts['saves']+=1
    if result is not None:return await route.fulfill(json={'result':result,'context':{}})
    counts['blocked']+=1;return await route.fulfill(status=403,json={'error':'Writes disabled in browser-only test'})
   if '/auth/v1/user' in u.path:return await route.fulfill(json=session['user'])
   if '/rest/v1/' in u.path:
    if req.method not in ['GET','HEAD','OPTIONS']:counts['blocked']+=1;return await route.fulfill(status=403,json={'message':'Writes disabled'})
    data=[{'id':uid,'username':'address_fixture','full_name':'Test Buyer','address_line1':'123 Test St Apt 4','address_city':'Buffalo','address_state':'NY','address_zip':'14202','address_country':'US','phone':'','interest_categories':[],'tos_accepted':True,'guidelines_accepted':True,'agreements_version':'1.2','agreements_review_required':False}] if '/profiles' in u.path else [{'id':'00000000-0000-4000-8000-000000000020','buyer_id':uid,'seller_id':'00000000-0000-4000-8000-000000000009','title':'Isolated checkout item','amount':10,'shipping_amount':0.8,'payment_status':'awaiting_payment','status':'pending','quantity':1,'created_at':'2026-12-20T00:00:00Z'}] if '/orders' in u.path else []
    return await route.fulfill(json=data,headers={'Content-Range':f'0-0/{len(data)}','Access-Control-Expose-Headers':'Content-Range','Access-Control-Allow-Origin':'*'})
   if u.hostname not in ['localhost','127.0.0.1']:return await route.fulfill(status=403,body='External access disabled')
   if req.method not in ['GET','HEAD','OPTIONS']:counts['blocked']+=1;return await route.fulfill(status=403,body='Writes disabled')
   await route.continue_()
  await context.route('**/*',intercept)
  # Function IDs are copied from served RPC modules, never from a guessed hash.
  for module in ['shippingProviders','addressCheck']:
   res=await context.request.get(f'http://localhost:8080/src/lib/{module}.functions.ts')
   ids.update(dict(re.findall(r'export const (\w+).*?createClientRpc\("([a-f0-9]+)"\)',await res.text())))
  page=await context.new_page()
  try:
   await page.goto('http://localhost:8080/settings',wait_until='domcontentloaded')
   await expect(page.get_by_role('searchbox',name='Search settings',exact=True)).to_be_visible()
   shipping=page.get_by_role('link',name='Shipping addresses Where your orders are delivered.',exact=True)
   await expect(shipping).to_be_visible()
   assert (await shipping.bounding_box())['y']<600
   await shipping.click()
   await expect(page.get_by_role('button',name='Save shipping address',exact=True)).to_be_visible()
   await page.get_by_role('button',name='Save shipping address',exact=True).click()
   await expect(page.get_by_test_id('address-unconfirmed')).to_be_visible()
   await expect(page.get_by_role('button',name='Save shipping address',exact=True)).to_be_disabled()
   await expect(page.get_by_role('button',name='Save anyway',exact=True)).to_have_count(0)
   assert counts['saves']==0
   await page.get_by_role('button',name='Save shipping address',exact=True).screenshot(path=str(OUT/'address-refusal.png'))
   await page.screenshot(path=str(OUT/'address-desktop.png'))
   await page.set_viewport_size({'width':420,'height':912})
   await page.screenshot(path=str(OUT/'address-phone.png'))
   await page.goto('http://localhost:8080/cart',wait_until='domcontentloaded')
   await expect(page.get_by_role('button',name='Change',exact=True)).to_be_visible()
   await page.get_by_role('button',name='Change',exact=True).click()
   await expect(page.get_by_role('button',name='Save shipping address',exact=True)).to_be_visible()
   assert '/cart' in page.url
   await page.goto('http://localhost:8080/settings',wait_until='domcontentloaded')
   await expect(page.get_by_role('searchbox',name='Search settings',exact=True)).to_be_visible()
   await expect(page.get_by_role('link',name='Shipping addresses Where your orders are delivered.',exact=True)).to_be_visible()
   assert (await page.get_by_role('link',name='Shipping addresses Where your orders are delivered.',exact=True).bounding_box())['y'] < 650
   await page.screenshot(path=str(OUT/'settings-phone.png'))
   # Mount the unchanged served postage form inside the running app's router context, with browser-only RPC answers.
   await page.evaluate('''async () => {
    const React = await import('/@oj-deps/react__oj_named.mjs?v=755c96f0');
    const {createRoot} = await import('/@oj-deps/react-dom_client__oj_named.mjs?v=755c96f0');
    const {RouterContextProvider} = await import('/@fs/persist/node_modules/@tanstack/react-router/dist/esm/index.dev.js');
    const {EnvelopePostage} = await import('/src/components/seller/EnvelopePostage.tsx');
    const el=document.createElement('div');el.style='position:fixed;inset:0;z-index:999999;background:var(--background);overflow:auto;padding:16px';document.body.append(el);
    createRoot(el).render(React.createElement(RouterContextProvider,{router:window.__TSR_ROUTER__},React.createElement(EnvelopePostage,{orderId:'00000000-0000-4000-8000-000000000001',quantity:1,onPrinted:()=>{}})));
   }''')
   await expect(page.get_by_role('button',name='Adjust size / weight',exact=True)).to_be_visible()
   await expect(page.get_by_test_id('envelope-weightOz')).to_have_count(0)
   await expect(page.get_by_test_id('envelope-bends')).to_be_checked()
   await page.get_by_role('checkbox',name='These details match my finished envelope',exact=True).check()
   await expect(page.get_by_test_id('envelope-postage-price')).to_contain_text('$0.78')
   assert counts['quotes']==1,counts
   await expect(page.get_by_role('button',name='Generate Shipping Label · $0.78',exact=True)).to_be_visible()
   await page.screenshot(path=str(OUT/'envelope-phone.png'))
   await page.get_by_role('button',name='Adjust size / weight',exact=True).click()
   await expect(page.get_by_test_id('envelope-weightOz')).to_be_visible()
   await expect(page.get_by_test_id('envelope-postage-price')).to_have_count(0)
   await page.get_by_test_id('envelope-weightOz').fill('1.2')
   await page.get_by_role('button',name='Done adjusting',exact=True).click()
   await page.get_by_role('checkbox',name='These details match my finished envelope',exact=True).check()
   await expect(page.get_by_test_id('envelope-postage-price')).to_be_visible()
   assert counts['quotes']==2,counts
   await page.set_viewport_size({'width':1280,'height':1800})
   await page.screenshot(path=str(OUT/'envelope-desktop.png'))
   (OUT/'results.json').write_text(json.dumps({'status':'PASS','environment':'localhost, isolated browser-only address/order fixtures; external requests and mutations blocked','checks':['Shipping addresses near top of Settings','Unverified save blocks without a save-anyway option','Collapsed envelope fields','Recorded flexibility preset','Automatic price after package confirmation','Adjusting dimensions clears price and requires confirmation','Cart Change opens address form without leaving checkout'],'counts':counts},indent=2))
   print('PASS: settings placement, strict save refusal, compact postage and automatic re-quote; no labels purchased',counts)
  except Exception:
   print(await page.locator('body').aria_snapshot());await page.screenshot(path=str(OUT/'failure.png'));raise
  finally:await context.close();await browser.close()
asyncio.run(main())
