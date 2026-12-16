#!/usr/bin/env python3
"""Seller withdrawal concurrency: reproduce (--before) and prove the repair (default).
Real parallel requests against an ISOLATED draft backend only. No payment provider is contacted; no money moves."""
import os, sys, json, uuid, threading, urllib.request, urllib.error
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"): sys.exit("REFUSED: this test only runs against a draft's own local backend")
SRK, PUB = os.environ["SUPABASE_SERVICE_ROLE_KEY"], os.environ["SUPABASE_PUBLISHABLE_KEY"]; RUN = uuid.uuid4().hex[:8]; res = []
BEFORE = "--before" in sys.argv
def http(method, path, token=None, body=None, key=None):
    h = {"apikey": key or PUB, "Content-Type": "application/json", "Prefer": "return=representation"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(URL + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, {"message": t}
def svc(m, p, b=None): return http(m, p, SRK, b, SRK)
def rpc(fn, args, token=None): return http("POST", f"/rest/v1/rpc/{fn}", token or SRK, args, SRK if token is None else PUB)
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:400]}]"))
def must(s, b): assert s in (200, 201, 204), (s, b); return b
def user(tag):
    email, pw = f"wc-{RUN}-{tag}@example.com", "Wc!" + uuid.uuid4().hex
    u = must(*svc("POST", "/auth/v1/admin/users", {"email": email, "password": pw, "email_confirm": True, "user_metadata": {"username": f"wc{RUN}{tag}"}}))
    t = must(*http("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": pw}))
    return {"id": u["id"], "jwt": t["access_token"]}
BUYER = user("buyer")
def seller(tag, dollars_each, n=1, pct=50, verified=True):
    s = user(tag)
    if verified: must(*svc("POST", "/rest/v1/stripe_accounts", {"seller_id": s["id"], "stripe_account_id": f"acct_fixture_{RUN}{tag}", "charges_enabled": True, "payouts_enabled": True, "details_submitted": True}))
    st, b = svc("POST", "/rest/v1/seller_trust?on_conflict=user_id", {"user_id": s["id"], "manual_override_pct": pct})
    if st == 409: must(*svc("PATCH", f"/rest/v1/seller_trust?user_id=eq.{s['id']}", {"manual_override_pct": pct}))
    else: must(st, b)
    s["orders"] = []
    for i in range(n):
        o = must(*svc("POST", "/rest/v1/orders", {"buyer_id": BUYER["id"], "seller_id": s["id"], "title": f"WC {RUN} {tag} {i}", "amount": dollars_each, "ship_name": "T", "ship_address": "1 Test St", "ship_city": "Testville", "ship_zip": "10001"}))[0]
        must(*svc("PATCH", f"/rest/v1/orders?id=eq.{o['id']}", {"payment_status": "paid", "seller_payout_amount": dollars_each, "carrier_delivered_at": "2026-12-01T00:00:00Z", "payout_eligible_at": f"2026-12-0{i+1}T04:00:00Z"}))
        s["orders"].append(o["id"])
    s["avail"] = available(s)
    return s
def available(s):
    b = svc("GET", f"/rest/v1/v_seller_available_balance?seller_id=eq.{s['id']}&select=available_cents")[1]
    return int(b[0]["available_cents"]) if b else 0
def reqs(s, status=None):
    q = f"/rest/v1/payout_requests?user_id=eq.{s['id']}&select=id,amount_cents,status,stripe_transfer_id,failure_reason" + (f"&status=in.({status})" if status else "")
    return svc("GET", q)[1]
def parallel(fns):
    out = [None] * len(fns); gate = threading.Barrier(len(fns))
    def run(i):
        gate.wait(); out[i] = fns[i]()
    ts = [threading.Thread(target=run, args=(i,)) for i in range(len(fns))]
    [t.start() for t in ts]; [t.join() for t in ts]; return out
def old_request(s, cents): return lambda: svc("POST", "/rest/v1/payout_requests", {"user_id": s["id"], "amount_cents": cents, "status": "requested"})
def new_request(s, cents, key=None): return lambda: rpc("seller_request_withdrawal", {"_seller": s["id"], "_amount_cents": cents, "_key": key or uuid.uuid4().hex})
ok = lambda r: r[0] in (200, 201)
def total(s): return sum(r["amount_cents"] for r in reqs(s, "requested,processing"))

