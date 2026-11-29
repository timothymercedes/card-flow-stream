"""Isolated browser persistence simulator, not real-session/storage/RLS evidence."""
import asyncio, base64, json, sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright
sys.dont_write_bytecode=True
import fixture_base as F
D=Path('/tmp/browser/owner-customization');D.mkdir(parents=True,exist_ok=True)
writes=[];errors=[]
F.profile.update(profile_layout='classic',profile_cover_position=50)

async def handle(route):
    r=route.request;u=urlparse(r.url)
    if '/_server' in u.path:
        name=base64.b64decode(u.path.rsplit('/',1)[-1]+'===').decode(errors='ignore')
        if 'savePersonalLook' in name:
            # Explicit local simulator. Validate body from the actual client RPC.
            body=r.post_data_json
            def decode(value):
                if value.get('t')==10:
                    return dict(zip(value['p']['k'],[decode(v) for v in value['p']['v']]))
                return value.get('s')
            data=decode(body['t'])['data'] if 't' in body else body.get('data',body)
            assert set(data)=={'profile_layout','profile_cover_position'},data
            writes.append(data);F.profile.update(data)
            return await route.fulfill(json={'result':data})
    await F.handle(route)

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        for width in [1280,390,360]:
            F.profile.update(profile_layout='classic',profile_cover_position=50)
            context=await browser.new_context(viewport={'width':width,'height':1800 if width==1280 else 844})
            await context.route('**/*',F.handle)
            page=await context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
            await page.goto('http://localhost:8080/@layout.review');await F.signin(page)
            try:
                await page.get_by_role('button',name='Design Studio',exact=True).wait_for()
            except Exception:
                print('Owner fixture did not hydrate',width,errors,await page.locator('body').inner_text())
                raise
            await context.unroute('**/*',F.handle)
            await context.route('**/*',handle)
            await page.get_by_role('button',name='Design Studio',exact=True).click()
            for layout,height,overlap in [('centered','360','56'),('compact','180','24'),('classic','330','48')]:
                await page.get_by_label('personal Header layout',exact=True).select_option(layout)
                assert await page.get_by_role('slider',name='Personal cover height').input_value()==height
                assert await page.get_by_role('slider',name='Personal avatar overlap').input_value()==overlap
            await page.get_by_role('button',name='mint header tone',exact=True).click()
            await page.get_by_role('slider',name='Personal avatar overlap').fill('64')
            before=len(writes)
            await page.get_by_role('button',name='Save available settings',exact=True).click()
            await page.get_by_role('alert').get_by_text('Custom header treatment',exact=False).wait_for()
            assert len(writes)==before
            await page.get_by_role('button',name='Reset to saved',exact=True).click()
            assert await page.get_by_role('button',name='charcoal header tone',exact=True).get_attribute('aria-pressed')=='true'
            assert await page.get_by_label('Choose approved personal cover').is_disabled()
            await page.get_by_role('button',name='Full-bleed cover',exact=True).click()
            assert await page.get_by_role('button',name='Full-bleed cover',exact=True).get_attribute('aria-pressed')=='true'
            before=len(writes)
            await page.get_by_role('button',name='Save available settings',exact=True).click()
            await page.get_by_role('alert').get_by_text('Cover style saving needs',exact=False).wait_for()
            assert len(writes)==before
            await page.get_by_label('Upload Cover panel 1',exact=True).set_input_files('/dev-server/src/assets/profile-demo/grading-desk.jpg')
            cover=page.get_by_role('img',name='Cover panel 1 crop area',exact=True)
            await cover.focus();await page.keyboard.press('ArrowRight')
            assert await page.get_by_role('slider',name='Cover panel 1 x').input_value()=='51'
            await page.get_by_role('button',name='Zoom in Cover panel 1',exact=True).click()
            assert float(await page.get_by_role('slider',name='Cover panel 1 zoom').input_value())>1
            rect=await cover.bounding_box();assert rect
            await page.mouse.move(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
            await page.mouse.down();await page.mouse.move(rect['x']+rect['width']/2+20,rect['y']+rect['height']/2+10);await page.mouse.up()
            assert await page.get_by_role('slider',name='Cover panel 1 x').input_value()!='51'
            await page.get_by_role('button',name='390px preview',exact=True).click()
            await page.screenshot(path=str(D/f'{width}-fullbleed-cover-preview.png'))
            await page.get_by_role('button',name='Three-panel collage',exact=True).click()
            assert await page.get_by_role('button',name='Move panel 1 right',exact=True).is_enabled()
            await page.get_by_role('button',name='Move panel 1 right',exact=True).click()
            assert await page.get_by_role('slider',name='Cover panel 2 zoom').input_value()!='1'
            await page.get_by_role('button',name='Reset to saved',exact=True).click()
            assert await page.get_by_role('button',name='Three-panel collage',exact=True).get_attribute('aria-pressed')=='true'
            await page.get_by_role('button',name='Cancel studio',exact=True).click()
            await page.get_by_role('button',name='Design Studio',exact=True).click()
            picker=page.get_by_label('Upload Personal avatar',exact=True)
            await picker.set_input_files({'name':'spoof.jpg','mimeType':'image/jpeg','buffer':b'not-an-image-file-contents'})
            await page.get_by_text('The file content does not match its image type.').wait_for()
            await picker.set_input_files('/dev-server/src/assets/profile-demo/grading-desk.jpg')
            await page.locator('.studio-circular-mask').wait_for()
            crop=page.get_by_role('img',name='Personal avatar crop area',exact=True)
            await crop.focus();await page.keyboard.press('ArrowLeft')
            assert await page.get_by_role('slider',name='Personal avatar x').input_value()=='49'
            await page.get_by_role('button',name='Zoom in Personal avatar',exact=True).click()
            assert float(await page.get_by_role('slider',name='Personal avatar zoom').input_value())>1
            await page.get_by_role('button',name='Reset Personal avatar crop',exact=True).click()
            assert await page.get_by_role('slider',name='Personal avatar x').input_value()=='50'
            await page.screenshot(path=str(D/f'{width}-circular-crop.png'))
            if width<760:
                assert await page.get_by_role('dialog').evaluate('(el)=>Math.round(el.getBoundingClientRect().width)===innerWidth')
            await page.get_by_role('button',name='Preview profile',exact=True).click()
            await page.get_by_role('button',name='390px preview',exact=True).click()
            assert await page.evaluate('innerWidth===document.documentElement.scrollWidth')
            await page.get_by_role('slider',name='Personal avatar zoom').focus();await page.keyboard.press('ArrowRight')
            assert float(await page.get_by_role('slider',name='Personal avatar zoom').input_value())>1
            before=len(writes)
            await page.get_by_role('button',name='Save available settings',exact=True).click()
            await page.get_by_role('alert').get_by_text('Image saving and removal',exact=False).wait_for()
            assert len(writes)==before
            await page.screenshot(path=str(D/f'{width}-media-save-blocked.png'))
            await page.get_by_role('button',name='Cancel studio',exact=True).click()
            await page.get_by_role('button',name='Design Studio',exact=True).click()
            await page.get_by_label('personal Header layout',exact=True).select_option('centered')
            assert await page.get_by_label('personal Avatar position',exact=True).input_value()=='center'
            await page.get_by_role('slider',name='Personal cover focal position').fill('70')
            await page.get_by_role('button',name='Save available settings',exact=True).click()
            await page.get_by_text('Available settings saved and read back.',exact=False).wait_for()
            await page.get_by_role('button',name='Cancel studio',exact=True).click()
            await page.locator('main[data-personal-layout="centered"]').wait_for()
            await page.reload();await page.locator('main[data-personal-layout="centered"]').wait_for()
            assert F.profile['profile_cover_position']==70
            assert F.profile['shop_name']=='Review Card Studio' and F.profile['banner_url']==F.photo
            await page.screenshot(path=str(D/f'{width}-saved-centered-reload.png'))
            assert await page.evaluate('innerWidth===document.documentElement.scrollWidth')
            await page.get_by_role('button',name='Design Studio',exact=True).click()
            await page.get_by_label('personal Header layout',exact=True).select_option('compact')
            await page.get_by_role('button',name='Reset to saved',exact=True).click()
            assert await page.get_by_label('personal Header layout',exact=True).input_value()=='centered'
            await page.get_by_role('button',name='Cancel studio',exact=True).click()
            await page.get_by_role('button',name='Edit profile',exact=True).click()
            assert await page.get_by_role('textbox',name='Public profile location',exact=True).is_disabled()
            await context.close()
        await browser.close()
    assert not errors,errors
    print(json.dumps({'widths':[1280,390,360],'persisted_fixture_patches':writes,'errors':errors,'scope':'intercepted simulator, no production writes, NOT cross-device/hosted RLS proof'}))

asyncio.run(main())