import asyncio,json,base64,time,re
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright
D=Path("/tmp/browser/design-studios")
D.mkdir(parents=True,exist_ok=True)
OWNER='11111111-1111-4111-8111-111111111111'
OTHER='22222222-2222-4222-8222-222222222222'
photo='/src/assets/profile-demo/grading-desk.jpg'
profile={'id':OWNER,'username':'layout.review','full_name':'Layout Review','is_seller':True,'seller_status':'approved','onboarding_completed':True,'bio':'Collectibles, carefully selected.','shop_name':'Review Card Studio','banner_url':photo,'avatar_url':photo,'featured_listing_ids':['fixture-1','fixture-2'],'social_links':{},'interests':[],'age_verified':True,'tos_accepted':True,'guidelines_accepted':True,'agreements_version':'1.2','agreements_review_required':False}
posts=[{'id':'post-1','caption':'A closer look at the collection.','audience':'only_me','pinned':False,'collectible_id':None,'created_at':'2026-11-29T00:00:00Z','allow_comments':True},{'id':'post-2','caption':'Every collection begins with a story.','audience':'only_me','pinned':False,'collectible_id':None,'created_at':'2026-11-28T00:00:00Z','allow_comments':True}]
media=[{'id':'media-'+slot,'slot':slot,'object_path':OWNER+'/'+slot+'.jpg','kind':'image','post_id':None,'created_at':'2026-11-29T00:00:00Z'} for slot in ['avatar','cover0','cover1','cover2']]
model={'unavailable':False,'needsSetup':False,'identity':{'user_id':OWNER,'username':'layout.review','display_name':'Layout Review','bio':'Collector of cards and the stories behind them.','audience':'only_me'},'posts':posts,'media':media,'comments':[],'reactions':[],'cards':[]}
listings=[{'id':'fixture-'+str(i),'seller_id':OWNER,'title':title,'description':'Disposable layout fixture','image_url':photo,'category':'pokemon','product_details':{},'price':price,'buy_now_price':price,'is_auction':False,'auction_status':'active','accepts_offers':i==2,'listing_type':'buy_now','condition':'NM','expires_at':'2027-12-01T00:00:00Z','created_at':'2026-11-29T00:00:00Z'} for i,title,price in [(1,'Collector card fixture',25),(2,'Graded card fixture',40),(3,'Trading card fixture',15),(4,'Card collection fixture',60)]]
unavailable={'unavailable':True,'identity':None,'tier':None,'extras':None,'posts':[],'media':[],'comments':[],'reactions':[],'cards':[],'nextCursor':None}
mode='populated'; records=[];errors=[]
async def handle(route):
 r=route.request;u=urlparse(r.url)
 if '/storage/' in u.path: return await route.fulfill(body=Path('/dev-server/src/assets/profile-demo/grading-desk.jpg').read_bytes(),content_type='image/jpeg')
 if '/_server' in u.path:
  name=base64.b64decode(u.path.rsplit('/',1)[-1]+'===').decode(errors='ignore')
  value=model if 'loadPersonalCandidate' in name else unavailable if 'loadPersonalVisitor' in name else {'store_logo_url':photo} if 'getProfileLook' in name else []
  if 'loadPersonalCandidate' in name and mode=='profile-error': return await route.fulfill(status=500,json={'error':{'message':'Fixture unavailable'}})
  if 'loadPersonalCandidate' in name and mode=='no-profile': value={**model,'needsSetup':True,'identity':{**model['identity'],'bio':''},'posts':[],'media':[]}
  return await route.fulfill(json={'result':value})
 if '/api/public/beta-status' in u.path:return await route.fulfill(json={'ok':True})
 if u.hostname!='localhost' and ('.supabase.' in (u.hostname or '') or '/rest/' in u.path or '/auth/' in u.path or '/storage/' in u.path):
  records.append({'method':r.method,'path':u.path})
  if '/storage/' in u.path: return await route.fulfill(body=Path('/dev-server/src/assets/profile-demo/grading-desk.jpg').read_bytes(),content_type='image/jpeg')
  if '/auth/' in u.path:return await route.fulfill(json={'id':OWNER,'aud':'authenticated','role':'authenticated','email':'fixture@example.invalid','user_metadata':{}})
  if 'public_profile_by_username' in u.path:return await route.fulfill(json=[] if mode=='no-store' else [profile])
  if 'resolve_former_username' in u.path:return await route.fulfill(json=None)
  if 'get_seller_stats' in u.path:return await route.fulfill(json=[])
  if 'completed_count' in u.path:return await route.fulfill(json=0)
  if u.path.endswith('/profiles'):return await route.fulfill(json=profile)
  if u.path.endswith('/listings'):
   if mode=='store-error':return await route.fulfill(status=500,json={'message':'Fixture read error'})
   return await route.fulfill(json=[] if mode=='empty' else listings)
  if u.path.endswith('/follows'):return await route.fulfill(json=[],headers={'content-range':'0-0/12'})
  if u.path.endswith('/live_streams'):return await route.fulfill(json=None)
  return await route.fulfill(json=[])
 if u.hostname!='localhost' and u.hostname not in ['fonts.googleapis.com','fonts.gstatic.com','js.stripe.com']:return await route.fulfill(status=204)
 await route.continue_()
