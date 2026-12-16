"""Rehearses drizzle/migrations/0200_promotion_once_per_seller.sql against the draft's own database.
Rows it creates cannot be deleted (promotion history is append-only), so each run uses fresh ids and ends by
revoking what it created. Draft data only; never run against the app."""
import json, os, uuid, urllib.request, urllib.error, datetime as dt
from concurrent.futures import ThreadPoolExecutor
K=os.environ["SUPABASE_SERVICE_ROLE_KEY"]; B="http://127.0.0.1:8001/rest/v1"
def call(method, path, body=None):
    r=urllib.request.Request(B+path, data=None if body is None else json.dumps(body).encode(), method=method,
        headers={"apikey":K,"Authorization":"Bearer "+K,"Content-Type":"application/json","Prefer":"return=representation"})
    try:
        raw=urllib.request.urlopen(r).read(); return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        j=json.loads(e.read()); return {"error": j.get("message"), "code": j.get("code")}
refused=lambda r: isinstance(r,dict) and "error" in r
now=dt.datetime.now(dt.timezone.utc); iso=lambda d:d.isoformat(); u=lambda:str(uuid.uuid4()); tag=uuid.uuid4().hex[:8]
made=[]; passed=0
def ok(name, cond, detail=""):
    global passed
    assert cond, f"FAIL {name}: {detail}"
    passed+=1; print(f"ok {passed:2d} {name}")
def enroll(**kw):
    row={"id":u(),"status":"eligible",**kw}; r=call("POST","/promotion_enrollments",row)
    if not refused(r): made.append(row["id"])
    return row["id"], r
