#!/usr/bin/env python3
"""Member sends an appeal and assigned staff decides it on screen. Draft only; the order here is a simulated paid fixture,
not evidence of a payment. Real payment/dispute evidence is in disputes.py. No emails or provider requests."""
import asyncio, os,sys,uuid
sys.path.insert(0,os.path.dirname(__file__))
from common import *
from market_screen import page_for,enter
from playwright.async_api import async_playwright,expect
D='/tmp/browser/appealscreen'; os.makedirs(D,exist_ok=True)
async def main():
    run=uuid.uuid4().hex[:8]; buyer=Member('asb',run,ADDRESS); seller=Member('ass',run,SELLER); a=Member('asa',run); r=Member('asr',run)
    for u in [a,r]: must(*svc('POST','/rest/v1/user_roles',{'user_id':u.id,'role':'admin'})); accept_agreements(u)
    accept_agreements(buyer)
    order=must(*svc('POST','/rest/v1/orders',{'buyer_id':buyer.id,'seller_id':seller.id,'title':'Appeal screen fixture','amount':20,'ship_name':'Test Buyer','ship_address':'1 Test St','ship_city':'Testville','ship_zip':'10001'}))[0]
    d=must(*buyer.rest('POST','disputes',{'reporter_id':buyer.id,'reporter_username':'screenbuyer','reported_user_id':seller.id,'order_id':order['id'],'reason':'not_as_described','description':'The condition differs from the photographs.','status':'open'}))[0]['id']
    must(*svc('PATCH',f'/rest/v1/dispute_response_windows?dispute_id=eq.{d}',{'seller_response_due_at':'2026-01-01T00:00:00Z','evidence_due_at':'2026-01-02T00:00:00Z'}))
    must(*a.rpc('record_initial_dispute_decision',{'p_dispute_id':d,'p_outcome':'seller_favored','p_summary':'Seller photographs match the item as shipped.','p_awarded_amount_cents':0,'p_requires_return':False}))
    async with async_playwright() as p:
        br,pg=await page_for(p,buyer.id)
        try:
            await enter(pg,'/disputes',pg.get_by_role('button',name='Appeal this decision (0 of 3 used)',exact=True))
            sec=pg.get_by_role('region',name='Decision and appeals',exact=True).filter(has_text='Seller photographs match')
            await expect(sec).to_contain_text('Decided for the seller'); check('buyer sees the decision and explanation',True)
            await sec.get_by_role('button',name='Appeal this decision (0 of 3 used)',exact=True).click()
            field=sec.get_by_label('Why is the decision wrong? (30 characters or more)',exact=True)
            await field.fill('short'); await expect(sec.get_by_role('button',name='Send appeal',exact=True)).to_be_disabled(); check('a short explanation cannot be sent',True)
            await field.fill('The photo shows a different serial number and condition. Please review the original pictures again.')
            await sec.get_by_role('button',name='Send appeal',exact=True).click(); await expect(sec).to_contain_text('Your appeal 1 of 3'); await expect(sec).to_contain_text('Waiting for a reviewer'); check('buyer sends an appeal and sees that it is waiting for review',True)
            await expect(sec.get_by_role('button',name='Appeal this decision (1 of 3 used)',exact=True)).to_have_count(0); check('no second appeal while the first is pending',True)
            await pg.screenshot(path=D+'/member.png')
        except Exception:
            print(await pg.locator('body').aria_snapshot()); raise
        finally: await br.close()
        ap=must(*svc('GET',f'/rest/v1/dispute_appeals?dispute_id=eq.{d}&select=id'))[0]['id']; must(*a.rpc('assign_appeal_reviewer',{'p_appeal_id':ap,'p_reviewer_id':r.id,'p_assignment_reason':'Screen check: independent reviewer.'}))
        br,pg=await page_for(p,r.id)
        try:
            await pg.goto('http://localhost:8080/admin?tab=mod_disputes',wait_until='domcontentloaded')
            from market_screen import through_gates
            await through_gates(pg,pg.get_by_label('New access code',exact=True))
            await pg.get_by_label('New access code',exact=True).fill('628491'); await pg.get_by_label('Enter the new code again',exact=True).fill('628491'); await pg.get_by_role('button',name='Save code',exact=True).click()
            sec=pg.get_by_role('region',name='Dispute appeals',exact=True); await expect(sec).to_be_visible(); box=sec.locator('div.border').filter(has_text=d[:8]); await expect(box.get_by_label('Your decision',exact=True)).to_be_visible()
            await box.get_by_label('Findings shown to the person who appealed (30 characters or more)',exact=True).fill('I reviewed the photographs and serial number again. The earlier decision stands based on the shipping evidence.')
            await box.get_by_role('button',name='Record decision',exact=True).click(); await expect(sec).not_to_contain_text(d[:8]); check('assigned reviewer records the appeal decision on screen',True); await pg.screenshot(path=D+'/staff.png')
        except Exception:
            print(await pg.locator('body').aria_snapshot()); raise
        finally: await br.close()
    done()
asyncio.run(main())
