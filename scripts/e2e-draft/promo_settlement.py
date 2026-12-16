"""Rehearses drizzle/migrations/0201-0202 (launch promotion eligibility, linked accounts, hold-then-use on payment,
payment-time 14-day test, scope, refunds) against the draft's own database through the same service calls the app makes.
Promotion history is append-only, so each run uses fresh accounts and ends by revoking what it started.
Draft data only; never run against the app."""
import json, os, uuid, urllib.request, urllib.error, datetime as dt, subprocess
from concurrent.futures import ThreadPoolExecutor
K=os.environ["SUPABASE_SERVICE_ROLE_KEY"]; AK=os.environ["SUPABASE_PUBLISHABLE_KEY"]; H="http://127.0.0.1:8001"; B=H+"/rest/v1"
def req(url, method, body, key, bearer=None):
    r=urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), method=method,
        headers={"apikey":key,"Authorization":"Bearer "+(bearer or key),"Content-Type":"application/json","Prefer":"return=representation"})
    try:
        raw=urllib.request.urlopen(r).read(); return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raw=e.read()
        try: j=json.loads(raw)
        except Exception: j={"message":raw.decode()[:200]}
        return {"error": j.get("message") or j.get("msg"), "code": j.get("code")}
call=lambda m,p,b=None: req(B+p,m,b,K)
anon=lambda m,p,b=None: req(B+p,m,b,AK)
refused=lambda r: isinstance(r,dict) and "error" in r
sql=lambda q: subprocess.run(["psql","-v","ON_ERROR_STOP=1","-Atc",q],capture_output=True,text=True,check=True).stdout.strip()
now=dt.datetime.now(dt.timezone.utc); iso=lambda d:d.isoformat(); u=lambda:str(uuid.uuid4()); tag=uuid.uuid4().hex[:8]
passed=0; made=[]
def ok(name, cond, detail=""):
    global passed
    assert cond, f"FAIL {name}: {detail}"
    passed+=1; print(f"ok {passed:2d} {name}")
n=[0]
def member(seller=True, approved=True, identity=True, payout=True):
    n[0]+=1
    r=req(H+"/auth/v1/admin/users","POST",{"email":f"promo-{tag}-{n[0]}@example.com","email_confirm":True},K)
    assert "id" in r, r
    if seller:
        p={"is_seller":True,"seller_status":"approved" if approved else "pending","verification_status":"approved" if identity else "none"}
        if payout: p.update({"stripe_account_id":f"acct_test_{tag}{n[0]}","stripe_charges_enabled":True,"stripe_payouts_enabled":True})
        x=call("PATCH",f"/profiles?id=eq.{r['id']}",p); assert not refused(x) and len(x)==1, x
    return r["id"]
def enroll(user, status="eligible", **kw):
    row={"id":u(),"user_id":user,"identity_keys":[f"phone:{tag}{uuid.uuid4().hex[:6]}"],"status":status,**kw}
    r=call("POST","/promotion_enrollments",row)
    if not refused(r): made.append(row["id"])
    return row["id"], r
def start(eid, at=None, days=14):
    at=at or dt.datetime.now(dt.timezone.utc)
    return call("PATCH",f"/promotion_enrollments?id=eq.{eid}&status=eq.eligible",{"status":"active","activated_at":iso(at),"expires_at":iso(at+dt.timedelta(days=days))})
enr=lambda eid: call("GET",f"/promotion_enrollments?id=eq.{eid}&select=used_cents,reserved_cents,status,linked_user_ids")[0]
use=lambda oid: (call("GET",f"/promotion_order_usage?order_id=eq.{oid}&select=status,promo_cents,commission_cents,returned_cents,reason") or [None])[0]
def order(seller, buyer, amount=100.0, shipping=0.0, **kw):
    row={"id":u(),"seller_id":seller,"buyer_id":buyer,"title":"Rehearsal item","amount":amount,"shipping_amount":shipping,
         "ship_name":"Test Buyer","ship_address":"1 Test St","ship_city":"Testville","ship_zip":"10001",**kw}
    r=call("POST","/orders",row); assert not refused(r), r
    return row["id"]
