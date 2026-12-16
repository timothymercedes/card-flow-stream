#!/usr/bin/env python3
"""A support-role staff member on the staff portal with real records present: sees the Support Desk and a member's
request, and is not shown Owner or administrator tools. Real browser. Draft data only."""
import sys, os, uuid, asyncio, re
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from market_screen import page_for, through_gates
from playwright.async_api import async_playwright, expect
async def main():
    run = uuid.uuid4().hex[:8]; sup = Member("sup", run); mem = Member("sum", run); must(*svc("POST", "/rest/v1/user_roles", {"user_id": sup.id, "role": "support"})); accept_agreements(sup)
    subject = f"Where is my order {run}"; must(*mem.rest("POST", "support_tickets?select=id", {"user_id": mem.id, "subject": subject, "category": "other"}))
    async with async_playwright() as p:
        br, pg = await page_for(p, sup.id)
        try:
            await pg.goto("http://localhost:8080/admin?tab=support", wait_until="domcontentloaded")
            code = pg.get_by_label("New access code", exact=True); row = pg.get_by_text(subject)
            await through_gates(pg, code.or_(row).first)
            if await code.is_visible():
                await code.fill("628491"); await pg.get_by_label("Enter the new code again", exact=True).fill("628491"); await pg.get_by_role("button", name="Save code", exact=True).click()
            await expect(row.first).to_be_visible(timeout=40000); check("the support member's desk lists the member's request", True)
            body = " ".join((await pg.locator("body").inner_text()).split())
            check("the portal is named Support Desk for this role, never Admin or Owner Portal", "Support Desk" in body and "Owner Portal" not in body and "Admin Portal" not in body, body[:300])
            tabs = [t.strip() for t in await pg.locator("main").first.get_by_role("button").all_inner_texts() + await pg.locator("main").first.get_by_role("link").all_inner_texts() + await pg.locator("main").first.get_by_role("tab").all_inner_texts() if t.strip()]; print("      controls shown:", tabs[:40])
            check("no revenue, payout, timesheet, role or report tools are offered to support", len(tabs) > 0 and not any(re.search(r"revenue|payout|timesheet|roles|reports|finance|withdraw", t, re.I) for t in tabs), tabs)
            for tab in ("revenue", "timesheets", "mod_reports", "payouts"):
                await pg.goto(f"http://localhost:8080/admin?tab={tab}", wait_until="domcontentloaded"); await expect(pg.get_by_text("Support Desk").first).to_be_visible(timeout=40000)
                t = " ".join((await pg.locator("main").first.inner_text()).split()); bad = re.search(r"Total revenue|Platform revenue|Company timesheets|Report queue|Payout requests", t)
                check(f"opening the '{tab}' tool by its address shows the support member no such tool", not bad, t[:300])
        except Exception:
            print((await pg.locator("body").aria_snapshot())[-2500:]); raise
        finally: await br.close()
    done()
asyncio.run(main())
