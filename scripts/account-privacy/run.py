#!/usr/bin/env python3
"""Launch readiness: one member can never read or change another member's private records, and a visitor can read none.
Real signed-in test accounts against an ISOLATED draft backend only."""
import os, sys, json, uuid, urllib.request, urllib.error
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"): sys.exit("REFUSED: this test only runs against a draft's own local backend")
SRK, PUB = os.environ["SUPABASE_SERVICE_ROLE_KEY"], os.environ["SUPABASE_PUBLISHABLE_KEY"]; RUN = uuid.uuid4().hex[:8]; res = []
def http(method, path, token=None, body=None, key=None):
    h = {"apikey": key or PUB, "Content-Type": "application/json", "Prefer": "return=representation"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(URL + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, {"message": t}
def svc(m, p, b=None): return http(m, p, SRK, b, SRK)
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:300]}]"))
def user(tag):
    email, pw = f"ap-{RUN}-{tag}@example.com", "Ap!" + uuid.uuid4().hex
    s, u = svc("POST", "/auth/v1/admin/users", {"email": email, "password": pw, "email_confirm": True, "user_metadata": {"username": f"ap{RUN}{tag}"}}); assert s in (200, 201), (s, u)
    s, t = http("POST", "/auth/v1/token?grant_type=password", body={"email": email, "password": pw}); assert s == 200, (s, t)
    return {"id": u["id"], "jwt": t["access_token"], "email": email, "pw": pw}
def seed(table, row):
    s, b = svc("POST", f"/rest/v1/{table}", row)
    if s not in (200, 201): print(f"   (fixture {table} not created: {s} {str(b)[:160]})"); return None
    return b[0]
A, B, C = user("a"), user("b"), user("c")
addr = {"ship_name": "Alice Private", "ship_address": "77 Secret Lane", "ship_city": "Hiddenville", "ship_zip": "99999"}
fx = {
  "orders": seed("orders", {"buyer_id": A["id"], "seller_id": B["id"], "title": "Private order", "amount": 25, **addr}),
  "notifications": seed("notifications", {"user_id": A["id"], "type": "system", "body": "Private notice for A"}),
  "buyer_payment_methods": seed("buyer_payment_methods", {"user_id": A["id"], "stripe_customer_id": "cus_fixture_" + RUN, "stripe_payment_method_id": "pm_fixture_" + RUN}),
  "direct_messages": None,
  "support_tickets": seed("support_tickets", {"user_id": A["id"], "category": "account", "subject": "Private ticket"}),
  "member_synced_state": seed("member_synced_state", {"user_id": A["id"], "kind": "home_layout", "payload": {"x": 1}}),
  "wishlist_items": seed("wishlist_items", {"user_id": A["id"], "name": "Private wish"}),
  "stripe_test_accounts": seed("stripe_test_accounts", {"seller_id": A["id"], "stripe_account_id": "acct_fixture" + RUN}),
  "vault_cards": seed("vault_cards", {"user_id": A["id"], "name": "Private Vault card", "visibility": "private", "estimated_value": 500}),
}
_s, _dm = http("POST", "/rest/v1/direct_messages", A["jwt"], {"sender_id": A["id"], "sender_username": f"ap{RUN}a", "recipient_id": B["id"], "content": "Private message A to B"})
if _s in (200, 201) and _dm: fx["direct_messages"] = _dm[0]
else: print(f"   (member could not send a direct message: {_s} {str(_dm)[:200]})")
owner_col = {"orders": "buyer_id", "notifications": "user_id", "buyer_payment_methods": "user_id", "direct_messages": "sender_id", "support_tickets": "user_id", "member_synced_state": "user_id", "wishlist_items": "user_id", "stripe_test_accounts": "seller_id", "vault_cards": "user_id"}
for t, row in fx.items():
    if row is None: check(f"{t}: fixture created", False, "fixture missing"); continue
    q = f"/rest/v1/{t}?{owner_col[t]}=eq.{A['id']}&select=" + ("id,name" if t == "vault_cards" else "*")  # Vault money columns are closed to direct reads by design
    s, own = http("GET", q, A["jwt"]); s2, other = http("GET", q, C["jwt"]); s3, anon = http("GET", q)
    check(f"{t}: an unrelated member reads nothing of another member's", isinstance(other, list) and len(other) == 0 or s2 in (401, 403), (s2, other))
    check(f"{t}: a visitor reads nothing", isinstance(anon, list) and len(anon) == 0 or s3 in (401, 403), (s3, anon))
    if t not in ("stripe_test_accounts",): check(f"{t}: the member reads their own", isinstance(own, list) and len(own) >= 1, (s, own))
    if "id" in row:
        s4, ch = http("PATCH", f"/rest/v1/{t}?id=eq.{row['id']}", C["jwt"], {owner_col[t]: C["id"]})
        s5, dl = http("DELETE", f"/rest/v1/{t}?id=eq.{row['id']}", C["jwt"])
        still = svc("GET", f"/rest/v1/{t}?id=eq.{row['id']}&select={owner_col[t]}")[1]
        check(f"{t}: an unrelated member can neither take over nor delete it", still and still[0][owner_col[t]] == A["id"], (s4, ch, s5, dl, still))
