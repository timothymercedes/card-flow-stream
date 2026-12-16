import sys,asyncio,uuid
sys.path.insert(0,'/dev-server/scripts/journeys')
from market_screen import page_for,through_gates
from common import *
from playwright.async_api import async_playwright,expect
async def main():
 u=the_owner(uuid.uuid4().hex[:8])
 async with async_playwright() as p:
  br,pg=await page_for(p,u.id)
  try:
   async with pg.expect_response(lambda r:'/api/public/beta-status' in r.url):
    await pg.goto('http://localhost:8080/admin/owner/launch-readiness',wait_until='domcontentloaded')
   await expect(pg.get_by_test_id('beta-checking')).to_be_hidden()
   await through_gates(pg,pg.get_by_label('Status',exact=True))
   await expect(pg.get_by_test_id('verdict')).to_have_text('Not ready to launch: 1 failed.'); print('PASS truthful no-launch verdict')
   await pg.get_by_label('Status',exact=True).select_option('partial')
   await expect(pg.get_by_text('10 of 76 checks',exact=True)).to_be_visible(); print('PASS partial results visible and independently filterable')
  except Exception: print(await pg.locator('body').aria_snapshot()); raise
  finally: await br.close()
asyncio.run(main())
