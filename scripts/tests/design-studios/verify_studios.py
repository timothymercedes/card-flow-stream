import asyncio,json,base64,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright
sys.dont_write_bytecode = True
import fixture_base as F
D=Path("/tmp/browser/design-studios")
D.mkdir(parents=True,exist_ok=True)
writes=[];errors=[];results=[]
F.profile.update(profile_layout='classic',profile_cover_position=50,store_logo_url=F.photo)
async def handle(route):
 r=route.request;u=urlparse(r.url)
 if u.path.endswith('/personal_social_media'): return await route.fulfill(json=F.media)
 if u.path.endswith('/profiles') and r.method=='PATCH':
  body=r.post_data_json; writes.append({'table':'profiles','body':body}); F.profile.update(body)
  return await route.fulfill(json=F.profile)
 if '/_server' in u.path:
  name=base64.b64decode(u.path.rsplit('/',1)[-1]+'===').decode(errors='ignore')
  if 'savePersonalIdentity' in name:
   def decode_identity(v):
    return dict(zip(v['p']['k'],[decode_identity(x) for x in v['p']['v']])) if v.get('t')==10 else v.get('s')
   data=decode_identity(r.post_data_json['t'])['data']
   assert set(data)=={'username','display_name','bio','audience'}
   writes.append({'table':'personal_social_identities','body':data});F.model['identity'].update(data)
   return await route.fulfill(json={'result':data})
  if 'savePersonalLook' in name:
   def decode(v):
    return dict(zip(v['p']['k'],[decode(x) for x in v['p']['v']])) if v.get('t')==10 else v.get('s')
   body=r.post_data_json;data=decode(body['t'])['data']
   assert set(data)=={'profile_layout','profile_cover_position'}
   writes.append({'table':'profiles','body':data});F.profile.update(data)
   return await route.fulfill(json={'result':data})
  if 'saveStoreBranding' in name:
   def decode_store(v):
    if v.get('t')==10:return dict(zip(v['p']['k'],[decode_store(x) for x in v['p']['v']]))
    if v.get('t')==9:return [decode_store(x) for x in v['a']]
    return v.get('s')
   body=r.post_data_json;data=decode_store(body['t'])['data']
   assert set(data).issubset({'bio','accent_color','social_links','featured_listing_ids','store_logo_url','banner_url'})
   writes.append({'table':'profiles','body':data});F.profile.update(data)
   return await route.fulfill(json={'result':F.profile})
  if 'preparePersonalMedia' in name:return await route.fulfill(json={'result':{'id':'binding-fixture','object_path':F.OWNER+'/new-fixture.jpg'}})
  if 'removePersonalMedia' in name:return await route.fulfill(json={'result':{'ok':True}})
 if '/storage/' in u.path and r.method!='GET':
   assert '/listing-images/'+F.OWNER+'/' in u.path,u.path
   writes.append({'table':'storage','path':u.path});return await route.fulfill(json={'Key':'fixture'})
 await F.handle(route)
async def slider(page,label,steps):
 loc=page.get_by_role('slider',name=label,exact=True);await loc.focus()
 for _ in range(steps):await page.keyboard.press('ArrowRight')
 return float(await loc.input_value())
async def drag(page,label):
 area=page.get_by_role('img',name=label,exact=True);await area.scroll_into_view_if_needed();box=await area.bounding_box();assert box
 await page.mouse.move(box['x']+box['width']*.5,box['y']+box['height']*.5);await page.mouse.down();await page.mouse.move(box['x']+box['width']*.6,box['y']+box['height']*.55,steps=6);await page.mouse.up()