def apply(order,seller,sale,std): return call("POST","/rpc/apply_intro_promo_commission",{"_order_id":order,"_seller_id":seller,"_sale_cents":sale,"_standard_commission_cents":std})
try:
    # Since 0201 a promotion starts only for an approved seller with verified identity, payout setup and no earlier sale,
    # so the seller whose promotion is started here is a real qualifying draft account.
    Bz,C,D=u(),u(),u()
    def seller():
        r=urllib.request.Request("http://127.0.0.1:8001/auth/v1/admin/users", data=json.dumps({"email":f"once-{tag}@example.com","email_confirm":True}).encode(), method="POST", headers={"apikey":K,"Authorization":"Bearer "+K,"Content-Type":"application/json"})
        i=json.loads(urllib.request.urlopen(r).read())["id"]
        x=call("PATCH",f"/profiles?id=eq.{i}",{"is_seller":True,"seller_status":"approved","verification_status":"approved","stripe_account_id":f"acct_test_{tag}","stripe_charges_enabled":True,"stripe_payouts_enabled":True}); assert not refused(x) and len(x)==1, x
        return i
    A=seller()
    e1,r=enroll(user_id=A,identity_keys=[f"phone:{tag}a",f"email:{tag}a"]); ok("first enrollment for a seller is accepted", not refused(r), r)
    _,r=enroll(user_id=A,identity_keys=[f"phone:{tag}zz"]); ok("same account again is refused", refused(r) and r["code"]=="23505", r)
    _,r=enroll(user_id=Bz,identity_keys=[f"phone:{tag}a"]); ok("a new account with the same verified phone is refused", refused(r) and r["code"]=="23505", r)
    _,r=enroll(user_id=Bz,identity_keys=[f"payout:{tag}q",f"email:{tag}a"]); ok("a new account with the same email is refused", refused(r) and r["code"]=="23505", r)
    _,r=enroll(user_id=None,identity_keys=[f"phone:{tag}a"]); ok("an enrollment with no account but the same phone is refused", refused(r), r)
    e2,r=enroll(user_id=Bz,identity_keys=[f"phone:{tag}b"]); ok("a different seller with different details is accepted", not refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e2}",{"identity_keys":[f"phone:{tag}b",f"email:{tag}a"]}); ok("editing a second enrollment to share the first seller's email is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e2}",{"user_id":A}); ok("moving a second enrollment onto the first seller's account is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"linked_user_ids":[C]}); ok("linking another account to an enrollment is accepted", not refused(r), r)
    _,r=enroll(user_id=C,identity_keys=[f"phone:{tag}c"]); ok("that linked account cannot get its own enrollment", refused(r), r)
    _,r=enroll(user_id=D,identity_keys=[f"phone:{tag}d"],linked_user_ids=[A]); ok("an enrollment naming an already enrolled account as linked is refused", refused(r), r)
    # the same person enrolled by several staff at the same moment
    P=u(); body=lambda: {"id":u(),"status":"eligible","user_id":None,"identity_keys":[f"phone:{tag}race"]}
    with ThreadPoolExecutor(8) as ex: rs=list(ex.map(lambda _: (lambda b:(b["id"],call("POST","/promotion_enrollments",b)))(body()), range(8)))
    won=[i for i,r in rs if not refused(r)]; made.extend(won)
    ok("eight simultaneous enrollments of one person: exactly one accepted", len(won)==1, [r for _,r in rs])
    with ThreadPoolExecutor(8) as ex: rs=list(ex.map(lambda _: (lambda b:(b["id"],call("POST","/promotion_enrollments",b)))({"id":u(),"status":"eligible","user_id":P,"identity_keys":[]}), range(8)))
    won=[i for i,r in rs if not refused(r)]; made.extend(won)
    ok("eight simultaneous enrollments of one account with no details: exactly one accepted", len(won)==1, [r for _,r in rs])
    # the normal life of an enrollment still works
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}&status=eq.eligible",{"status":"revoked"}); ok("revoking before it starts is accepted", not refused(r) and len(r)==1, r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"status":"eligible"}); ok("reinstating one that never started is accepted", not refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}&status=eq.eligible",{"status":"active","activated_at":iso(now),"expires_at":iso(now+dt.timedelta(days=14))}); ok("staff activation is accepted", not refused(r) and len(r)==1, r)
    # Commission, linked-account sales and crossing $3,000 are rehearsed with real orders in promo_settlement.py (0201).
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"used_cents":300000,"status":"completed"}); ok("allowance use can still be updated", not refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"used_cents":280000,"status":"active"}); ok("a refund can give allowance back and reopen it inside the 14 days", not refused(r), r)
    # a started promotion cannot be started again
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"activated_at":iso(now+dt.timedelta(days=20))}); ok("changing the start time is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"expires_at":iso(now+dt.timedelta(days=60))}); ok("extending the end time is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"activated_at":None,"expires_at":None,"used_cents":0}); ok("clearing the start to begin again is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"status":"eligible"}); ok("setting a started promotion back to eligible is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"user_id":D}); ok("handing a started promotion to another seller is refused", refused(r), r)
    r=call("DELETE",f"/promotion_enrollments?id=eq.{e1}"); ok("deleting a started promotion is refused", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"status":"revoked"}); ok("revoking a started promotion is accepted", not refused(r), r)
    ok("after revoking, sales get standard commission", apply(u(),A,10000,500)==500)
    _,r=enroll(user_id=A,identity_keys=[f"phone:{tag}new"]); ok("a revoked seller still cannot be enrolled again", refused(r), r)
    r=call("PATCH",f"/promotion_enrollments?id=eq.{e1}",{"user_id":None}); ok("the account reference can be cleared (account deletion)", not refused(r), r)
    _,r=enroll(user_id=u(),identity_keys=[f"email:{tag}a"]); ok("after account deletion a new account with the same email is still refused", refused(r), r)
    e3=u(); r=call("POST","/promotion_enrollments",{"id":e3,"status":"eligible","user_id":u(),"identity_keys":[f"phone:{tag}del"]})
    r=call("DELETE",f"/promotion_enrollments?id=eq.{e3}"); ok("an enrollment that never started and has no history can be removed", not refused(r) and len(r)==1, r)
    print(f"\n{passed} checks passed")
finally:
    for i in made: call("PATCH",f"/promotion_enrollments?id=eq.{i}",{"status":"revoked","note":"rehearsal row, draft only"})
