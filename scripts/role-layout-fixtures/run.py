"""Signed-in page check with made-up people only (buyer, seller, Owner) on phone, tablet and desktop.

Nothing real is used: the session is a made-up one kept in this browser, every request to the backend is answered
here with fixture rows, writes are refused, live connections are closed, and no request leaves the sandbox.
It checks layout only (page renders, no sideways scrolling, nothing clipped off the right edge, no crash screen).
Run: python3 scripts/role-layout-fixtures/run.py   (results in /tmp/browser/role-layout-fixtures)
"""
import asyncio, base64, json, sys, time
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright, expect

OUT = Path('/tmp/browser/role-layout-fixtures'); OUT.mkdir(parents=True, exist_ok=True)
APP = 'http://localhost:8080'; REF = 'yklpitgmqyclscnsswte'
VIEWPORTS = {'phone': (390, 844), 'tablet': (820, 1180), 'desktop': (1280, 900)}
PEOPLE = {
    'buyer': {'id': '00000000-0000-4000-8000-0000000000b1', 'roles': [], 'seller_status': None},
    'seller': {'id': '00000000-0000-4000-8000-0000000000c1', 'roles': [], 'seller_status': 'approved'},
    'owner': {'id': '00000000-0000-4000-8000-0000000000a1', 'roles': ['owner', 'admin'], 'seller_status': 'approved'},
}
COMMON = ['/', '/discover', '/market', '/marketplace/trading-cards', '/shop', '/pb-hub', '/bazaar', '/bazaar/cart', '/cart', '/orders', '/trades', '/vault',
          '/live', '/feed', '/messages', '/notifications', '/settings', '/profile']
PAGES = {'buyer': COMMON, 'seller': COMMON + ['/seller', '/payouts', '/seller/shipping', '/seller/insights', '/seller-tiers', '/sell', '/flex-insights', '/store-editor'],
         'owner': ['/admin', '/admin/finance', '/admin/owner/withdrawals', '/admin/owner/launch-readiness', '/admin/owner/founders', '/admin/tax', '/admin/shipping-health', '/admin/bazaar', '/admin/owner/pb-hub', '/seller', '/payouts', '/orders']}

def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
def session(p):
    exp = int(time.time()) + 86400
    user = {'id': p['id'], 'aud': 'authenticated', 'role': 'authenticated', 'email': 'fixture@example.invalid', 'app_metadata': {'provider': 'email'}, 'user_metadata': {}, 'created_at': '2026-01-01T00:00:00Z'}
    token = '.'.join([b64({'alg': 'HS256', 'typ': 'JWT'}), b64({'sub': p['id'], 'role': 'authenticated', 'aud': 'authenticated', 'exp': exp, 'email': user['email']}), 'fixture'])
    return user, {'access_token': token, 'refresh_token': 'fixture', 'token_type': 'bearer', 'expires_in': 86400, 'expires_at': exp, 'user': user}

EXTRA_ROWS = {}  # table -> fixture rows, set by a workflow script that imports this module

async def open_context(browser, who, vp):
    p = PEOPLE[who]; user, sess = session(p); w, h = VIEWPORTS[vp]
    ctx = await browser.new_context(viewport={'width': w, 'height': h}, storage_state={'cookies': [], 'origins': [{'origin': APP, 'localStorage': [{'name': f'sb-{REF}-auth-token', 'value': json.dumps(sess)}]}]})
    left = []
    async def intercept(route):
        req = route.request; u = urlparse(req.url)
        cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'Content-Range'}
        if u.hostname in ('localhost', '127.0.0.1'):
            if '/_serverFn/' in u.path: return await route.fulfill(status=503, body='Isolated layout check')
            if u.path == '/api/public/beta-status': return await route.fulfill(json={'ok': True})
            if req.method not in ('GET', 'HEAD', 'OPTIONS'): return await route.fulfill(status=403, body='Writes disabled')
            return await route.continue_()
        if u.hostname and u.hostname.startswith(REF):
            if req.method == 'OPTIONS': return await route.fulfill(status=204, headers=cors)
            if '/auth/v1/user' in u.path: return await route.fulfill(json=user, headers=cors)
            if '/auth/v1/' in u.path: return await route.fulfill(json=sess, headers=cors)
            if '/rest/v1/rpc/' in u.path: return await route.fulfill(json=None, headers=cors)
            if '/rest/v1/' in u.path:
                if req.method not in ('GET', 'HEAD'): return await route.fulfill(status=403, json={'message': 'Writes disabled for isolated check'}, headers=cors)
                table = u.path.split('/rest/v1/')[-1]
                rows = [{'id': p['id'], 'username': f'fixture_{who}', 'display_name': f'Fixture {who}', 'seller_status': p['seller_status'], 'interest_categories': [], 'tos_accepted': True, 'guidelines_accepted': True, 'agreements_version': '1.2', 'agreements_review_required': False}] if table == 'profiles' \
                    else [{'user_id': p['id'], 'role': r} for r in p['roles']] if table == 'user_roles' else EXTRA_ROWS.get(table, [])
                if 'vnd.pgrst.object' in (req.headers.get('accept') or ''):
                    return await route.fulfill(json=rows[0], headers=cors) if rows else await route.fulfill(status=406, json={'code': 'PGRST116', 'message': 'no rows', 'details': 'The result contains 0 rows'}, headers=cors)
                return await route.fulfill(json=rows, headers={**cors, 'Content-Range': f'0-{max(0, len(rows) - 1)}/{len(rows)}'})
            return await route.fulfill(status=403, body='Isolated', headers=cors)
        if u.scheme in ('data', 'blob'): return await route.continue_()
        left.append(u.hostname); return await route.abort()
    await ctx.route('**/*', intercept)
    await ctx.route_web_socket(lambda url: urlparse(url).hostname not in ('localhost', '127.0.0.1'), lambda ws: ws.close())
    return ctx, left