async def snap(page,name):
 await page.screenshot(path=str(D/(name+'.png')))
 w=await page.evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');assert w['width']==w['scroll'],(name,w)
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  alias=await p.request.new_context()
  response=await alias.get('http://localhost:8080/store/layout.review',max_redirects=0)
  assert response.status==301,(response.status,await response.text())
  assert response.headers.get('location')=='/seller/layout.review',response.headers
  await alias.dispose()
  for width in [1280,390,360]:
   F.profile.update(profile_layout='classic',profile_cover_position=50,featured_listing_ids=['fixture-1','fixture-2'])
   c=await b.new_context(viewport={'width':width,'height':1800 if width==1280 else 844},accept_downloads=True,permissions=['clipboard-read','clipboard-write']);await c.route('**/*',F.handle)
   page=await c.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
   await page.goto('http://localhost:8080/@layout.review');await F.signin(page)
   await page.get_by_role('button',name='Design Studio',exact=True).wait_for(timeout=30000)
   await c.unroute('**/*',F.handle);await c.route('**/*',handle)
   await page.get_by_role('button',name='Design Studio',exact=True).click()
   await page.get_by_role('textbox',name='Studio public display name').fill('Collector preview')
   await page.get_by_role('textbox',name='Studio personal bio').fill('Unsaved personal chapter')
   await page.get_by_role('region',name='Actual profile portrait sizes').wait_for()
   assert await page.locator('.studio-preview-identity h3').inner_text()=='Collector preview'
   assert await page.get_by_role('textbox',name='Studio public location').is_disabled()
   await page.get_by_role('button',name='Cancel studio',exact=True).click()
   assert F.model['identity']['display_name']=='Layout Review'
   await page.get_by_role('button',name='Design Studio',exact=True).click()
   await page.get_by_role('textbox',name='Studio public display name').fill('Collector journal')
   await page.get_by_role('button',name='Save identity',exact=True).click()
   await page.get_by_text('Personal identity saved and read back.',exact=True).wait_for()
   assert F.model['identity']['display_name']=='Collector journal' and F.profile['shop_name']=='Review Card Studio'
   await page.get_by_role('button',name='Cancel studio',exact=True).click()
   await page.reload();await page.get_by_role('heading',name='Collector journal.',exact=True).wait_for()
   saved_media=list(F.media);F.media[:]=[m for m in saved_media if m['slot'] in ['avatar','cover0']]
   await page.reload();await page.get_by_role('button',name='Design Studio',exact=True).click()
   await page.get_by_role('slider',name='Cover panel 1 y',exact=True).fill('70')
   assert await page.get_by_role('slider',name='Personal cover focal position').input_value()=='70'
   await page.get_by_role('button',name='Save available settings',exact=True).click()
   await page.get_by_text('Available settings saved and read back.',exact=False).wait_for()
   await page.get_by_role('button',name='Cancel studio',exact=True).click();await page.reload()
   await page.wait_for_function("document.querySelector('main[data-personal-layout]')?.style.getPropertyValue('--profile-focal')==='70%'")
   F.media[:]=saved_media;F.profile['profile_cover_position']=50;await page.reload()
   await page.get_by_role('button',name='Design Studio',exact=True).click()
   await page.get_by_role('slider',name='Personal avatar zoom').wait_for();await page.locator('.studio-crop img').first.wait_for()
   await page.get_by_label('Upload Personal avatar',exact=True).set_input_files('/dev-server/src/assets/profile-demo/grading-desk.jpg')
   assert await slider(page,'Personal avatar zoom',10)>1
   await drag(page,'Personal avatar crop area');assert float(await page.get_by_role('slider',name='Personal avatar x').input_value())<50
   await page.get_by_role('button',name='Reset Personal avatar crop').click();assert await page.get_by_role('slider',name='Personal avatar zoom').input_value()=='1'
   await page.get_by_label('personal Avatar shape',exact=True).select_option('circle');await page.get_by_label('personal Avatar size',exact=True).select_option('large');await page.get_by_label('personal Avatar position',exact=True).select_option('right')
   await page.get_by_label('personal Header layout',exact=True).select_option('centered')
   await page.get_by_role('button',name='390px preview',exact=True).click();assert await page.locator('.studio-preview').get_attribute('data-header-layout')=='centered'
   await page.get_by_role('button',name='Move panel 1 right').click();await page.get_by_role('button',name='Remove panel 3',exact=True).click();await page.get_by_role('button',name='Add collage panel',exact=True).click()
   await page.get_by_role('button',name='Tonal background',exact=True).click();await slider(page,'personal overlay',10)
   await page.locator('.studio-preview').scroll_into_view_if_needed();await snap(page,f'{width}-personal-studio-preview')
   before=len(writes);await page.get_by_role('button',name='Cancel studio',exact=True).click();assert len(writes)==before
   await page.get_by_role('button',name='Design Studio',exact=True).click();await page.get_by_label('personal Header layout',exact=True).select_option('compact');await page.get_by_role('button',name='Reset to saved',exact=True).click();assert await page.get_by_label('personal Header layout',exact=True).input_value()=='classic'
   await slider(page,'Personal avatar zoom',4);await page.get_by_role('button',name='Save available settings',exact=True).click();await page.get_by_role('alert').get_by_text('Image saving and removal',exact=False).wait_for()
   await page.get_by_role('button',name='Reset to saved',exact=True).click();await page.get_by_label('personal Header layout',exact=True).select_option('centered');await page.get_by_role('button',name='Save available settings',exact=True).click();await page.get_by_text('Available settings saved and read back.',exact=False).wait_for()
   assert F.profile['profile_layout']=='centered';assert all('store_logo_url' not in w.get('body',{}) for w in writes[before:])
   await page.get_by_role('button',name='Cancel studio',exact=True).click();await page.locator('main[data-personal-layout="centered"]').wait_for()
   await page.goto('http://localhost:8080/seller/layout.review');await page.get_by_role('button',name='Store QR & share',exact=True).click(); await page.get_by_role('dialog').get_by_role('img',name='QR code for Review Card Studio').wait_for(); await page.get_by_role('dialog').get_by_role('button',name='Close',exact=True).click(); await page.get_by_role('button',name='Customize Store',exact=True).click();await page.get_by_role('button',name='Open Store Design Studio',exact=True).click()
   await page.get_by_role('slider',name='Store logo zoom').wait_for();assert await slider(page,'Store logo zoom',10)>1
   await drag(page,'Store banner crop area');assert float(await page.get_by_role('slider',name='Store banner x').input_value())<50
   await page.get_by_label('store Header layout',exact=True).select_option('compact');await page.get_by_label('store Grid density',exact=True).select_option('compact');await page.get_by_label('store Card image ratio',exact=True).select_option('portrait');await page.get_by_label('store Featured section',exact=True).select_option('grid');await page.get_by_role('button',name='390px preview',exact=True).click()
   await page.get_by_label('Store typography',exact=True).select_option('clean')
   assert await page.locator('.studio-preview').get_attribute('data-typography')=='clean'
   await page.get_by_role('button',name='Move Live earlier',exact=True).click()
   assert await page.locator('.studio-preview-tabs span').all_text_contents()==['Shop','Live','Trade','Reviews','Sold','About']
   assert await page.get_by_role('button',name='Move Live earlier',exact=True).is_disabled()
   await page.get_by_role('textbox',name='Studio store title',exact=True).fill('Boutique preview title')
   await page.get_by_role('textbox',name='Studio store bio',exact=True).fill('Selected collectibles, independently branded.')
   await page.get_by_label('Studio store accent',exact=True).fill('#10b981')
   await page.get_by_label('Studio website link',exact=True).fill('https://example.org/store')
   await page.get_by_role('button',name='Move featured 2 earlier',exact=True).click()
   await page.get_by_label('Store section order',exact=True).select_option('inventory-first')
   await page.get_by_label('Show store featured section',exact=True).uncheck()
   assert not await page.get_by_text('Featured selection',exact=True).is_visible()
   await page.get_by_label('Show store featured section',exact=True).check()
   assert await page.get_by_text('Featured selection',exact=True).is_visible()
   await page.get_by_label('Store banner height',exact=True).fill('240')
   await page.get_by_label('Store identity spacing',exact=True).fill('24')
   await page.get_by_label('store Logo placement',exact=True).select_option('right')
   assert await page.get_by_role('heading',name='Boutique preview title',exact=True).is_visible()
   assert await page.locator('.studio-preview').get_attribute('data-card-ratio')=='portrait'
   await page.get_by_role('img',name='QR code for Review Card Studio').wait_for();assert await page.get_by_role('img',name='QR code for Review Card Studio').get_attribute('data-qr-payload')=='https://pullbidlive.com/seller/layout.review'
   await page.locator('.studio-preview').scroll_into_view_if_needed();await snap(page,f'{width}-store-studio-preview')
   for format in ['PNG','SVG']:
    async with page.expect_download() as d:await page.get_by_role('button',name='Download '+format,exact=True).click()
    dl=await d.value;await dl.save_as(str(D/f'{width}-qr.{format.lower()}'));assert Path(D/f'{width}-qr.{format.lower()}').stat().st_size>100
   async with page.expect_popup() as popup: await page.get_by_role('button',name='Print store card',exact=True).click()
   printed=await popup.value;await printed.wait_for_load_state();assert 'https://pullbidlive.com/seller/layout.review' in await printed.locator('body').inner_text();await printed.screenshot(path=str(D/f'{width}-print-card.png'));await printed.close()
   await page.get_by_role('region',name='Store QR sharing').get_by_role('button',name='Copy Store Link',exact=True).click();assert await page.evaluate('navigator.clipboard.readText()')=='https://pullbidlive.com/seller/layout.review'
   before=len(writes);await page.get_by_role('button',name='Save available settings',exact=True).click();await page.get_by_text('Available settings saved and read back.',exact=False).wait_for();assert any('store_logo_url' in w.get('body',{}) for w in writes[before:]);assert not any('profile_layout' in w.get('body',{}) for w in writes[before:])
   assert F.profile['bio']=='Selected collectibles, independently branded.'
   assert F.profile['featured_listing_ids']==['fixture-2','fixture-1']
   assert F.profile['profile_layout']=='centered' and F.profile['shop_name']=='Review Card Studio'
   assert F.model['identity']['bio']=='Collector of cards and the stories behind them.'
   assert await page.get_by_label('Studio store title',exact=True).input_value()=='Review Card Studio'
   await page.get_by_role('button',name='Defaults',exact=True).click();assert await page.get_by_label('store Header layout',exact=True).input_value()=='classic'
   assert await page.get_by_label('Studio store bio',exact=True).input_value()=='Selected collectibles, independently branded.'
   await page.get_by_role('button',name='Cancel studio',exact=True).click()
   await page.get_by_role('dialog').get_by_role('button',name='Close',exact=True).click()
   await page.reload()
   await page.get_by_role('button',name='Customize Store',exact=True).wait_for(timeout=30000)
   await page.get_by_role('button',name='Customize Store',exact=True).click()
   await page.get_by_role('button',name='Open Store Design Studio',exact=True).click()
   assert await page.get_by_label('Studio store bio',exact=True).input_value()=='Selected collectibles, independently branded.'
   assert await page.get_by_label('Store typography',exact=True).input_value()=='editorial'
   assert await page.locator('.studio-preview-tabs span').all_text_contents()==['Shop','Trade','Live','Reviews','Sold','About']
   await page.get_by_role('button',name='Cancel studio',exact=True).click()
   await page.get_by_role('button',name='Preview as Buyer',exact=True).click()
   assert await page.get_by_role('button',name='Customize Store',exact=True).count()==0
   # A fresh browser context is a fixture second-device readback, not hosted persistence proof.
   device=await b.new_context(viewport={'width':360,'height':844})
   await device.route('**/*',F.handle);second=await device.new_page()
   await second.goto('http://localhost:8080/@layout.review');await F.signin(second)
   await second.get_by_role('button',name='Design Studio',exact=True).wait_for(timeout=30000)
   await second.goto('http://localhost:8080/seller/layout.review')
   await second.get_by_role('button',name='Customize Store',exact=True).wait_for(timeout=30000)
   await second.get_by_role('button',name='Customize Store',exact=True).click()
   await second.get_by_role('button',name='Open Store Design Studio',exact=True).click()
   assert await second.get_by_label('Studio store bio',exact=True).input_value()=='Selected collectibles, independently branded.'
   await device.close()
   results.append({'width':width,'fixture_reload_second_context_readback':True,'crop_zoom_drag':True,'layout_preview':True,'save_cancel_reset':True,'personal_store_independent':True,'qr_downloads':True})
   await c.close()
   F.model['identity'].update(display_name='Layout Review')
  await b.close()
  assert not errors,errors
  (D/'results.json').write_text(json.dumps({'results':results,'errors':errors,'intercepted_writes':writes},indent=2))
  print(json.dumps(results));print('page errors',errors)
asyncio.run(main())