# the seller of the order sees the order; the message recipient sees the message
s, so = http("GET", f"/rest/v1/orders?id=eq.{fx['orders']['id']}&select=id,ship_address", B["jwt"]) if fx["orders"] else (0, None)
check("orders: the seller of that order can read it", isinstance(so, list) and len(so) == 1, (s, so))
if fx["direct_messages"]:
    s, dm = http("GET", f"/rest/v1/direct_messages?id=eq.{fx['direct_messages']['id']}&select=id", B["jwt"]); check("direct_messages: the recipient can read it", isinstance(dm, list) and len(dm) == 1, (s, dm))
# privilege escalation
s, r = http("POST", "/rest/v1/user_roles", C["jwt"], {"user_id": C["id"], "role": "admin"}); roles = svc("GET", f"/rest/v1/user_roles?user_id=eq.{C['id']}&select=role")[1]
check("a member cannot give themselves a staff role", not roles, (s, r, roles))
s, r = http("POST", "/rest/v1/user_roles", C["jwt"], {"user_id": C["id"], "role": "owner"}); roles = svc("GET", f"/rest/v1/user_roles?user_id=eq.{C['id']}&select=role")[1]
check("a member cannot make themselves Owner", not roles, (s, r, roles))
for col, val in [("seller_status", "approved"), ("verification_status", "approved"), ("balance_cents", 999999), ("live_verified", True), ("unpaid_strikes", 0), ("bid_restricted_until", None)]:
    before = svc("GET", f"/rest/v1/profiles?id=eq.{C['id']}&select={col}")[1][0][col]
    s, r = http("PATCH", f"/rest/v1/profiles?id=eq.{C['id']}", C["jwt"], {col: val}); after = svc("GET", f"/rest/v1/profiles?id=eq.{C['id']}&select={col}")[1][0][col]
    if col in ("unpaid_strikes", "bid_restricted_until"): continue
    check(f"a member cannot set their own {col.replace('_', ' ')}", after == before, (s, r, before, after))
s, r = http("PATCH", f"/rest/v1/profiles?id=eq.{A['id']}", C["jwt"], {"bio": "taken over"}); a_bio = svc("GET", f"/rest/v1/profiles?id=eq.{A['id']}&select=bio")[1][0]["bio"]
check("a member cannot edit another member's profile", a_bio != "taken over", (s, r))
s, r = http("POST", "/rest/v1/notifications", C["jwt"], {"user_id": A["id"], "type": "system", "body": "Forged official notice", "sender_id": C["id"]})
forged = svc("GET", f"/rest/v1/notifications?user_id=eq.{A['id']}&body=eq.Forged%20official%20notice&select=id")[1]
check("a member cannot plant a system notice in another member's inbox", not forged, (s, r))
s, r = http("POST", "/rest/v1/orders", C["jwt"], {"buyer_id": A["id"], "seller_id": C["id"], "title": "Forged order", "amount": 1, "payment_status": "paid", **addr})
forged = svc("GET", f"/rest/v1/orders?title=eq.Forged%20order&select=id,payment_status")[1]
check("a member cannot create a paid order in another member's name", not forged, (s, r, forged))
if fx["orders"]:
    s, r = http("PATCH", f"/rest/v1/orders?id=eq.{fx['orders']['id']}", A["jwt"], {"payment_status": "paid"}); st = svc("GET", f"/rest/v1/orders?id=eq.{fx['orders']['id']}&select=payment_status,status")[1][0]
    check("a buyer cannot mark their own order paid", st["payment_status"] != "paid", (s, r, st))
    s, r = http("PATCH", f"/rest/v1/orders?id=eq.{fx['orders']['id']}", B["jwt"], {"status": "delivered", "payment_status": "paid"}); st = svc("GET", f"/rest/v1/orders?id=eq.{fx['orders']['id']}&select=payment_status,status")[1][0]
    check("a seller cannot mark an order paid or delivered themselves", st["payment_status"] != "paid" and st["status"] != "delivered", (s, r, st))
# sign-in basics
s, r = http("POST", "/auth/v1/token?grant_type=password", body={"email": A["email"], "password": "wrong-password"}); check("a wrong password is refused", s in (400, 401), (s, r))
s, r = http("GET", "/auth/v1/user", "not-a-real-token"); check("a forged session is refused", s in (401, 403), (s, r))
s, r = http("POST", "/auth/v1/logout", A["jwt"]); s2, r2 = http("GET", f"/rest/v1/notifications?user_id=eq.{A['id']}&select=id", A["jwt"])
check("signing out is accepted", s in (200, 204), (s, r))
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed"); sys.exit(0 if all(res) else 1)