async def check(browser, who, vp):
    ctx, left = await open_context(browser, who, vp)
    results = []
    for path in PAGES[who]:
        page = await ctx.new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)[:160]))
        r = {'who': who, 'viewport': vp, 'path': path}
        try:
            resp = await page.goto(APP + path, wait_until='domcontentloaded')
            r['status'] = resp.status if resp else None
            await expect(page.locator('body')).to_be_visible()
            await page.wait_for_function('document.readyState === "complete" && !!document.querySelector("main, [role=main], h1, h2, nav")')
            await page.wait_for_function('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))')
            m = await page.evaluate('''() => { const vw = window.innerWidth; const doc = document.documentElement;
              const clipped = [...document.querySelectorAll('button, a, input, select, h1, h2, [role=tab]')].filter(e => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e);
                 if (!b.width || !b.height || s.visibility === 'hidden' || s.display === 'none') return false;
                 let n = e.parentElement; while (n && n !== document.body) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return false; n = n.parentElement; }
                 return b.right > vw + 1 || b.left < -1; }).slice(0, 5).map(e => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40));
              const small = vw < 500 ? [...document.querySelectorAll('button, a[href], [role=tab]')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.top < innerHeight && (b.height < 24 || b.width < 24) && !e.closest('p, li, label, span'); }).length : 0;
              return { overflow: doc.scrollWidth - vw, clipped, small, h1: document.querySelectorAll('h1').length, url: location.pathname, text: document.body.innerText.slice(0, 4000) }; }''')
            r.update(overflow=m['overflow'], clipped=m['clipped'], smallTargets=m['small'], h1=m['h1'], landed=m['url'],
                     crash=any(t in m['text'] for t in ('Something went wrong', 'Unexpected Application Error', 'is not defined', 'Cannot read properties')), pageErrors=errors[:3])
            if r['overflow'] > 1 or r['clipped'] or r['crash'] or errors:
                await page.screenshot(path=str(OUT / f"{who}-{vp}-{path.strip('/').replace('/', '_') or 'home'}.png"))
        except Exception as e:
            r['failed'] = f'{type(e).__name__}: {str(e)[:200]}'
        results.append(r); await page.close()
    await ctx.close()
    return results, sorted(set(h for h in left if h))

async def main():
    only = sys.argv[1:] or list(PEOPLE)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        allr = []; outside = set()
        for who in only:
            for vp in VIEWPORTS:
                res, left = await check(browser, who, vp); allr += res; outside |= set(left)
                print(who, vp, 'done', len(res), flush=True)
        await browser.close()
    (OUT / 'results.json').write_text(json.dumps(allr, indent=1))
    bad = [r for r in allr if r.get('failed') or r.get('crash') or r.get('overflow', 0) > 1 or r.get('clipped') or r.get('pageErrors')]
    print(f'{len(allr)} page loads, {len(bad)} with findings; hosts refused: {sorted(outside)}')
    for r in bad: print(json.dumps({k: v for k, v in r.items() if k not in ('h1', 'status')}))
if __name__ == '__main__': asyncio.run(main())
