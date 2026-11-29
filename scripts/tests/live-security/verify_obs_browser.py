import asyncio, base64, json, os, time
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright

OUT = Path('/tmp/browser/live-obs-review')
OUT.mkdir(parents=True, exist_ok=True)
USER_ID = '00000000-0000-4000-8000-000000000001'

def b64(value):
    return base64.urlsafe_b64encode(json.dumps(value, separators=(',', ':')).encode()).decode().rstrip('=')

def project_ref():
    ref = os.environ.get('VITE_SUPABASE_PROJECT_ID')
    if ref: return ref
    url = os.environ.get('VITE_SUPABASE_URL') or os.environ.get('SUPABASE_URL')
    if not url: raise RuntimeError('Backend URL environment is unavailable')
    return urlparse(url).hostname.split('.')[0]

def session():
    now = int(time.time())
    token = f"{b64({'alg':'none','typ':'JWT'})}.{b64({'sub':USER_ID,'role':'authenticated','exp':now+3600})}.fixture"
    return {'access_token':token,'refresh_token':'fake-refresh','token_type':'bearer','expires_in':3600,'expires_at':now+3600,'user':{'id':USER_ID,'aud':'authenticated','role':'authenticated','email':'obs-fixture@example.invalid','app_metadata':{},'user_metadata':{},'created_at':'2026-01-01T00:00:00Z'}}

PROFILE = {'user_id':USER_ID,'cf_live_input_id':'fake-input-1','cf_rtmps_url':'rtmps://example.invalid/live','cf_stream_key':'fake-stream-key','cf_playback_hls':'https://example.invalid/playback.m3u8','cf_whip_url':'https://example.invalid/whip','default_title':'Original fixture title','default_category':'pokemon','default_tcg_tags':['pokemon'],'default_stream_type':'auction','preferred_method':'obs'}

