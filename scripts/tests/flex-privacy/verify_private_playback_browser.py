#!/usr/bin/env python3
"""Isolated browser checks for private HLS URLs; never contacts Cloudflare or the backend."""
import asyncio
import base64
import json
import subprocess
import tempfile
import time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[3]
SUBJECT = "a" * 32
SCREENSHOTS = Path("/tmp/browser/private-flex-playback")
SCREENSHOTS.mkdir(parents=True, exist_ok=True)


def fixture_urls():
    source = f"""
      import {{ signCloudflarePlaybackToken, signedCloudflareManifestUrl }} from './src/lib/privateFlexPlayback.ts';
      const pair = await crypto.subtle.generateKey({{name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'}},true,['sign','verify']);
      const jwk = await crypto.subtle.exportKey('jwk',pair.privateKey);
      const encodedJwk = btoa(JSON.stringify(jwk));
      const manifest = 'https://customer-fixture.cloudflarestream.com/{SUBJECT}/manifest/video.m3u8';
      const now = Math.floor(Date.now()/1000);
      const valid = await signCloudflarePlaybackToken({{subject:'{SUBJECT}',keyId:'fixture',encodedJwk,nowSeconds:now}});
      const expired = await signCloudflarePlaybackToken({{subject:'{SUBJECT}',keyId:'fixture',encodedJwk,nowSeconds:now-600}});
      console.log(JSON.stringify({{valid:signedCloudflareManifestUrl(manifest,valid.token),expired:signedCloudflareManifestUrl(manifest,expired.token)}}));
    """
    result = subprocess.run(['bun', '-e', source], cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(result.stdout.strip().splitlines()[-1])


def token_state(url: str):
    token = url.split('/')[3]
    if token == SUBJECT:
        return 'unsigned'
    try:
        payload = token.split('.')[1]
        payload += '=' * ((4 - len(payload) % 4) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload))
        return 'valid' if claims.get('sub') == SUBJECT and claims.get('exp', 0) > time.time() else 'expired'
    except Exception:
        return 'invalid'


async def run():
    urls = fixture_urls()
    with tempfile.TemporaryDirectory(prefix='private-flex-browser-', dir='/tmp') as directory:
        harness = Path(directory) / 'index.html'
        harness.write_text("""<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0;font:16px system-ui;background:#151917;color:#eef5f0}main{padding:24px;display:grid;gap:16px}button{padding:12px}#player{height:280px;background:#000}video{max-width:100%}</style></head><body><div id='root'></div><script>window.__vite_plugin_react_preamble_installed__=true;window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;</script><script type='module'>
import React,{useState} from '/node_modules/.vite/deps/react.js';
import {createRoot} from '/node_modules/.vite/deps/react-dom_client.js';
import {HlsPlayer} from '/src/components/HlsPlayer.tsx';
const urls=__URLS__;
function App(){const [src,setSrc]=useState('');const [label,setLabel]=useState('guest');return React.createElement('main',null,
 React.createElement('h1',null,'Private Flex isolated playback'),
 React.createElement('button',{id:'host',onClick:()=>{setLabel('host');setSrc(urls.valid)}},'Authorize host'),
 React.createElement('button',{id:'expired',onClick:()=>{setLabel('expired');setSrc(urls.expired)}},'Use expired authorization'),
 React.createElement('button',{id:'remove',onClick:()=>{setLabel('removed');setSrc('')}},'Remove participant'),
 React.createElement('p',{id:'audience'},label),
 React.createElement('div',{id:'player'},src?React.createElement(HlsPlayer,{src,autoPlay:false,muted:true}):React.createElement('p',{id:'blocked'},'No private manifest requested')))}
createRoot(document.getElementById('root')).render(React.createElement(App));
</script></body></html>""".replace('__URLS__', json.dumps(urls)), encoding='utf-8')

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            for width in (1280, 390, 360):
                context = await browser.new_context(viewport={'width': width, 'height': 844})
                page = await context.new_page()
                requests = []
                errors = []
                console_errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.on('console', lambda message: console_errors.append(message.text) if message.type == 'error' else None)

                async def media_route(route):
                    state = token_state(route.request.url)
                    requests.append(state)
                    if state != 'valid':
                        await route.fulfill(status=403 if state == 'unsigned' else 401, body='denied')
                    else:
                        await route.fulfill(status=200, content_type='application/vnd.apple.mpegurl', body='#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:2,\nsegment.ts\n#EXT-X-ENDLIST\n')

                await page.route('https://customer-fixture.cloudflarestream.com/**', media_route)
                await page.route('**/rest/v1/**', lambda route: route.fulfill(status=200, content_type='application/json', body='[]'))
                await page.route('**/functions/v1/**', lambda route: route.fulfill(status=403, content_type='application/json', body='{"error":"isolated fixture"}'))
                await page.route('http://localhost:8080/', lambda route: route.fulfill(path=str(harness), content_type='text/html'))
                await page.goto('http://localhost:8080/', wait_until='domcontentloaded')
                await page.wait_for_timeout(500)
                if not await page.locator('#host').count():
                    print((await page.content())[:4000])
                    print('page errors', errors, 'console errors', console_errors)
                assert await page.locator('#blocked').is_visible()
                assert requests == [], f'guest requested private media at {width}: {requests}'

                await page.locator('#host').click()
                for _ in range(60):
                    if 'valid' in requests:
                        break
                    await page.wait_for_timeout(100)
                assert 'valid' in requests, f'valid host manifest missing at {width}: {requests}'

                await page.locator('#expired').click()
                for _ in range(60):
                    if 'expired' in requests:
                        break
                    await page.wait_for_timeout(100)
                assert 'expired' in requests, f'expired manifest was not denied at {width}: {requests}'

                before = len(requests)
                await page.locator('#remove').click()
                await page.wait_for_timeout(300)
                assert await page.locator('#audience').inner_text() == 'removed'
                assert await page.locator('#blocked').is_visible()
                assert await page.locator('video').count() == 0
                assert len(requests) == before, 'removed participant made another manifest request'
                assert 'unsigned' not in requests
                assert not errors, errors
                assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                await page.screenshot(path=str(SCREENSHOTS / f'removed-{width}.png'))
                print(json.dumps({'viewport': width, 'manifest_results': requests, 'removed_player': True, 'overflow': False, 'page_errors': errors}))
                await context.close()
            await browser.close()


asyncio.run(run())
