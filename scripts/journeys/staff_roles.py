#!/usr/bin/env python3
"""What each staff role can actually READ where records exist: Owner, administrator, moderator, support and an ordinary
member, each signed in for real against the same data address the browser uses. Draft data only."""
import sys, os, uuid, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
TABLES = ["platform_revenue", "staff_shifts", "staff_private_access_log", "platform_payouts", "protection_reserve_ledger", "payout_requests", "payout_executions", "stripe_accounts", "balance_audit_log", "admin_action_log", "compensation_ledger", "moderation_reports", "support_tickets", "support_ticket_messages", "seller_payout_control"]
def main():
    run = uuid.uuid4().hex[:8]; owner = the_owner(run); who = {"owner": owner}
    for r in ("admin", "moderator", "support"):
        who[r] = Member("r" + r[:3], run); must(*svc("POST", "/rest/v1/user_roles", {"user_id": who[r].id, "role": r}))
    who["member"] = Member("rmem", run)
    total = {}
    for t in TABLES:
        s, b = http("GET", f"{URL}/rest/v1/{t}?select=*&limit=1", None, {"apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"], "Authorization": "Bearer " + os.environ["SUPABASE_SERVICE_ROLE_KEY"], "Prefer": "count=exact"}); total[t] = len(b) if s in (200, 206) else -1
    sees = {t: {r: (lambda sb: len(sb[1]) if sb[0] == 200 else 0)(m.rest("GET", f"{t}?select=*&limit=5")) for r, m in who.items()} for t in TABLES}
    print(f"      {'records':27s} has  " + "  ".join(f"{r:9s}" for r in who))
    for t in TABLES: print(f"      {t:27s} {'yes' if total[t] > 0 else 'no ':3s}  " + "  ".join(f"{('reads' if sees[t][r] else '-'):9s}" for r in who))
    full = [t for t in TABLES if total[t] > 0]; print("      populated:", full)
    no = lambda roles, tables: [(t, r) for t in tables if t in full for r in roles if sees[t][r]]
    yes = lambda roles, tables: [(t, r) for t in tables if t in full for r in roles if not sees[t][r]]
    check("an ordinary member reads none of the staff or finance records", no(["member"], TABLES) == [], no(["member"], TABLES))
    check("company revenue, staff hours and the staff private-access log are read by the Owner only (not administrators, moderators or support; the Owner reads hours through the checked timesheet step)", no(["admin", "moderator", "support"], ["platform_revenue", "staff_shifts", "staff_private_access_log", "platform_payouts"]) == [] and yes(["owner"], ["platform_revenue"]) == [], (no(["admin", "moderator", "support"], ["platform_revenue", "staff_shifts", "staff_private_access_log", "platform_payouts"]), yes(["owner"], ["platform_revenue"])))
    money = ["payout_requests", "payout_executions", "stripe_accounts", "balance_audit_log", "compensation_ledger", "protection_reserve_ledger", "seller_payout_control"]
    check("moderators and support read no payout, seller-account, balance or reserve records", no(["moderator", "support"], money) == [], no(["moderator", "support"], money))
    check("support does not read the moderation report queue; moderators, administrators and the Owner do", no(["support"], ["moderation_reports"]) == [] and yes(["moderator", "admin", "owner"], ["moderation_reports"]) == [], (no(["support"], ["moderation_reports"]), yes(["moderator", "admin", "owner"], ["moderation_reports"])))
    check("support, moderators, administrators and the Owner read support requests", yes(["support", "moderator", "admin", "owner"], ["support_tickets"]) == [], yes(["support", "moderator", "admin", "owner"], ["support_tickets"]))
    t = who["member"].rest("POST", "support_tickets?select=id", {"user_id": who["member"].id, "subject": "Role test", "category": "other"}); print("      new request:", t[0], str(t[1])[:160])
    if t[0] == 201:
        tid = t[1][0]["id"]; s, b = who["support"].rest("POST", "support_ticket_messages?select=id", {"ticket_id": tid, "sender_id": who["support"].id, "body": "We are looking into it."}); s2, b2 = who["support"].rest("POST", "support_ticket_messages?select=id", {"ticket_id": tid, "sender_id": who["admin"].id, "body": "forged"}); s3, b3 = who["rmem2"].rest("GET", f"support_tickets?id=eq.{tid}&select=id") if "rmem2" in who else (200, [])
        check("support staff can answer a member's request, but not in someone else's name", s == 201 and s2 >= 400, (s, b, s2, b2))
    for r in ("moderator", "support"):
        s, b = who[r].rest("POST", "user_roles", {"user_id": who[r].id, "role": "admin"}); s2, b2 = who[r].rest("PATCH", f"orders?seller_id=neq.{who[r].id}&select=id", {"status": "cancelled"})
        check(f"a {r} cannot give themselves a higher role or change other members' orders", s >= 400 and (s2 >= 400 or b2 == []), (s, b, s2, b2))
    done()
main()
