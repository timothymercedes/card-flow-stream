import os,sys,asyncio,uuid
sys.path.insert(0,'/dev-server/scripts/journeys')
from market_screen import page_for,through_gates
from common import *
from playwright.async_api import async_playwright,expect
async def main():
 u=Member('stscreen',uuid.uuid4().hex[:8]); accept_agreements(u); must(*svc('POST','/rest/v1/user_roles',{'user_id':u.id,'role':'admin'}))
 async with async_playwright() as p:
  br,pg=await page_for(p,u.id)
  try:
   async with pg.expect_response(lambda r:'/api/public/beta-status' in r.url):
    await pg.goto('http://localhost:8080/admin/timesheet',wait_until='domcontentloaded')
   await expect(pg.get_by_test_id('beta-checking')).to_be_hidden()
   ack=pg.get_by_role('button',name='Acknowledge',exact=True); await through_gates(pg,ack)
   await expect(ack).to_be_disabled(); print('PASS monitoring acknowledgment required')
   await pg.get_by_label('I have read and understand what is and is not recorded.',exact=True).check(); await ack.click()
   clock=pg.get_by_role('button',name='Clock in',exact=True); await expect(clock).to_be_enabled(); await clock.click()
   out=pg.get_by_role('button',name='Clock out',exact=True); await expect(out).to_be_enabled(); print('PASS clock in on screen')
   await pg.get_by_role('button',name='Start break',exact=True).click(); end=pg.get_by_role('button',name='End break',exact=True); await expect(end).to_be_enabled(); await end.click(); print('PASS start and end break on screen')
   await expect(pg.get_by_role('button',name='Start break',exact=True)).to_be_enabled(); await out.click(); await expect(clock).to_be_enabled(); await expect(out).to_be_disabled(); print('PASS clock out on screen')
   await pg.set_viewport_size({'width':375,'height':812}); assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'); print('PASS staff timesheet phone width')
   await pg.screenshot(path='/tmp/browser/stafftime/phone.png')
  except Exception: print(await pg.locator('body').aria_snapshot()); raise
  finally: await br.close()
asyncio.run(main())