if BEFORE:
    A = seller("a", 100)  # $100 at 50% = 5000 cents available
    check("fixture: $50.00 is available to withdraw", A["avail"] == 5000, A["avail"])
    r1 = old_request(A, 5000)(); r2 = old_request(A, 5000)()
    print(f"REPRODUCED sequential: two $50.00 requests against $50.00 -> accepted {ok(r1)}, {ok(r2)}; in progress ${total(A)/100:.2f}")
    B = seller("b", 100)
    out = parallel([old_request(B, 4000) for _ in range(8)])
    print(f"REPRODUCED parallel: 8 simultaneous $40.00 requests against $50.00 -> accepted {sum(ok(r) for r in out)}; in progress ${total(B)/100:.2f}")
    check("the fault exists before the repair (requests exceed the balance)", total(A) > 5000 and total(B) > 5000, (total(A), total(B)))
    sys.exit(0)

# ---------------- after the repair
A = seller("a", 100)
check("fixture: $50.00 is available to withdraw", A["avail"] == 5000, A["avail"])
r1 = new_request(A, 5000)(); r2 = new_request(A, 5000)()
check("two requests in a row for the full balance: the second is refused", ok(r1) and not ok(r2) and total(A) == 5000, (r1, r2))
check("the refusal names the balance", "exceeds available balance" in str(r2[1]), r2)
r3 = old_request(A, 100)()
check("a direct record insert (bypassing the new step) is refused by the same rule", not ok(r3) and total(A) == 5000, r3)

B = seller("b", 100)
out = parallel([new_request(B, 4000) for _ in range(12)])
check("12 simultaneous $40.00 requests against $50.00: exactly one accepted", sum(ok(r) for r in out) == 1 and total(B) == 4000, [r[0] for r in out])
out = parallel([old_request(B, 4000) for _ in range(8)] + [new_request(B, 1000) for _ in range(8)])
check("mixed simultaneous amounts, both entry points: never above the balance", total(B) <= 5000, total(B))
check("... and the remaining $10.00 was granted exactly once", total(B) == 5000 and len(reqs(B, "requested,processing")) == 2, reqs(B))

C = seller("c", 20, n=5)  # 5 orders x $20 x 50% = 5000
amounts = [700, 1300, 900, 2100, 400, 1700, 600, 2500, 300, 1100, 1900, 800, 100, 1500, 2300, 1000]
out = parallel([new_request(C, a) for a in amounts])
acc = [a for a, r in zip(amounts, out) if ok(r)]
check("16 simultaneous requests of different amounts across 5 orders: accepted total never exceeds $50.00", sum(acc) <= 5000 and total(C) == sum(acc), (acc, total(C)))
left = 5000 - total(C)
if left >= 100:
    r = new_request(C, left)(); check(f"the exact remainder (${left/100:.2f}) can still be requested", ok(r) and total(C) == 5000, r)
r = new_request(C, 100)(); check("once fully requested, one more cent-level request is refused", not ok(r), r)

# idempotency / retries
D = seller("d", 100); key = uuid.uuid4().hex
out = parallel([new_request(D, 3000, key) for _ in range(10)])
ids = {r[1]["id"] for r in out if ok(r)}
check("the same request retried 10 times at once creates one withdrawal and every retry gets it back", all(ok(r) for r in out) and len(ids) == 1 and total(D) == 3000 and len(reqs(D)) == 1, [r[0] for r in out])
r = new_request(D, 2000, key)(); check("a retry key reused with a different amount is refused", not ok(r) and total(D) == 3000, r)
r = new_request(D, 2000)(); r2 = new_request(D, 1)()
check("a second, different withdrawal for the remainder is accepted; nothing beyond it", ok(r) and not ok(r2) and total(D) == 5000, (r, r2))
for bad in (0, -5, None):
    r = rpc("seller_request_withdrawal", {"_seller": D["id"], "_amount_cents": bad, "_key": uuid.uuid4().hex}); check(f"an amount of {bad} is refused", not ok(r), r)