async def signin(page):
 enc=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip('=')
 token=enc({'alg':'HS256','typ':'JWT'})+'.'+enc({'sub':OWNER,'aud':'authenticated','role':'authenticated','exp':int(time.time())+3600})+'.fixture'
 await page.evaluate('''async token=>{const {supabase}=await import('/src/integrations/supabase/client.ts'); await supabase.auth.setSession({access_token:token,refresh_token:'disposable-fixture'});}''',token)
async def capture(page,name):
 await page.screenshot(path=str(D/(name+'.png')))
 w=await page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})')
 assert w['scroll']<=w['width'],(name,w)
 print(name,'overflow',w,'url',page.url)
async def main():
 global mode
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  for width in [1280,390,360]:
   c=await b.new_context(viewport={'width':width,'height':1800 if width==1280 else 844},permissions=['clipboard-read','clipboard-write'])
   await c.route('**/*',handle)
   page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto('http://localhost:8080/@layout.review',wait_until='domcontentloaded')
   await page.get_by_text('This profile isn’t available to you.').wait_for()
   await capture(page,f'{width}-personal-visitor-locked')
   await page.goto('http://localhost:8080/seller/layout.review'); await page.get_by_role('heading',name='Review Card Studio').wait_for(); assert await page.get_by_role('button',name='Customize Store',exact=True).count()==0; await capture(page,f'{width}-store-guest-populated')
   await page.goto('http://localhost:8080/@layout.review'); await signin(page)
   await page.get_by_role('button',name='Edit profile',exact=True).wait_for()
   await page.locator('.personal-cover img').first.wait_for(); await capture(page,f'{width}-personal-owner')
   for tab in ['Posts','About','Photos','Videos','Collectibles','Activity']:
    await page.get_by_role('navigation',name='Personal profile sections').get_by_role('button',name=tab).click()
   await page.get_by_role('button',name='View as visitor').click();await page.get_by_text('This profile isn’t available to you.').wait_for()
   assert await page.get_by_role('button',name='Edit profile',exact=True).count()==0
   await page.get_by_role('button',name='Back to my editor').click()
   await page.get_by_role('button',name='Share profile',exact=True).click()
   assert '/@layout.review' in await page.evaluate('navigator.clipboard.readText()')
   await page.goto('http://localhost:8080/seller/layout.review',wait_until='domcontentloaded')
   await page.get_by_role('button',name='Customize Store',exact=True).wait_for()
   await capture(page,f'{width}-store-owner-populated')
   await page.get_by_role('button',name='Customize Store',exact=True).click()
   await page.get_by_role('textbox',name='Store bio',exact=True).fill('Saved fixture store biography')
   await page.get_by_role('button',name='Save storefront',exact=True).click()
   await page.get_by_text('Storefront updated',exact=True).wait_for()
   await page.get_by_role('dialog').get_by_role('button',name='Preview as Buyer',exact=True).click()
   assert await page.get_by_role('button',name='Customize Store',exact=True).count()==0
   await capture(page,f'{width}-store-buyer-preview')
   for tab in ['Trade','Live','Reviews','Sold','About']:
    await page.get_by_role('navigation',name='Store sections').get_by_role('button',name=re.compile('^'+tab)).click()
   await page.get_by_role('navigation',name='Store sections').get_by_role('button',name='Shop (4)').click()
   await page.get_by_role('textbox',name='Search this storefront').fill('not found')
   await page.get_by_text('No items match your filters.').wait_for()
   await page.get_by_role('textbox',name='Search this storefront').fill('')
   await page.get_by_role('button',name='Copy store link').click()
   assert '/seller/layout.review' in await page.evaluate('navigator.clipboard.readText()')
   await page.keyboard.press('Tab')
   print('focus',await page.evaluate('document.activeElement.tagName'))
   mode='empty';await page.reload();await page.get_by_text('No active listings right now.').wait_for();await capture(page,f'{width}-store-empty')
   mode='store-error';await page.reload();await page.get_by_role('heading',name='Store unavailable').wait_for();await capture(page,f'{width}-store-error')
   mode='no-store';await page.reload();await page.get_by_role('heading',name='Seller not found').wait_for();await capture(page,f'{width}-store-not-found')
   mode='profile-error';await page.goto('http://localhost:8080/@layout.review');await page.reload();await page.get_by_role('button',name='Retry',exact=True).wait_for(timeout=20000);await capture(page,f'{width}-personal-error')
   mode='no-profile';await page.reload();await page.get_by_role('button',name='Set up profile',exact=True).wait_for();await capture(page,f'{width}-personal-no-profile')
   mode='populated';await page.goto('http://localhost:8080/shop');await page.get_by_role('heading',name='PB Store',exact=True).wait_for();await capture(page,f'{width}-pb-store')
   await c.close()
  print('ERRORS',json.dumps(errors)); print('Intercepted remote writes',sum(r['method'] not in ['GET','HEAD'] for r in records));assert not errors,errors
  (D/'observations.json').write_text(json.dumps({'widths':[1280,390,360],'errors':errors,'fixture_remote_requests_intercepted':len(records)},indent=2))
  await b.close()
if __name__=='__main__':asyncio.run(main())
