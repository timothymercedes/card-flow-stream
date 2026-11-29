import asyncio, json
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright

OUT = Path('/tmp/browser/flex-privacy')
OUT.mkdir(parents=True, exist_ok=True)
STREAM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
TOKEN = '00000000000000000000000000000000'

async def run_case(browser, name, viewport, authorization, camera_should_run):
    context = await browser.new_context(viewport=viewport)
    page = await context.new_page()
    calls = {'camera': 0, 'rpc_payloads': [], 'unexpected': [], 'console': []}
    page.on('console', lambda message: calls['console'].append(message.text))
    await page.add_init_script("""
      window.__cameraCalls = 0;
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: async () => {
          window.__cameraCalls += 1;
          if (window.__allowFixtureCamera) return new MediaStream();
          throw new Error('fixture camera denial');
        }
      }});
    """)
    async def handler(route):
        request = route.request
        parsed = urlparse(request.url)
        if parsed.hostname in ('localhost', '127.0.0.1'):
            if parsed.path == '/api/public/beta-status':
                await route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
            else:
                await route.continue_()
            return
        if '/rest/v1/rpc/authorize_phone_camera' in parsed.path:
            calls['rpc_payloads'].append(request.post_data_json)
            await route.fulfill(status=200, content_type='application/json', body=json.dumps(authorization()))
            return
        calls['unexpected'].append(request.url)
        await route.abort()
    await page.route('**/*', handler)
    await page.goto(f'http://localhost:8080/join-cam/{STREAM_ID}/{TOKEN}', wait_until='domcontentloaded')
    await page.get_by_role('button', name='Start camera').click()
    await page.get_by_role('button', name='Reconnect').wait_for(timeout=15000)
    camera_calls = await page.evaluate('window.__cameraCalls')
    assert camera_calls == (1 if camera_should_run else 0), camera_calls
    assert calls['rpc_payloads']
    for payload in calls['rpc_payloads']:
        assert payload['_stream_id'] == STREAM_ID
        assert len(payload['_token_hash']) == 64
        assert TOKEN not in json.dumps(payload)
    assert TOKEN not in await page.locator('body').inner_text()
    assert TOKEN not in '\n'.join(calls['console'])
    assert not calls['unexpected'], calls['unexpected']
    assert await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    await page.screenshot(path=str(OUT / f'{name}.png'))
    print(f'PASS {name}: authorization gate, hash-only RPC, no token display, no overflow, camera calls={camera_calls}')
    await context.close()

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        await run_case(browser, '1_invalid_390', {'width': 390, 'height': 844}, lambda: {'allowed': False}, False)
        await run_case(browser, '2_expired_360', {'width': 360, 'height': 800}, lambda: {'allowed': True, 'expires_at': '2020-01-01T00:00:00Z'}, False)
        await run_case(browser, '3_authorized_camera_gate_390', {'width': 390, 'height': 844}, lambda: {'allowed': True, 'expires_at': (__import__('datetime').datetime.now(__import__('datetime').timezone.utc) + __import__('datetime').timedelta(minutes=5)).isoformat()}, True)
        await browser.close()

asyncio.run(main())
