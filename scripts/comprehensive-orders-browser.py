import asyncio,json,re
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.async_api import async_playwright,expect
from lovable_playwright_defaults import signed_in_context
OUT=Path('/tmp/browser/comprehensive-orders')
session=json.loads(Path('/root/.cache/lovable-auth/session.json').read_text())['session']
UID=session['user']['id']
base={'buyer_id':UID,'seller_id':'00000000-0000-4000-8000-000000000009','amount':10,'quantity':1,'created_at':'2026-12-20T00:00:00Z','payment_status':'paid','status':'pending','shipping_status':'pending_shipment','commission_rate':.08}
fixtures=[]
for i,state in enumerate(['pending','shipped','delivered','delivered','refunded','cancelled','pending','pending','pending']):
 o={**base,'id':f'00000000-0000-4000-8000-{i+1:012d}','order_number':f'FIXTURE-{i+1:03d}','title':f'Isolated order {i+1}','status':state}
 if state=='refunded':o.update(payment_status='refunded',refunded_amount=10)
 if state=='cancelled':o['payment_status']='cancelled'
 if state=='delivered':o.update(shipping_status='delivered',carrier_delivered_at='2026-12-25T00:00:00Z',tracking_number=f'ISOLATED-{i}')
 if state=='shipped':o.update(shipping_status='in_transit',first_scan_at='2026-12-25T00:00:00Z',tracking_number=f'ISOLATED-{i}')
 if i==6:o.update(company_retail=True)
 fixtures.append(o)
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await signed_in_context(browser,viewport={'width':1280,'height':1800})
  blocked=[]
  requests=[]
  async def intercept(route):
   req=route.request;u=urlparse(req.url)
   if '/src/' not in u.path and '/node_modules/' not in u.path: requests.append({'host':u.hostname,'path':u.path,'method':req.method})
   if u.path=='/api/public/beta-status':return await route.fulfill(json={'ok':True})
   if '/_serverFn/' in u.path:return await route.fulfill(status=503,body='Read-only isolated UI check')
   if '/auth/v1/user' in u.path:return await route.fulfill(json=session['user'])
   if '/rest/v1/' in u.path:
    table=u.path.split('/rest/v1/')[-1]
    if req.method not in ['GET','HEAD','OPTIONS']:
     blocked.append({'path':u.path,'method':req.method});return await route.fulfill(status=403,json={'message':'Writes disabled for isolated browser check'})
    data=fixtures if table=='orders' and 'buyer_id' in req.url else [{'id':UID,'username':'audit_fixture','display_name':'Isolated reviewer','seller_status':'approved','interest_categories':[],'tos_accepted':True,'guidelines_accepted':True,'agreements_version':'1.2','agreements_review_required':False}] if table=='profiles' else []
    total=len(data);offset=int(parse_qs(u.query).get('offset',['0'])[0]);data=data[offset:offset+200]
    return await route.fulfill(json=data,headers={'Content-Range':f'{offset}-{max(offset,offset+len(data)-1)}/{total}','Access-Control-Expose-Headers':'Content-Range','Access-Control-Allow-Origin':'*'})
   if u.hostname not in ['localhost','127.0.0.1']:
    return await route.fulfill(status=403,body='External access disabled in isolated UI check')
   if req.method not in ['GET','HEAD','OPTIONS']:
    blocked.append({'path':u.path,'method':req.method});return await route.fulfill(status=403,body='Writes disabled')
   await route.continue_()
  await context.route('**/*',intercept)
  page=await context.new_page()
  try:
   await page.goto('http://localhost:8080/orders?section=orders',wait_until='domcontentloaded')
   await expect(page.get_by_role('heading',name='My Purchases & Orders',exact=True)).to_be_visible()
   await expect(page.get_by_test_id('order-source-all')).to_be_visible()
   await expect(page.get_by_test_id('list-controls').get_by_role('tab',name='All5',exact=True)).to_be_visible()
   controls=page.get_by_test_id('list-controls')
   await controls.get_by_role('tab',name='Refunded1',exact=True).click()
   await expect(controls.get_by_role('tab',name='Refunded1',exact=True)).to_have_attribute('aria-selected','true')
   await expect(page.get_by_text('Isolated order 5',exact=True)).to_be_visible()
   await expect(page.get_by_text('Isolated order 3',exact=True)).to_have_count(0)
   await controls.get_by_role('tab',name='Delivered2',exact=True).click()
   await expect(controls.get_by_role('tab',name='Delivered2',exact=True)).to_have_attribute('aria-selected','true')
   await expect(page.get_by_text('Isolated order 3',exact=True)).to_be_visible()
   await expect(page.get_by_text('Isolated order 4',exact=True)).to_be_visible()
   details=page.get_by_role('button',name='Show details and actions',exact=True)
   await expect(details).to_have_count(2)
   await details.first.click()
   await expect(details).to_have_count(1)
   await details.click()
   await expect(page.get_by_role('button',name='Hide details',exact=True)).to_have_count(2)
   await expect(page.get_by_role('button',name='Confirm Delivery',exact=True)).to_have_count(0)
   await page.get_by_test_id('orders-section-history').click()
   await expect(controls.get_by_role('tab',name='All4',exact=True)).to_have_attribute('aria-selected','true')
   await controls.get_by_role('tab',name='Delivered2',exact=True).click()
   await expect(controls.get_by_role('tab',name='Delivered2',exact=True)).to_have_attribute('aria-selected','true')
   await expect(page.get_by_text('Isolated order 3',exact=True)).to_be_visible()
   await controls.get_by_role('tab',name='All4',exact=True).click()
   await expect(page.get_by_test_id('order-source-pb_store')).to_have_text('PB Store')
   await expect(page.get_by_role('tab',name='PB Hub',exact=True)).to_have_count(0)
   await page.screenshot(path=str(OUT/'desktop.png'))
   await page.set_viewport_size({'width':390,'height':844})
   await controls.get_by_role('tab',name='Refunded1',exact=True).click()
   await expect(page.get_by_text('Isolated order 5',exact=True)).to_be_visible()
   width=await page.evaluate('({viewport:innerWidth,content:document.documentElement.scrollWidth})')
   assert width['content']<=width['viewport'],width
   await page.screenshot(path=str(OUT/'phone.png'))
   (OUT/'results.json').write_text(json.dumps({'environment':'localhost, isolated browser-only fixtures; all external requests and mutations blocked','checks':['Refunded count and displayed rows match','Delivered count and displayed rows match','Specific status ignores Active/History split','Tracked deliveries have no buyer confirmation control','PB Store has no duplicate PB Hub filter','390px has no document overflow'],'blocked_mutations':len(blocked),'status':'PASS'},indent=2))
  except Exception:
   (OUT/'requests.json').write_text(json.dumps(requests,indent=2));print(await page.locator('body').aria_snapshot());raise
  finally:await context.close();await browser.close()
asyncio.run(main())