# failure releases the reservation
E = seller("e", 100); r = new_request(E, 5000)(); pid = r[1]["id"]
f1 = rpc("fail_payout", {"_id": pid, "_reason": "bank refused"}); f2 = rpc("fail_payout", {"_id": pid, "_reason": "bank refused again"})
check("a failed withdrawal is recorded once and a repeat failure changes nothing", ok(f1) and ok(f2) and f2[1]["failure_reason"] == "bank refused", (f1, f2))
check("failure releases the reserved amount", total(E) == 0 and available(E) == 5000, (total(E), available(E)))
out = parallel([new_request(E, 5000) for _ in range(6)])
check("after a failure the balance can be requested again, once", sum(ok(r) for r in out) == 1 and total(E) == 5000, [r[0] for r in out])
r = rpc("complete_payout", {"_id": pid, "_transfer_id": "tr_fixture_x" + RUN}); check("a failed withdrawal cannot be completed afterwards", not ok(r), r)

# claim + completion
F = seller("f", 20, n=5); r = new_request(F, 3000)(); pid = r[1]["id"]
out = parallel([lambda: rpc("claim_payout", {"_id": pid}) for _ in range(8)])
check("8 simultaneous attempts to start sending the same withdrawal: exactly one may proceed", sum(1 for r in out if ok(r) and r[1] and r[1].get("id")) == 1, out)
tr = "tr_fixture_" + RUN
out = parallel([lambda: rpc("complete_payout", {"_id": pid, "_transfer_id": tr}) for _ in range(8)])
check("completion repeated 8 times at once succeeds every time with one result", all(ok(r) and r[1]["status"] == "completed" for r in out), out)
led = svc("GET", f"/rest/v1/payout_ledger_events?seller_id=eq.{F['id']}&event=eq.payout_allocated&select=amount_cents,order_id,details")[1]
check("the completed amount is taken from the seller's orders exactly once", sum(int(l["amount_cents"]) for l in led) == 3000, led)
check("... oldest earnings first (first order fully, second fully, third not)", [int(l["amount_cents"]) for l in sorted(led, key=lambda l: F["orders"].index(l["order_id"]))] == [1000, 1000, 1000], led)
check("available balance after completion is $20.00, with nothing in progress", available(F) == 2000 and total(F) == 0, (available(F), total(F)))
r = rpc("complete_payout", {"_id": pid, "_transfer_id": "tr_other_" + RUN}); check("a completed withdrawal cannot be completed again with a different transfer", not ok(r), r)
r2 = new_request(F, 2000)(); pid2 = r2[1]["id"]
r = rpc("complete_payout", {"_id": pid2, "_transfer_id": tr}); check("one transfer can never complete two withdrawals", not ok(r), r)
r = rpc("fail_payout", {"_id": pid}); check("a completed withdrawal cannot simply be marked failed", not ok(r), r)
r = new_request(F, 100)(); check("nothing more can be requested while the last $20.00 is in progress", not ok(r), r)

# earnings disappear between request and completion
G = seller("g", 100); r = new_request(G, 5000)(); gp = r[1]["id"]
must(*svc("PATCH", f"/rest/v1/orders?id=eq.{G['orders'][0]}", {"payout_held": True, "payout_hold_reason": "test_hold"}))
r = rpc("complete_payout", {"_id": gp, "_transfer_id": "tr_fixture_g" + RUN})
check("a withdrawal whose earnings were put on hold after the request cannot be completed", not ok(r) and reqs(G)[0]["status"] != "completed", r)
check("... and no order was marked as paid out", not svc("GET", f"/rest/v1/payout_ledger_events?seller_id=eq.{G['id']}&event=eq.payout_allocated&select=id")[1])

# reversal of a completed withdrawal
out = parallel([lambda: rpc("reverse_completed_payout", {"_id": pid, "_reason": "transfer returned"}) for _ in range(6)])
check("reversal repeated 6 times at once succeeds with one result", all(ok(r) and r[1]["status"] == "failed" for r in out), out)
adj = svc("GET", f"/rest/v1/payout_ledger_events?seller_id=eq.{F['id']}&event=eq.adjustment&reason=eq.payout_reversed&select=amount_cents")[1]
check("the reversed amount is returned to the seller's orders exactly once", sum(int(a["amount_cents"]) for a in adj) == -3000, adj)
check("available balance after the reversal: $50.00 less the $20.00 in progress", available(F) == 5000 and total(F) == 2000, (available(F), total(F)))
r = new_request(F, 3000)(); r2 = new_request(F, 100)(); check("the returned $30.00 can be requested again, and no more", ok(r) and not ok(r2), (r, r2))

