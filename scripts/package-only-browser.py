import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright,expect
from lovable_playwright_defaults import signed_in_context
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  c=await signed_in_context(b,viewport={'width':1280,'height':1800})
  blocked=[]
  uid=json.loads(Path('/root/.cache/lovable-auth/session.json').read_text())['session']['user']['id']
  fixture={'id':'00000000-0000-4000-8000-000000000010','seller_id':uid,'buyer_id':'00000000-0000-4000-8000-000000000001','title':'Package-only UI fixture','order_number':'UI-ONLY','amount':10,'quantity':1,'payment_status':'paid','status':'pending','shipping_status':'pending_shipment','created_at':'2026-12-29T00:00:00Z','commission_rate':.08}
  async def guard(r):
   if '/rest/v1/orders?' in r.request.url and r.request.method in ['GET','HEAD']:
    await r.fulfill(json=[fixture],headers={'Content-Range':'0-0/1','Access-Control-Expose-Headers':'Content-Range'}); return
   if r.request.method not in ['GET','HEAD','OPTIONS']:
    blocked.append(r.request.url.split('?')[0]); await r.fulfill(status=403,body='Read-only verification'); return
   await r.continue_()
  await c.route('**/*',guard)
  page=await c.new_page()
  try:
   await page.goto('http://localhost:8080/store/manage/orders',wait_until='domcontentloaded')
   await expect(page.get_by_role('button',name='Order details & fulfillment',exact=True).first).to_be_visible()
   await page.get_by_role('button',name='Order details & fulfillment',exact=True).first.click()
   await expect(page.get_by_role('button',name='Hide order details',exact=True)).to_be_visible()
   await expect(page.get_by_test_id('item-check')).to_have_count(0)
   await expect(page.get_by_role('button',name='No barcode — I checked it by hand',exact=True)).to_have_count(0)
   await expect(page.get_by_role('button',name='Generate Shipping Label',exact=True).first).to_be_visible()
   await page.screenshot(path='/tmp/browser/package-only/desktop.png')
   await page.set_viewport_size({'width':390,'height':844})
   await expect(page.get_by_test_id('item-check')).to_have_count(0)
   await expect(page.get_by_role('button',name='Generate Shipping Label',exact=True).first).to_be_visible()
   await page.screenshot(path='/tmp/browser/package-only/phone.png')
   print('PASS signed-in seller page with one read-only UI fixture (not transaction proof): no item checks; label generation remains available on desktop and phone; writes blocked:',len(blocked))
  except Exception:
   print(await page.locator('body').aria_snapshot()); raise
  finally: await c.close(); await b.close()
asyncio.run(main())
