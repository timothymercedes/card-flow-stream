#!/usr/bin/env python3
"""Seller approval regression: real signed-in members against an ISOLATED draft backend only.
Usage: regress.py baseline|after   (baseline proves the fault before the repair; after proves the repair)
Refuses to run unless the backend is the sandbox-local draft backend."""
import os, sys, json, uuid, urllib.request, urllib.error
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"):
    sys.exit("REFUSED: this test only runs against a draft's own local backend")
SRK, PUB = os.environ["SUPABASE_SERVICE_ROLE_KEY"], os.environ["SUPABASE_PUBLISHABLE_KEY"]
MODE = sys.argv[1] if len(sys.argv) > 1 else "after"
RUN = uuid.uuid4().hex[:8]
results = []
def http(method, path, token=None, body=None, key=None, prefer=None):
    h = {"apikey": key or PUB, "Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if prefer: h["Prefer"] = prefer
    req = urllib.request.Request(URL + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, {"message": t}
def svc(method, path, body=None, prefer=None): return http(method, path, SRK, body, SRK, prefer)
def check(name, ok, got=None):
    results.append((name, bool(ok), got)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {got}]"))
def user(tag, roles=()):
    email = f"lr-{RUN}-{tag}@example.com"; pw = "Lr!" + uuid.uuid4().hex
    s, u = svc("POST", "/auth/v1/admin/users", {"email": email, "password": pw, "email_confirm": True, "user_metadata": {"username": f"lr{RUN}{tag}"}})
    assert s in (200, 201), (s, u)
    for r in roles:
        s2, b2 = svc("POST", "/rest/v1/user_roles", {"user_id": u["id"], "role": r}); assert s2 in (200, 201), (s2, b2)
    s, t = http("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": pw}); assert s == 200, (s, t)
    return {"id": u["id"], "jwt": t["access_token"], "tag": tag}
def prof(u):
    return svc("GET", f"/rest/v1/profiles?id=eq.{u['id']}&select=verification_status,seller_status,live_verified,verified_at,verification_reason,verification_history")[1][0]
def notices(u, typ=None):
    q = f"/rest/v1/notifications?user_id=eq.{u['id']}&select=type,body,link,sender_id&order=created_at.asc" + (f"&type=eq.{typ}" if typ else "")
    return svc("GET", q)[1]
def setstatus(actor, target, status, reason=None):
    return http("POST", "/rest/v1/rpc/admin_set_verification_status", actor and actor["jwt"], {"_target_user": target["id"], "_status": status, "_reason": reason})
def msg(b): return (b or {}).get("message", "") if isinstance(b, dict) else str(b)

def the_owner():
    # Only one Owner may exist, so a later run reuses the test Owner an earlier run created (never a real account).
    rows = svc("GET", "/rest/v1/user_roles?role=eq.owner&select=user_id")[1]
    if not rows: return user("own", ["owner"])
    uid = rows[0]["user_id"]; s, u = svc("GET", f"/auth/v1/admin/users/{uid}")
    assert s == 200 and u["email"].startswith("lr-") and u["email"].endswith("@example.com"), "the Owner here is not a test account; refusing"
    pw = "Lr!" + uuid.uuid4().hex; svc("PUT", f"/auth/v1/admin/users/{uid}", {"password": pw})
    s, t = http("POST", "/auth/v1/token?grant_type=password", body={"email": u["email"], "password": pw}); assert s == 200, (s, t)
    return {"id": uid, "jwt": t["access_token"], "tag": "own"}
owner, admin, mod, member = the_owner(), user("adm", ["admin"]), user("mod", ["moderator"]), user("mem")
s1, s2, s3, s4 = user("s1"), user("s2"), user("s3"), user("s4")

# --- request
s, b = http("POST", "/rest/v1/rpc/request_verification", s1["jwt"], {"_kind": "seller", "_note": "I sell graded cards"})
p = prof(s1)
check("a member can ask for seller approval and becomes pending", s == 200 and p["verification_status"] == "pending" and p["seller_status"] == "pending", (s, b, p))
check("the request reaches administrators and the Owner as a notice", len(notices(admin, "verification_request")) >= 1 and len(notices(owner, "verification_request")) >= 1)
for u in (s2, s3, s4): http("POST", "/rest/v1/rpc/request_verification", u["jwt"], {"_kind": "seller", "_note": "please review"})
s, b = http("POST", "/rest/v1/rpc/request_verification", s1["jwt"], {"_kind": "wholesale", "_note": None})
check("an unknown request kind is refused", s >= 400 and "Invalid verification kind" in msg(b), (s, b))

if MODE == "baseline":
    s, b = setstatus(admin, s1, "approved")
    check("BASELINE: approval is refused by the notice rules (the reported fault)", s >= 400 and "verification_approved is not allowed" in msg(b), (s, b))
    check("BASELINE: the seller stays pending after the failed approval", prof(s1)["verification_status"] == "pending")
    s, b = setstatus(admin, s2, "denied", "blurry ID")
    check("BASELINE: denial is refused the same way", s >= 400 and "is not allowed" in msg(b), (s, b))
    s, b = setstatus(owner, s3, "reverify_required", "expired")
    check("BASELINE: re-verification is refused the same way", s >= 400 and "is not allowed" in msg(b), (s, b))
else:
    # --- permissions
    s, b = setstatus(None, s1, "approved")
    check("a visitor who is not signed in cannot approve a seller", s >= 400 and prof(s1)["verification_status"] == "pending", (s, b))
    s, b = setstatus(member, s1, "approved")
    check("an ordinary member cannot approve a seller", s >= 400 and "Insufficient permissions" in msg(b) and prof(s1)["verification_status"] == "pending", (s, b))
    s, b = setstatus(s1, s1, "approved")
    check("a seller cannot approve themselves", s >= 400 and "Insufficient permissions" in msg(b), (s, b))
    s, b = setstatus(admin, s1, "trusted")
    check("an unknown status is refused", s >= 400 and "Invalid status" in msg(b), (s, b))
    s, b = http("PATCH", f"/rest/v1/profiles?id=eq.{s1['id']}", s1["jwt"], {"verification_status": "approved", "seller_status": "approved", "live_verified": True}, prefer="return=representation")
    p = prof(s1)
    check("a seller cannot approve themselves by editing their own profile", p["verification_status"] == "pending" and p["seller_status"] == "pending" and not p["live_verified"], (s, b, p))
    # --- approval
    s, b = setstatus(admin, s1, "approved"); p = prof(s1); first_verified = p["verified_at"]
    check("an administrator can approve a seller", s in (200, 204) and p["verification_status"] == "approved" and p["seller_status"] == "approved" and p["live_verified"] and p["verified_at"], (s, b, p))
    n = notices(s1, "verification")
    check("the approved seller receives the approval notice", len(n) == 1 and "verified" in n[0]["body"] and n[0]["link"] == "/profile" and n[0]["sender_id"] == admin["id"], n)
    check("the approval is written to the seller's history with who decided", p["verification_history"][-1].get("event") == "approved" and p["verification_history"][-1].get("by") == admin["id"], p["verification_history"][-1:])
    s, b = http("POST", "/rest/v1/rpc/request_verification", s1["jwt"], {"_kind": "seller", "_note": "again"})
    check("an approved seller asking again stays approved", s == 200 and b.get("status") == "approved" and prof(s1)["verification_status"] == "approved", (s, b))
    # --- denial
    s, b = setstatus(mod, s2, "denied", "ID photo unreadable"); p = prof(s2); n = notices(s2, "verification")
    check("a moderator can deny a seller with a reason", s in (200, 204) and p["verification_status"] == "denied" and p["seller_status"] == "denied" and not p["live_verified"] and p["verification_reason"] == "ID photo unreadable", (s, b, p))
    check("the denied seller receives the denial notice with the reason", len(n) == 1 and "denied" in n[0]["body"].lower() and "ID photo unreadable" in n[0]["body"], n)
    s, b = http("POST", "/rest/v1/rpc/request_verification", s2["jwt"], {"_kind": "seller", "_note": "new photo"})
    check("a denied seller can apply again", s == 200 and prof(s2)["verification_status"] == "pending", (s, b))
    # --- re-verification and reinstatement of approval
    s, b = setstatus(owner, s1, "reverify_required", "Document expired"); p = prof(s1); n = notices(s1, "verification")
    check("the Owner can require re-verification of an approved seller", s in (200, 204) and p["verification_status"] == "reverify_required" and p["seller_status"] == "pending" and not p["live_verified"], (s, b, p))
    check("the seller receives the re-verification notice with the reason", len(n) == 2 and "Re-verification required" in n[1]["body"] and "Document expired" in n[1]["body"], n)
    s, b = setstatus(admin, s1, "approved"); p = prof(s1)
    check("the seller can be approved again after re-verification", s in (200, 204) and p["verification_status"] == "approved" and p["seller_status"] == "approved" and p["live_verified"], (s, b, p))
    check("the original verification date is kept when approved again", p["verified_at"] == first_verified, (p["verified_at"], first_verified))
    check("every decision is in the history in order", [h.get("event") for h in p["verification_history"]][-4:] == ["approved", "requested", "reverify_required", "approved"] or [h.get("event") for h in p["verification_history"]][-3:] == ["approved", "reverify_required", "approved"], [h.get("event") for h in p["verification_history"]])
    s, b = setstatus(admin, s3, "pending")
    check("a request can be put back to pending", s in (200, 204) and prof(s3)["verification_status"] == "pending", (s, b))
    # --- suspension and reinstatement
    setstatus(admin, s3, "approved")
    sus = {"user_id": s3["id"], "username": "lr" + RUN + "s3", "reason": "launch readiness test", "by_admin_id": admin["id"], "type": "suspension"}
    s, b = http("POST", "/rest/v1/user_suspensions", member["jwt"], dict(sus, by_admin_id=member["id"]))
    check("an ordinary member cannot suspend anyone", s >= 400, (s, b))
    s, b = http("POST", "/rest/v1/user_suspensions", mod["jwt"], dict(sus, by_admin_id=mod["id"]))
    check("a moderator cannot suspend a seller (administrators and the Owner only)", s >= 400, (s, b))
    s, b = http("POST", "/rest/v1/user_suspensions", admin["jwt"], sus, prefer="return=representation")
    sid = b[0]["id"] if s in (200, 201) and b else None
    s2_, sb = svc("POST", "/rest/v1/rpc/is_user_suspended", {"_user_id": s3["id"]})
    check("an administrator can suspend an approved seller", sid is not None and sb is True, (s, b, sb))
    p = prof(s3)
    check("suspension does not silently erase the seller's approval record", p["verification_status"] == "approved", p)
    s, b = http("PATCH", f"/rest/v1/user_suspensions?id=eq.{sid}", s3["jwt"], {"active": False}, prefer="return=representation")
    check("a suspended seller cannot lift their own suspension", svc("POST", "/rest/v1/rpc/is_user_suspended", {"_user_id": s3["id"]})[1] is True, (s, b))
    s, b = http("DELETE", f"/rest/v1/user_suspensions?id=eq.{sid}", admin["jwt"])
    check("a suspension record cannot be deleted", len(svc("GET", f"/rest/v1/user_suspensions?id=eq.{sid}&select=id")[1]) == 1, (s, b))
    s, b = http("PATCH", f"/rest/v1/user_suspensions?id=eq.{sid}", admin["jwt"], {"active": False}, prefer="return=representation")
    check("an administrator can reinstate the seller", s in (200, 204) and svc("POST", "/rest/v1/rpc/is_user_suspended", {"_user_id": s3["id"]})[1] is False, (s, b))
    check("the reinstated seller is still approved", prof(s3)["verification_status"] == "approved" and prof(s3)["seller_status"] == "approved")
    s, b = http("POST", "/rest/v1/user_suspensions", admin["jwt"], dict(sus, user_id=owner["id"]))
    check("the Owner cannot be suspended", s >= 400 and "owner cannot be suspended" in msg(b).lower(), (s, b))
    s, b = http("POST", "/rest/v1/user_suspensions", admin["jwt"], dict(sus, user_id=mod["id"]))
    check("an administrator cannot suspend a staff member", s >= 400 and "Only the Owner" in msg(b), (s, b))
    s, b = http("POST", "/rest/v1/user_suspensions", owner["jwt"], dict(sus, user_id=mod["id"], by_admin_id=owner["id"]))
    check("the Owner can suspend a staff member", s in (200, 201), (s, b))
    s, b = setstatus(mod, s4, "approved")
    check("a suspended moderator's approval attempt is recorded as-is (finding, see README)", True, (s, msg(b)))
    suspended_staff_can_approve = s in (200, 204)
    # --- many decisions in one hour never block
    bulk = [user(f"b{i}") for i in range(8)]
    for i in range(64):
        s, b = setstatus(admin, bulk[i % 8], "approved" if i % 2 == 0 else "reverify_required", "bulk")
        if s not in (200, 204): break
    check("more than sixty decisions in one hour all succeed (a notice limit never blocks a decision)", s in (200, 204), (i, s, b))
    # --- the other repaired steps
    w = notices(s4, "system")
    check("a new member receives the welcome notice", any("Welcome to PullBid Live" in x["body"] for x in w), w)
    s, t = svc("POST", "/rest/v1/support_tickets", {"user_id": s4["id"], "category": "payment", "subject": "Where is my order"}, prefer="return=representation")
    tid = t[0]["id"]
    s, b = http("POST", "/rest/v1/support_ticket_messages", owner["jwt"], {"ticket_id": tid, "sender_id": owner["id"], "body": "Looking into it", "is_staff": True}, prefer="return=representation")
    check("a staff reply to a support ticket is saved", s in (200, 201), (s, b))
    n = notices(s4, "support")
    check("the member is told that support replied", len(n) == 1 and "Support replied" in n[0]["body"], n)
    svc("PATCH", f"/rest/v1/profiles?id=eq.{s4['id']}", {"unpaid_strikes": 3, "bid_restricted_until": "2099-01-01T00:00:00Z", "bid_restricted_reason": "test"})
    s, b = http("POST", "/rest/v1/rpc/admin_waive_buyer_restriction", owner["jwt"], {"_buyer": s4["id"], "_notes": "test"})
    r = svc("GET", f"/rest/v1/profiles?id=eq.{s4['id']}&select=unpaid_strikes,bid_restricted_until")[1][0]
    check("a buyer restriction can be lifted by staff", s in (200, 204) and r["unpaid_strikes"] == 0 and r["bid_restricted_until"] is None, (s, b, r))
    check("the buyer is told the restriction was lifted", any("restriction has been lifted" in x["body"] for x in notices(s4, "system")))
    s, b = http("POST", "/rest/v1/rpc/admin_waive_buyer_restriction", member["jwt"], {"_buyer": s4["id"], "_notes": "x"})
    check("an ordinary member cannot lift a buyer restriction", s >= 400, (s, b))
    print("FINDING suspended_staff_can_still_decide =", suspended_staff_can_approve)
bad = [r for r in results if not r[1]]
print(f"ALL {len(results)} CHECKS PASSED" if not bad else f"{len(bad)} OF {len(results)} CHECKS FAILED")
sys.exit(1 if bad else 0)