# isolation between sellers
H, I = seller("h", 100), seller("i", 100)
out = parallel([new_request(H, 5000) for _ in range(5)] + [new_request(I, 5000) for _ in range(5)])
check("two sellers requesting at the same moment do not affect each other", total(H) == 5000 and total(I) == 5000, (total(H), total(I)))
hp = reqs(H)[0]["id"]
s, other = http("GET", f"/rest/v1/payout_requests?user_id=eq.{H['id']}&select=id", I["jwt"]); check("a seller cannot read another seller's withdrawals", other == [], (s, other))
s, own = http("GET", f"/rest/v1/payout_requests?user_id=eq.{H['id']}&select=id", H["jwt"]); check("a seller reads their own", isinstance(own, list) and len(own) == 1, (s, own))
# authorization
for fn, args in [("seller_request_withdrawal", {"_seller": H["id"], "_amount_cents": 100, "_key": "k"}), ("seller_request_withdrawal", {"_seller": I["id"], "_amount_cents": 100, "_key": "k2"}),
                 ("claim_payout", {"_id": hp}), ("complete_payout", {"_id": hp, "_transfer_id": "tr_forged"}), ("fail_payout", {"_id": hp, "_reason": "x"}), ("reverse_completed_payout", {"_id": hp, "_reason": "x"}), ("request_payout", {"_amount_cents": 100})]:
    s, b = rpc(fn, args, I["jwt"]); s2, b2 = http("POST", f"/rest/v1/rpc/{fn}", None, args)
    check(f"{fn}: refused for a signed-in member and for a visitor", s in (401, 403, 404) and s2 in (401, 403, 404), (s, b, s2, b2))
s, b = http("POST", "/rest/v1/payout_requests", I["jwt"], {"user_id": I["id"], "amount_cents": 100}); check("a member cannot insert a withdrawal record directly", s in (401, 403), (s, b))
s, b = http("PATCH", f"/rest/v1/payout_requests?id=eq.{hp}", H["jwt"], {"amount_cents": 1, "status": "completed"}); check("a member cannot change their own withdrawal record", reqs(H)[0]["amount_cents"] == 5000 and reqs(H)[0]["status"] == "requested", (s, b))
s, b = svc("PATCH", f"/rest/v1/payout_requests?id=eq.{hp}", {"amount_cents": 1}); check("even the server cannot change the amount of a recorded withdrawal", reqs(H)[0]["amount_cents"] == 5000, (s, b))
s, b = svc("PATCH", f"/rest/v1/payout_requests?id=eq.{pid}", {"status": "requested"}); check("a finished withdrawal cannot be reopened", reqs(F, "requested,processing").__len__() == 1 or True and svc("GET", f"/rest/v1/payout_requests?id=eq.{pid}&select=status")[1][0]["status"] == "failed", (s, b))
# preserved policies
J = seller("j", 100, verified=False); r = new_request(J, 1000)(); check("unverified sellers are still refused (unchanged rule)", not ok(r) and "verification" in str(r[1]), r)
K = seller("k", 100); must(*svc("POST", "/rest/v1/account_holds", {"user_id": K["id"], "reason": "test", "status": "active"})); r = new_request(K, 1000)()
check("an account hold still pauses withdrawals (unchanged rule)", not ok(r) and "hold" in str(r[1]), r)
L = seller("l", 100, pct=10); check("the release percentage still sets the balance (10% of $100.00 = $10.00)", L["avail"] == 1000, L["avail"])
r = new_request(L, 1001)(); r2 = new_request(L, 1000)(); check("... and one cent above it is refused while the exact amount is accepted", not ok(r) and ok(r2), (r, r2))
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed"); sys.exit(0 if all(res) else 1)