async def make_page(browser, scenario, viewport=None):
    context = await browser.new_context(**({'viewport':viewport} if viewport else {}))
    page = await context.new_page()
    state = {'status_calls':0,'stream_posts':[],'credential_posts':[],'profile_patches':[],'unexpected':[],'console_errors':[]}
    page.on('console', lambda msg: state['console_errors'].append(msg.text) if msg.type == 'error' else None)

    async def route_handler(route):
        request = route.request
        url = request.url
        parsed = urlparse(url)
        if parsed.hostname in ('localhost','127.0.0.1'):
            if parsed.path == '/api/public/beta-status':
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True})); return
            if parsed.path.startswith('/api/'):
                state['unexpected'].append(parsed.path)
                await route.fulfill(status=403,content_type='application/json',body=json.dumps({'error':'Blocked isolated fixture API'})); return
            await route.continue_(); return
        path = parsed.path
        if '/functions/v1/obs-status' in path:
            state['status_calls'] += 1
            if scenario == 'connected':
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({'status':'connected','isInput':True})); return
            if scenario == 'disconnected':
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({'status':'disconnected','isInput':False})); return
            await route.fulfill(status=200,content_type='application/json',body=json.dumps({'status':'provider_unavailable','isInput':False})); return
        if '/functions/v1/create-stream-input' in path:
            state['unexpected'].append('provider input creation attempted')
            await route.fulfill(status=500,content_type='application/json',body=json.dumps({'error':'Provider creation forbidden in this fixture'})); return
        if '/rest/v1/obs_profiles' in path:
            if request.method == 'PATCH':
                patch = request.post_data_json
                state['profile_patches'].append(patch)
                if patch.get('default_title') == 'Broken title':
                    await route.fulfill(status=500,content_type='application/json',body=json.dumps({'message':'Fixture write failure'})); return
                await route.fulfill(status=200,content_type='application/json',body=json.dumps({**PROFILE,**patch})); return
            await route.fulfill(status=200,content_type='application/json',body=json.dumps(PROFILE)); return
        if '/rest/v1/live_stream_credentials' in path:
            if request.method == 'POST':
                state['credential_posts'].append(request.post_data_json)
                await route.fulfill(status=201,content_type='application/json',body=json.dumps({'stream_id':'obs-room-1'})); return
            await route.fulfill(status=200,content_type='application/json',body=json.dumps({'stream_id':'obs-room-1','cf_live_input_id':'fake-input-1','cf_rtmps_url':'rtmps://example.invalid/live','cf_stream_key':'fake-stream-key','cf_whip_url':'https://example.invalid/whip'})); return
        if '/rest/v1/live_streams' in path:
            if request.method == 'POST':
                body = request.post_data_json
                state['stream_posts'].append(body)
                row = {**body,'id':'obs-room-1','mode':'auction','seller_id':USER_ID,'created_at':'2026-01-01T00:00:00Z'}
                await route.fulfill(status=201,content_type='application/json',body=json.dumps(row)); return
            accept = request.headers.get('accept','')
            if 'pgrst.object' in accept:
                if 'id=eq.obs-room-1' in url:
                    row = {'id':'obs-room-1','seller_id':USER_ID,'title':'Fixture OBS room','status':'live','is_active':True,'mode':'auction','stream_type':'auction','listing_type':'auction','is_private':False,'is_demo':False,'cf_playback_hls':'https://example.invalid/playback.m3u8','current_bid':1,'tcg_tags':['pokemon']}
                    await route.fulfill(status=200,content_type='application/json',body=json.dumps(row)); return
                await route.fulfill(status=200,content_type='application/json',body='null'); return
            await route.fulfill(status=200,content_type='application/json',body='[]'); return
        if '/rest/v1/profiles' in path:
            await route.fulfill(status=200,content_type='application/json',body=json.dumps({'id':USER_ID,'username':'obs_fixture','full_name':'OBS Fixture','seller_verified':True,'seller_agreement_accepted':True,'age_verified':True,'tos_accepted':True,'guidelines_accepted':True,'agreements_version':'1.2','agreements_review_required':False})); return
        if '/auth/v1/' in path:
            await route.fulfill(status=200,content_type='application/json',body=json.dumps({'user':session()['user']})); return
        if '/rest/v1/' in path:
            accept = request.headers.get('accept','')
            await route.fulfill(status=200,content_type='application/json',body='null' if 'pgrst.object' in accept else '[]'); return
        state['unexpected'].append(parsed.hostname)
        await route.abort()
    await page.route('**/*', route_handler)
    fixture = '<!doctype html><title>Fixture</title><script>localStorage.setItem(' + json.dumps('sb-'+project_ref()+'-auth-token') + ',' + json.dumps(json.dumps(session())) + ')</script>'
    await page.route('http://localhost:8080/__obs_fixture', lambda route: route.fulfill(status=200,content_type='text/html',body=fixture))
    await page.goto('http://localhost:8080/__obs_fixture')
    await page.goto('http://localhost:8080/obs-hub',wait_until='domcontentloaded')
    try:
        await page.get_by_text('Keys ready / waiting for OBS',exact=True).wait_for(timeout=15000)
    except Exception:
        await page.screenshot(path=str(OUT/'debug_obs_fixture.png'))
        print('DEBUG URL',page.url)
        print((await page.locator('body').inner_text())[:5000])
        print('CONSOLE',state['console_errors'][:10])
        print('UNEXPECTED',state['unexpected'][:10])
        raise
    return context,page,state

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        context,page,state = await make_page(browser,'connected')
        title = page.get_by_placeholder('e.g. Friday Night Pokémon Auctions')
        await title.fill('Saved fixture title')
        await page.get_by_text('Step 4 · Go Live with OBS',exact=True).click()
        await page.wait_for_timeout(250)
        assert await title.input_value() == 'Saved fixture title'
        await title.fill('Broken title')
        await page.get_by_text('Step 4 · Go Live with OBS',exact=True).click()
        await page.get_by_text('Defaults were not saved',exact=False).wait_for()
        assert await title.input_value() == 'Saved fixture title', await title.input_value()
        await page.screenshot(path=str(OUT/'1_obs_save_readback.png'))
        await page.get_by_role('button',name='🔴 Check OBS & Go Live',exact=True).click()
        await page.wait_for_url('**/live/obs-room-1',timeout=15000)
        assert state['status_calls'] == 1
        assert len(state['stream_posts']) == 1
        public = state['stream_posts'][0]
        assert public['status'] == 'live' and public['is_active'] is True
        assert 'cf_whip_url' not in public and 'cf_stream_key' not in public and 'cf_rtmps_url' not in public
        assert len(state['credential_posts']) == 1 and state['credential_posts'][0]['stream_id'] == 'obs-room-1'
        assert not state['unexpected'], state['unexpected']
        print('PASS connected OBS created one room only after provider confirmation; public insert has playback only; private credential readback passed')
        await context.close()

        context,page,state = await make_page(browser,'unavailable',{'width':390,'height':844})
        await page.get_by_role('button',name='🔴 Check OBS & Go Live',exact=True).click()
        await page.get_by_text('Provider unavailable',exact=True).wait_for()
        await page.wait_for_timeout(600)
        assert not state['stream_posts'] and not state['credential_posts']
        await page.get_by_role('button',name='Retry OBS Connection',exact=True).wait_for()
        await page.screenshot(path=str(OUT/'2_obs_provider_unavailable_mobile.png'))
        assert not state['unexpected'], state['unexpected']
        print('PASS provider-unavailable state shows retry and never creates a public room on mobile')
        await context.close()

        context,page,state = await make_page(browser,'disconnected',{'width':360,'height':800})
        await page.get_by_role('button',name='🔴 Check OBS & Go Live',exact=True).click()
        await page.get_by_text('Disconnected',exact=True).wait_for()
        await page.get_by_text('OBS disconnected. Start Streaming in OBS, then Retry.',exact=True).wait_for()
        assert not state['stream_posts']
        await page.screenshot(path=str(OUT/'3_obs_disconnected_mobile.png'))
        print('PASS disconnected OBS fails closed at 360px with actionable retry')
        await context.close()
        await browser.close()

asyncio.run(main())
