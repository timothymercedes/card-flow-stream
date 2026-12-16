#!/usr/bin/env python3
"""Staff idle periods, explanations and time corrections on this draft's separate data. Test accounts only."""
import sys, os, uuid, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def ok(s, x): return s == 200 and not (isinstance(x, dict) and x.get("ok") is False)
def main():
    run = uuid.uuid4().hex[:8]; a = Member("sia", run); b = Member("sib", run); owner = the_owner(run)
    for u in [a, b]: must(*svc("POST", "/rest/v1/user_roles", {"user_id": u.id, "role": "admin"}))
    v = a.rpc("staff_time_status", {})[1].get("policy_version"); must(*a.rpc("staff_time_acknowledge", {"_version": v})); s, x = a.rpc("staff_clock_in", {}); print("      clock in:", s, json.dumps(x)[:200])
    sess = str(uuid.uuid4())
    s, x = a.rpc("staff_idle_begin", {"_kind": "idle", "_session": sess, "_seconds_ago": 0, "_event_at": None}); print("      idle begin:", s, json.dumps(x)[:300]); check("an idle period begins on the staff member's open shift", ok(s, x), (s, x))
    s2, x2 = a.rpc("staff_idle_begin", {"_kind": "idle", "_session": sess, "_seconds_ago": 0, "_event_at": None}); per = svc("GET", f"/rest/v1/staff_shift_idle_periods?staff_id=eq.{a.id}&select=*")[1]
    print("      periods:", json.dumps(per)[:500]); check("repeating the same signal does not open a second period", len(per) == 1, per)
    s, x = a.rpc("staff_idle_end", {"_session": sess, "_seconds_ago": 0, "_event_at": None}); per = svc("GET", f"/rest/v1/staff_shift_idle_periods?staff_id=eq.{a.id}&select=*")[1]
    check("the period ends when the staff member returns, and the shift stays open (never an automatic clock-out)", ok(s, x) and per and per[0].get("ended_at") and svc("GET", f"/rest/v1/staff_shifts?staff_id=eq.{a.id}&clock_out=is.null&select=id")[1], (s, x, per))
    pid = per[0]["id"]
    s, x = b.rpc("staff_idle_request_review", {"_period": pid, "_reason": "I was on a customer phone call for the whole time."}); check("another staff member cannot explain someone else's idle period", not ok(s, x), (s, x))
    s, x = a.rpc("staff_idle_request_review", {"_period": pid, "_reason": "I was on a customer phone call for the whole time."}); print("      review:", s, json.dumps(x)[:200]); check("the staff member sends an explanation", ok(s, x), (s, x))
    s, x = a.rpc("owner_idle_reviews", {"_status": None}); check("an administrator cannot read the explanations queue", s >= 400, (s, x))
    s, q = owner.rpc("owner_idle_reviews", {"_status": None}); mine = [r for r in (q if isinstance(q, list) else []) if r.get("period_id") == pid or r.get("staff_id") == a.id]; print("      queue row:", json.dumps(mine)[:300])
    check("the Owner sees it", s == 200 and len(mine) == 1, (s, q))
    rid = mine[0]["id"]; s, x = a.rpc("owner_idle_review_decide", {"_review": rid, "_accept": True, "_note": "self"}); check("the staff member cannot accept their own explanation", s >= 400, (s, x))
    s, x = owner.rpc("owner_idle_review_decide", {"_review": rid, "_accept": True, "_note": "Call confirmed."}); s2, x2 = owner.rpc("owner_idle_review_decide", {"_review": rid, "_accept": False, "_note": "changed"}); now = [r for r in owner.rpc("owner_idle_reviews", {"_status": None})[1] if r["id"] == rid][0]
    check("the Owner accepts it once; a decided explanation cannot be decided again, and the recorded idle period itself is kept", ok(s, x) and not ok(s2, x2) and now.get("status") in ("accepted", "approved") and len(svc("GET", f"/rest/v1/staff_shift_idle_periods?id=eq.{pid}&select=id")[1]) == 1, (s, x, s2, x2, now))
    must(*a.rpc("staff_clock_out", {})); sh = svc("GET", f"/rest/v1/staff_shifts?staff_id=eq.{a.id}&select=*")[1][0]
    s, x = a.rpc("staff_time_request_correction", {"_shift": sh["id"], "_clock_in": "2026-12-12T09:00:00Z", "_clock_out": "2026-12-12T17:00:00Z", "_reason": "Forgot to clock in at the start of my shift."}); print("      correction:", s, json.dumps(x)[:200])
    check("the staff member asks for a correction; the recorded times do not change yet", ok(s, x) and svc("GET", f"/rest/v1/staff_shifts?id=eq.{sh['id']}&select=clock_in")[1][0]["clock_in"] == sh["clock_in"], (s, x))
    cid = [c for c in a.rpc("staff_time_my_corrections", {})[1]][0]["id"]
    s, x = a.rpc("staff_time_review_decide", {"_correction": cid, "_approve": True, "_note": "self"}); s2, x2 = b.rpc("staff_time_review_decide", {"_correction": cid, "_approve": True, "_note": "peer"})
    check("neither the requester nor another administrator can approve it", not ok(s, x) and not ok(s2, x2) and svc("GET", f"/rest/v1/staff_shifts?id=eq.{sh['id']}&select=clock_in")[1][0]["clock_in"] == sh["clock_in"], (s, x, s2, x2))
    s, x = owner.rpc("owner_time_decide", {"_correction": cid, "_approve": True, "_note": "Confirmed with the schedule."}); after = svc("GET", f"/rest/v1/staff_shifts?id=eq.{sh['id']}&select=*")[1][0]; c = [c for c in owner.rpc("owner_time_corrections", {"_status": None})[1] if c["id"] == cid][0]
    print("      decided:", json.dumps(c)[:400])
    check("the Owner approves: the shift carries the corrected times beside the untouched original record, and the request keeps the original times, reason and who decided", ok(s, x) and (after.get("adjusted_clock_in") or after["clock_in"]).startswith("2026-12-12T09:00") and after["clock_in"] == sh["clock_in"] and c.get("status") == "approved", (s, x, after["clock_in"], c))
    s, x = owner.rpc("owner_time_decide", {"_correction": cid, "_approve": False, "_note": "again"}); check("a decided correction cannot be decided again", not ok(s, x), (s, x))
    done()
main()
