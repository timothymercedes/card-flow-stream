# Run only with the isolated temporary tester whose deactivation state was
# inserted for this check. Never set an existing member's deactivation state.
import asyncio,json,os
from pathlib import Path
from playwright.async_api import async_playwright
async def main():
    s=json.loads(Path('/root/.cache/lovable-auth/session.json').read_text())
    url=os.environ['SUPABASE_URL'].rstrip('/')+'/rest/v1/rpc/'
    key=os.environ.get('SUPABASE_PUBLISHABLE_KEY') or os.environ['VITE_SUPABASE_PUBLISHABLE_KEY']
    headers={'apikey':key,'Authorization':'Bearer '+s['access_token']}
    async with async_playwright() as p:
        req=await p.request.new_context(extra_http_headers=headers)
        for name,payload,expected in [('security_actor_active',{},False),('is_staff_member',{'_user_id':s['user_id']},False)]:
            r=await req.post(url+name,data=payload)
            assert r.ok,(name,r.status)
            assert await r.json() is expected, name+' must deny deactivated staff'
            print('PASS:',name,'denies deactivated temporary staff')
        r=await req.post(url+'live_test_actor_role',data={})
        assert r.status==403, 'Private role helper must not be directly callable'
        print('PASS: private test-account role helper is not directly callable')
        r=await req.post(url+'live_test_accounts_list',data={})
        assert not r.ok, 'Deactivated staff cannot read test-account history'
        print('PASS: deactivated temporary staff cannot read test-account history')
        await req.dispose()
asyncio.run(main())
