# Superseded by promo_settlement.py after migration 0201: the promotion step now needs real orders and qualifying sellers, so this script no longer runs.
import json, os, urllib.request, urllib.error, datetime as dt
K=os.environ["SUPABASE_SERVICE_ROLE_KEY"]; B="http://127.0.0.1:8001/rest/v1"
def call(method, path, body=None, prefer="return=representation"):
    r=urllib.request.Request(B+path, data=None if body is None else json.dumps(body).encode(), method=method,
        headers={"apikey":K,"Authorization":"Bearer "+K,"Content-Type":"application/json","Prefer":prefer})
    try:
        raw=urllib.request.urlopen(r).read(); return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e: return {"error": json.loads(e.read()).get("message")}
now=dt.datetime.now(dt.timezone.utc); iso=lambda d:d.isoformat()
E=lambda n:f"aaaaaaaa-0000-4000-8000-00000000000{n}"; O=lambda n:f"00000000-0000-4000-8000-0000000000{n:02d}"
S1,S2,S3="11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222","33333333-3333-4333-8333-333333333333"
def apply(o,s,sale,std,at=None):
    b={"_order_id":O(o),"_seller_id":s,"_sale_cents":sale,"_standard_commission_cents":std}
    if at: b["_at"]=iso(at)
    return call("POST","/rpc/apply_intro_promo_commission",b)
def enr(n): return call("GET",f"/promotion_enrollments?id=eq.{E(n)}&select=used_cents,status")[0]
try:
    assert call("GET","/promotion_enrollments?select=id")==[]
    print("setup:", call("POST","/promotion_enrollments",{"id":E(1),"user_id":S1,"identity_keys":["phone:x"],"status":"active","activated_at":iso(now),"expires_at":iso(now+dt.timedelta(days=14))}) and "ok")
    print("A1 inside allowance, $100 sale, standard $5.00 ->", apply(1,S1,10000,500), "cents")
    print("A2 same order retried ->", apply(1,S1,10000,500), "cents; used", enr(1))
    call("PATCH",f"/promotion_enrollments?id=eq.{E(1)}",{"used_cents":280000})
    print("B1 crossing the cap, $500 sale with $200 left, standard $40.00 ->", apply(2,S1,50000,4000), "cents (expected 600 + 2400 = 3000)")
    print("B2 after crossing:", enr(1))
    print("B3 next $100 sale after the cap, standard $8.00 ->", apply(3,S1,10000,800), "cents")
    call("POST","/promotion_enrollments",{"id":E(2),"user_id":S2,"identity_keys":["phone:y"],"status":"active","activated_at":iso(now-dt.timedelta(days=14,seconds=5)),"expires_at":iso(now-dt.timedelta(seconds=5))})
    print("C1 five seconds after day 14, $100, standard $5.00 ->", apply(4,S2,10000,500), "cents")
    print("C2 same seller, sale timed ten seconds earlier (inside day 14) ->", apply(5,S2,10000,500,now-dt.timedelta(seconds=10)), "cents")
    call("POST","/promotion_enrollments",{"id":E(3),"user_id":S3,"identity_keys":["phone:z"],"status":"eligible"})
    print("D1 enrolled but not activated, $100, standard $5.00 ->", apply(6,S3,10000,500), "cents")
    call("PATCH",f"/promotion_enrollments?id=eq.{E(3)}",{"status":"revoked","activated_at":iso(now),"expires_at":iso(now+dt.timedelta(days=14))})
    print("D2 revoked, $100, standard $5.00 ->", apply(7,S3,10000,500), "cents")
    r=call("POST","/promotion_enrollments",{"id":E(9),"user_id":S1,"identity_keys":["phone:x"],"status":"active","activated_at":iso(now),"expires_at":iso(now+dt.timedelta(days=14))})
    print("E1 a second enrollment row for the same seller and same phone key:", "REFUSED "+str(r["error"]) if isinstance(r,dict) and "error" in r else "ACCEPTED by the database")
    print("E2 with that second row, next $100 sale after the first cap, standard $8.00 ->", apply(8,S1,10000,800), "cents")
    print("F usage rows:", [(u["order_id"][-2:],u["promo_cents"],u["commission_cents"],u["status"]) for u in call("GET","/promotion_order_usage?select=order_id,promo_cents,commission_cents,status&order=order_id")])
finally:
    ids=",".join(E(n) for n in (1,2,3,9))
    call("DELETE",f"/promotion_order_usage?enrollment_id=in.({ids})"); call("DELETE",f"/promotion_enrollment_events?enrollment_id=in.({ids})"); call("DELETE",f"/promotion_enrollments?id=in.({ids})")
    print("cleanup: enrollments left", len(call("GET","/promotion_enrollments?select=id")), "usage left", len(call("GET","/promotion_order_usage?select=order_id")))
