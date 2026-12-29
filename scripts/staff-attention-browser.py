import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
OID='00000000-0000-4000-8000-000000000021'
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  c=await signed_in_context(b,viewport={'width':1280,'height':1800})
  blocked=[]; seen=[]
  req={'id':'00000000-0000-4000-8000-000000000020','order_id':OID,'requested_by':'00000000-0000-4000-8000-000000000001','requested_by_role':'buyer','reason':'UI fixture: seller is not answering','status':'escalated','created_at':'2026-12-27T10:00:00Z','resolved_at':None,'admin_note':None}
  order={'id':OID,'order_number':'UI-ONLY','title':'Attention UI fixture','amount':12.5,'payment_status':'paid'}
  async def guard(r):
   u=r.request.url; m=r.request.method
   if '/rest/v1/order_cancellations?' in u and m in ['GET','HEAD']:
    seen.append(u)
    rows=[req] if 'status=eq.escalated' in u else []
    await r.fulfill(json=rows if m=='GET' else None,headers={'Content-Range':f'0-0/{len(rows)}' if rows else '*/0','Access-Control-Expose-Headers':'Content-Range','Access-Control-Allow-Origin':'*'}); return
   if '/rest/v1/orders?' in u and OID in u and m=='GET':
    await r.fulfill(json=[order],headers={'Access-Control-Allow-Origin':'*'}); return
   if m not in ['GET','HEAD','OPTIONS'] and '/rest/v1/' in u and '/rpc/' not in u:
    blocked.append(u.split('?')[0]); await r.fulfill(status=403,body='Read-only verification'); return
   await r.continue_()
  await c.route('**/*',guard)
  page=await c.new_page()
  try:
   await page.goto('http://localhost:8080/admin?tab=orders&filter=issues&attention=open',wait_until='domcontentloaded')
   panel=page.get_by_test_id('management-attention')
   await expect(panel).to_be_visible()
   await expect(panel.get_by_text('Order help requests',exact=True)).to_be_visible()
   await expect(panel.get_by_text('Orders needing attention',exact=True)).to_have_count(0)
   await expect(page.get_by_role('heading',name='Enter your personal access code')).to_be_visible()
   href=await panel.get_by_role('link',name='View Now: Order help requests',exact=True).get_attribute('href')
   assert 'filter=requests' in href and 'tab=orders' in href, href
   await page.screenshot(path='desktop.png')
   await page.set_viewport_size({'width':390,'height':844})
   await expect(page.get_by_test_id('management-attention').get_by_text('Order help requests',exact=True)).to_be_visible()
   await page.screenshot(path='phone.png')
   print('PASS panel label and View Now target on desktop and phone; the request list sits behind the personal staff code and was NOT opened (fixture count, writes blocked):',len(blocked), 'count/list reads:',len(seen))
  except Exception:
   print((await page.locator('body').aria_snapshot())[:6000]); raise
  finally: await c.close(); await b.close()
asyncio.run(main())