def checkout(oid, seller, sale, stamp=True):
    """What allocateOrderCommissions does: weekly allocator, then the promotion step; then the order is stamped."""
    a=call("POST","/rpc/allocate_seller_weekly_commission",{"_order_id":oid,"_seller_id":seller,"_sale_cents":sale}); assert not refused(a), a
    std=a[0]["commission_cents"]
    c=call("POST","/rpc/apply_intro_promo_commission",{"_order_id":oid,"_seller_id":seller,"_sale_cents":sale,"_standard_commission_cents":std}); assert not refused(c), c
    if stamp:
        x=call("PATCH",f"/orders?id=eq.{oid}",{"commission_amount":c/100,"seller_payout_amount":(sale-c)/100}); assert not refused(x), x
    return std, c
def pay(oid, at=None):
    r=call("PATCH",f"/orders?id=eq.{oid}",{"payment_status":"paid","paid_at":iso(at or dt.datetime.now(dt.timezone.utc))}); assert not refused(r) and len(r)==1, r
    return r[0]
def events(eid, action): return [e for e in call("GET",f"/promotion_enrollment_events?enrollment_id=eq.{eid}&action=eq.{action}&select=details")]
try:
    buyer=member(seller=False)
    # ---- Who may start the promotion ----
    for label,kw,code in [("not an approved seller",dict(approved=False),"seller_not_approved"),("identity not verified",dict(identity=False),"identity_not_verified"),("payout setup not complete",dict(payout=False),"payout_not_ready")]:
        m=member(**kw); r=call("POST","/rpc/intro_promo_eligibility",{"_user_id":m,"_linked":[]})
        e,x=enroll(m); s=start(e)
        ok(f"starting is refused: {label}", r==[code] and refused(s) and s["code"]=="23514" and code in s["error"] and enr(e)["status"]=="eligible", (r,s))
    S=member(); E,x=enroll(S)
    ok("a qualifying new seller has no blockers", call("POST","/rpc/intro_promo_eligibility",{"_user_id":S,"_linked":[]})==[])
    ok("a start that is not exactly 14 days is refused", refused(start(E,days=30)))
    ok("changing the rate on a record is refused", refused(call("PATCH",f"/promotion_enrollments?id=eq.{E}",{"rate_bps":100})))
    ok("raising the $3,000 limit on a record is refused", refused(call("PATCH",f"/promotion_enrollments?id=eq.{E}",{"cap_cents":900000})))
    ok("an enrollment with no account cannot start", refused(start(enroll(None)[0])))
    old=member(); o0=order(old,buyer); checkout(o0,old,10000); pay(o0)
    e_old,_=enroll(old); s=start(e_old)
    ok("a seller with an earlier successful sale cannot start", refused(s) and "has_prior_sales" in s["error"], s)
    fresh=member(); e_f,_=enroll(fresh,linked_user_ids=[u()]); 
    old2=member(); o0=order(old2,buyer); checkout(o0,old2,10000); pay(o0)
    e_l,x=enroll(member(),linked_user_ids=[old2]); s=start(e_l)
    ok("a seller linked to an account with an earlier sale cannot start", not refused(x) and refused(s) and "has_prior_sales" in s["error"], (x,s))
    s=start(E); ok("a qualifying seller's promotion starts", not refused(s) and len(s)==1 and s[0]["status"]=="active", s)
    call("PATCH",f"/promotion_enrollments?id=eq.{e_f}",{"status":"revoked"})
    ok("a revoked promotion cannot be started", refused(call("PATCH",f"/promotion_enrollments?id=eq.{e_f}",{"status":"active","activated_at":iso(now),"expires_at":iso(now+dt.timedelta(days=14))})))
    # ---- Privacy ----
    ok("visitors cannot read promotion records", anon("GET","/promotion_enrollments?select=id") in ([],) or refused(anon("GET","/promotion_enrollments?select=id")))
    ok("visitors cannot read promotion history", anon("GET","/promotion_enrollment_events?select=id") in ([],) or refused(anon("GET","/promotion_enrollment_events?select=id")))
    for fn,body in [("intro_promo_eligibility",{"_user_id":S,"_linked":[]}),("intro_promo_finalize",{"_order_id":u(),"_paid_at":iso(now)}),("intro_promo_link_account",{"_enrollment_id":E,"_user_id":u(),"_source":"x"}),("intro_promo_release_reservation",{"_order_id":u(),"_reason":"x"}),("apply_intro_promo_commission",{"_order_id":u(),"_seller_id":S,"_sale_cents":1,"_standard_commission_cents":1})]:
        ok(f"visitors cannot run {fn}", refused(anon("POST",f"/rpc/{fn}",body)))
    # ---- Hold at checkout, use on payment ----
    o1=order(S,buyer); std,c=checkout(o1,S,10000)
    ok("checkout quotes 3% ($100 sale: $3.00, standard $5.00)", (std,c)==(500,300), (std,c))
    ok("opening checkout only holds allowance", (enr(E)["used_cents"],enr(E)["reserved_cents"],use(o1)["status"])==(0,10000,"reserved"), enr(E))
    ok("reopening the same checkout holds it once", checkout(o1,S,10000)[1]==300 and enr(E)["reserved_cents"]==10000)
    p=pay(o1)
    ok("successful payment turns the hold into use", (enr(E)["used_cents"],enr(E)["reserved_cents"],use(o1)["status"])==(10000,0,"applied") and float(p["commission_amount"])==3.0, (enr(E),p["commission_amount"]))
    call("PATCH",f"/orders?id=eq.{o1}",{"payment_status":"paid","paid_at":iso(dt.datetime.now(dt.timezone.utc))})
    f=call("POST","/rpc/intro_promo_finalize",{"_order_id":o1,"_paid_at":iso(now)})
    ok("a repeated payment event changes nothing", f==300 and enr(E)["used_cents"]==10000 and len(events(E,"sale_applied"))==1, (f,enr(E)))
    ok("asking for the commission again after payment returns the same $3.00", checkout(o1,S,10000,stamp=False)[1]==300 and enr(E)["used_cents"]==10000)
    for label,patch in [("payment failed",{"payment_status":"failed"}),("checkout expired",{"payment_status":"expired"}),("order cancelled",{"status":"cancelled"})]:
        o=order(S,buyer); checkout(o,S,5000); held=enr(E)["reserved_cents"]; x=call("PATCH",f"/orders?id=eq.{o}",patch)
        ok(f"{label}: the held amount is released", not refused(x) and held==5000 and enr(E)["reserved_cents"]==0 and use(o)["status"]=="released" and enr(E)["used_cents"]==10000, (x,enr(E),use(o)))
    o=order(S,buyer); checkout(o,S,5000); call("DELETE",f"/orders?id=eq.{o}")
    ok("unpaid order removed from the cart: the held amount is released", enr(E)["reserved_cents"]==0 and use(o)["status"]=="released", (enr(E),use(o)))
    o2=order(S,buyer,amount=50.0); checkout(o2,S,5000); call("PATCH",f"/promotion_order_usage?order_id=eq.{o2}",{"updated_at":iso(dt.datetime.now(dt.timezone.utc)-dt.timedelta(minutes=31))})
    o3=order(S,buyer,amount=20.0); checkout(o3,S,2000)
    ok("a checkout left unpaid for 30 minutes gives its hold back at the next checkout", use(o2)["status"]=="released" and use(o2)["reason"]=="abandoned" and enr(E)["reserved_cents"]==2000, (use(o2),enr(E)))
    p=pay(o2)
    ok("a late payment inside the 14 days still gets the 3% it was quoted", use(o2)["status"]=="applied" and enr(E)["used_cents"]==15000 and float(p["commission_amount"])==1.5, (use(o2),enr(E)))
    pay(o3); ok("used total is exact after mixed outcomes ($100 + $50 + $20)", (enr(E)["used_cents"],enr(E)["reserved_cents"])==(17000,0), enr(E))
    # ---- Scope ----
    o=order(S,buyer,amount=120.0,shipping=20.0); std,c=checkout(o,S,12000,stamp=False)
    ok("shipping never draws on the promotion ($120 with $20 shipping holds $100)", use(o)["promo_cents"]==10000, use(o)); call("PATCH",f"/orders?id=eq.{o}",{"payment_status":"failed"})
    HS=member(); x=call("POST","/user_roles",{"user_id":HS,"role":"admin"}); assert not refused(x), x
    EH,_=enroll(HS); x=start(EH); assert not refused(x) and len(x)==1, x
    pw=uuid.uuid4().hex; x=req(H+f"/auth/v1/admin/users/{HS}","PUT",{"password":pw},K); assert "id" in x, x
    tok=req(H+"/auth/v1/token?grant_type=password","POST",{"email":x["email"],"password":pw},AK); assert "access_token" in tok, tok
    hub=req(B+"/listings","POST",{"id":u(),"seller_id":HS,"title":"Hub rehearsal item","channel":"pb_store"},AK,tok["access_token"]); assert not refused(hub), hub
    o=order(HS,buyer,listing_id=hub[0]["id"]); std,c=checkout(o,HS,10000,stamp=False)
    ok("a PB Hub sale gets standard commission and holds nothing", c==std and use(o) is None and enr(EH)["reserved_cents"]==0, (std,c,use(o)))
    o=order(HS,buyer); std,c=checkout(o,HS,10000,stamp=False)
    ok("the same seller's ordinary sale does qualify (so the PB Hub refusal is the channel rule)", c==300 and use(o)["status"]=="reserved", (std,c)); call("PATCH",f"/orders?id=eq.{o}",{"payment_status":"failed"})
    bz=sql("select pg_get_functiondef('public.apply_intro_promo_commission(uuid,uuid,bigint,bigint,timestamptz)'::regprocedure)")
    ok("the rule admits only Marketplace-channel or listing-free (Live Auction) orders, so PB Bazaar is excluded", "o.channel IS NOT NULL AND o.channel <> 'marketplace'" in bz)
    o=order(S,S); std,c=checkout(o,S,10000,stamp=False)
    ok("a seller buying from themselves gets no promotion", c==std and use(o) is None, (std,c))
    other=member(); o=order(other,buyer); c=call("POST","/rpc/apply_intro_promo_commission",{"_order_id":o,"_seller_id":S,"_sale_cents":10000,"_standard_commission_cents":500})
    ok("another seller's order cannot draw on this seller's promotion", c==500 and use(o) is None, c)
    c=call("POST","/rpc/apply_intro_promo_commission",{"_order_id":u(),"_seller_id":S,"_sale_cents":10000,"_standard_commission_cents":500})
    ok("an order that does not exist gets nothing", c==500)
    # ---- Linked accounts ----
    L=member(); rv=call("POST","/account_link_reviews",{"user_a":S,"user_b":L,"reasons":["sameDevice"],"score":80,"context":"rehearsal","status":"open"}); assert not refused(rv), rv
    ok("an unconfirmed link does not join accounts", L not in enr(E)["linked_user_ids"])
    call("PATCH",f"/account_link_reviews?id=eq.{rv[0]['id']}",{"status":"confirmed_duplicate"})
    ok("staff confirming a duplicate records the account on the same promotion", L in enr(E)["linked_user_ids"] and len(events(E,"account_linked"))==1, enr(E))
    ok("the linked account cannot get its own promotion", refused(enroll(L)[1]))
    o=order(L,buyer); std,c=checkout(o,L,10000); pay(o)
    ok("the linked account's sale draws on the same $3,000", c==300 and enr(E)["used_cents"]==27000, (c,enr(E)))
    o=order(S,L); std,c=checkout(o,S,10000,stamp=False); ok("a purchase by the linked account gets no promotion", c==std and use(o) is None, (std,c))
    X1,X2=member(),member(); ex1,_=enroll(X1); ex2,_=enroll(X2)
    call("POST","/account_link_reviews",{"user_a":X1,"user_b":X2,"reasons":["samePayoutAccount"],"score":95,"context":"rehearsal","status":"confirmed_duplicate"})
    ok("two unstarted promotions for one person: the later one is withdrawn and recorded", enr(ex2)["status"]=="revoked" and enr(ex1)["status"]=="eligible" and len(events(ex2,"duplicate_person_found"))==1, (enr(ex1),enr(ex2)))
    # ---- Weekly tier, no duplicate commission, rate never raised ----
    big=order(S,buyer,amount=600.0); std,c=checkout(big,S,60000)
    ok("a promotional sale at the 8% weekly tier is still 3% ($600: $18.00, not $48.00)", std>=4800-1500 and c==1800, (std,c)); pay(big)
    wk=call("GET",f"/seller_weekly_sales_tracker?seller_id=eq.{S}&select=cumulative_sales_cents&order=week_start.desc&limit=1")[0]["cumulative_sales_cents"]
    ok("promotional sales count toward the weekly total", int(wk)>=60000+17000, wk)
    al=call("GET",f"/seller_commission_allocations?order_id=eq.{big}&select=commission_cents,status")
    ok("one commission record per order, at the promotional amount", al==[{"commission_cents":1800,"status":"confirmed"}], al)
    # ---- Simultaneous purchases and crossing $3,000 ----
    r=call("PATCH",f"/promotion_enrollments?id=eq.{E}",{"used_cents":280000}); assert not refused(r), r
    ok("used plus held can never be set above $3,000", refused(call("PATCH",f"/promotion_enrollments?id=eq.{E}",{"used_cents":300001})))
    os_=[order(S,buyer) for _ in range(8)]
    with ThreadPoolExecutor(8) as ex: rs=list(ex.map(lambda o: checkout(o,S,10000), os_))
    held=[use(o)["promo_cents"] for o in os_ if use(o)]
    ok("eight checkouts at once share only the $200 left", sum(held)==20000 and enr(E)["reserved_cents"]==20000 and len(held)==2, (held,enr(E)))
    with ThreadPoolExecutor(8) as ex: list(ex.map(pay, os_))
    ok("all eight paid at once: used is exactly $3,000 and the promotion is completed", (enr(E)["used_cents"],enr(E)["reserved_cents"],enr(E)["status"])==(300000,0,"completed"), enr(E))
    o=order(S,buyer); std,c=checkout(o,S,10000,stamp=False); ok("after $3,000 the next sale is standard commission", c==std and use(o) is None, (std,c))
    # ---- Refunds ----
    full=[o for o in os_ if use(o) and use(o)["promo_cents"]==10000][0]
    r=call("PATCH",f"/orders?id=eq.{full}",{"refunded_amount":40,"refunded_at":iso(dt.datetime.now(dt.timezone.utc))}); assert not refused(r), r
    ok("a 40% partial refund returns 40% of that sale's allowance and reopens the promotion", use(full)["returned_cents"]==4000 and use(full)["status"]=="applied" and (enr(E)["used_cents"],enr(E)["status"])==(296000,"active"), (use(full),enr(E)))
    call("PATCH",f"/orders?id=eq.{full}",{"refunded_amount":40,"status":"pending"})
    ok("the same refund reported twice returns nothing more", enr(E)["used_cents"]==296000)
    call("PATCH",f"/orders?id=eq.{full}",{"refunded_amount":100})
    ok("refunding the rest returns the rest, once", use(full)["status"]=="returned" and use(full)["returned_cents"]==10000 and enr(E)["used_cents"]==290000, (use(full),enr(E)))
    call("PATCH",f"/orders?id=eq.{full}",{"payment_status":"refunded"})
    ok("a later refund status change returns nothing more", enr(E)["used_cents"]==290000)
    cross=order(S,buyer,amount=500.0); a=call("POST","/rpc/allocate_seller_weekly_commission",{"_order_id":cross,"_seller_id":S,"_sale_cents":50000}); std=a[0]["commission_cents"]
    c=call("POST","/rpc/apply_intro_promo_commission",{"_order_id":cross,"_seller_id":S,"_sale_cents":50000,"_standard_commission_cents":std})
    ok("a sale crossing $3,000 gets 3% on the $100 left and standard on the rest", c==300+round(std*40000/50000) and use(cross)["promo_cents"]==10000, (std,c))
    call("PATCH",f"/orders?id=eq.{cross}",{"commission_amount":c/100,"seller_payout_amount":(50000-c)/100}); pay(cross)
    ok("paying it completes the promotion at exactly $3,000", (enr(E)["used_cents"],enr(E)["status"])==(300000,"completed"), enr(E))
    # ---- 14 days decided by payment time; revoked mid-checkout ----
    T=member(); ET,_=enroll(T); t0=dt.datetime.now(dt.timezone.utc); start(ET,at=t0)
    o=order(T,buyer); std,c=checkout(o,T,10000); p=pay(o,at=t0+dt.timedelta(days=14,seconds=1))
    ok("checkout opened in time but paid after day 14: standard commission, order corrected, nothing used", use(o)["status"]=="lapsed" and use(o)["reason"]=="paid_after_14_days" and float(p["commission_amount"])==std/100 and float(p["seller_payout_amount"])==(10000-std)/100 and (enr(ET)["used_cents"],enr(ET)["reserved_cents"])==(0,0), (use(o),p["commission_amount"],p["seller_payout_amount"],enr(ET)))
    ok("the correction is written to the permanent history", len(events(ET,"commission_corrected"))==1 and len(events(ET,"sale_lapsed"))==1)
    o=order(T,buyer); checkout(o,T,10000); p=pay(o,at=t0+dt.timedelta(days=13,hours=23,minutes=59))
    ok("paid one minute before day 14 ends: 3% applies", use(o)["status"]=="applied" and float(p["commission_amount"])==3.0 and enr(ET)["used_cents"]==10000, use(o))
    o=order(T,buyer); std,c=checkout(o,T,10000); call("PATCH",f"/promotion_enrollments?id=eq.{ET}",{"status":"revoked"}); p=pay(o)
    ok("promotion revoked while checkout was open: standard commission on payment", use(o)["status"]=="lapsed" and use(o)["reason"]=="promotion_ended" and float(p["commission_amount"])==std/100, (use(o),p["commission_amount"]))
    o=order(T,buyer); std,c=checkout(o,T,10000,stamp=False); ok("no promotion after revocation", c==std)
    Q=member(); EQ,_=enroll(Q); start(EQ,at=dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=14,seconds=5))
    o=order(Q,buyer); std,c=checkout(o,Q,10000,stamp=False); ok("checkout opened after day 14 gets standard commission", c==std and use(o) is None)
    # ---- Commission worked out after payment already succeeded (live-show offers) ----
    P=member(); EP,_=enroll(P); start(EP); o=order(P,buyer); pay(o); std,c=checkout(o,P,10000,stamp=False)
    ok("commission worked out after the payment succeeded is settled at once", c==300 and use(o)["status"]=="applied" and (enr(EP)["used_cents"],enr(EP)["reserved_cents"])==(10000,0), (c,use(o),enr(EP)))
    ok("Vault offer orders are no longer excluded by the rule", "vault_offer_id IS NOT NULL" not in sql("select pg_get_functiondef('public.apply_intro_promo_commission(uuid,uuid,bigint,bigint,timestamptz)'::regprocedure)"))
    print(f"\n{passed} checks passed")
finally:
    for i in made: call("PATCH",f"/promotion_enrollments?id=eq.{i}",{"status":"revoked","note":"rehearsal row, draft only"})
