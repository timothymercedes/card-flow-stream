#!/usr/bin/env python3
"""Remaining notice steps repaired by the same edit (trade, trade issue, wishlist trade match, payout review alert,
unpaid-win restriction, missing sale-evidence alert). Trusted-server calls against an ISOLATED draft backend only."""
import os, sys, json, uuid, urllib.request, urllib.error, datetime
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"): sys.exit("REFUSED: this test only runs against a draft's own local backend")
SRK = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; RUN = uuid.uuid4().hex[:8]; results = []
def svc(method, path, body=None, prefer="return=representation"):
    h = {"apikey": SRK, "Authorization": "Bearer " + SRK, "Content-Type": "application/json", "Prefer": prefer}
    req = urllib.request.Request(URL + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, {"message": t}
def check(name, ok, got=None):
    results.append((name, bool(ok))); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {got}]"))
def user(tag, roles=()):
    s, u = svc("POST", "/auth/v1/admin/users", {"email": f"ln-{RUN}-{tag}@example.com", "password": "Ln!" + uuid.uuid4().hex, "email_confirm": True, "user_metadata": {"username": f"ln{RUN}{tag}"}})
    assert s in (200, 201), (s, u)
    for r in roles: assert svc("POST", "/rest/v1/user_roles", {"user_id": u["id"], "role": r})[0] in (200, 201)
    return u["id"]
def n(uid, typ, like):
    rows = svc("GET", f"/rest/v1/notifications?user_id=eq.{uid}&type=eq.{typ}&select=body")[1] or []
    return sum(1 for r in rows if like in r["body"])
def ins(table, row):
    s, b = svc("POST", f"/rest/v1/{table}", row); assert s in (200, 201), (table, s, b); return b[0]
def upd(table, id_, patch, col="id"):
    s, b = svc("PATCH", f"/rest/v1/{table}?{col}=eq.{id_}", patch); return s, b
def rpc(fn, args=None): return svc("POST", f"/rest/v1/rpc/{fn}", args or {})

own = (svc("GET", "/rest/v1/user_roles?role=eq.owner&select=user_id")[1] or [{}])[0].get("user_id") or user("own", ["owner"])
adm, a, b, c = user("adm", ["admin"]), user("a"), user("b"), user("c")
base_own = {k: n(own, t, k) for t, k in [("system", "PB Trade issue needs review"), ("admin_note", "withdrawal needs review"), ("admin_note", "missing photo or video evidence")]}

# 1. trade notices
t = ins("trades", {"from_user": a, "to_user": b, "status": "pending"})["id"]
s, r = upd("trades", t, {"status": "accepted"})
check("a trade can be accepted (the notice does not block it)", s == 200 and r and r[0]["status"] == "accepted", (s, r))
check("trade accepted: both members are told", n(a, "system", "trade was accepted") == 1 and n(b, "system", "trade was accepted") == 1)
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
upd("trades", t, {"from_shipped_at": now})
check("partner shipped: the other member is told, the shipper is not", n(b, "system", "partner shipped") == 1 and n(a, "system", "partner shipped") == 0)
upd("trades", t, {"to_shipped_at": now, "status": "shipped"})
check("both shipped: both members are told", n(a, "system", "Both sides of your trade have shipped") == 1 and n(b, "system", "Both sides of your trade have shipped") == 1)
upd("trades", t, {"from_received_at": now})
check("receipt confirmed: the partner is told", n(b, "system", "confirmed they received") == 1)
upd("trades", t, {"to_received_at": now, "status": "completed"})
check("trade complete: both members are told", n(a, "system", "Trade complete") == 1 and n(b, "system", "Trade complete") == 1)
# 2. trade issues
iss = ins("trade_issues", {"trade_id": t, "reporter_id": a, "body": "The card arrived damaged in the mail."})["id"]
check("trade issue reported: both members are told", n(a, "system", "issue was reported") == 1 and n(b, "system", "issue was reported") == 1)
check("trade issue reported: Owner and administrator are told", n(own, "system", "PB Trade issue needs review") == base_own["PB Trade issue needs review"] + 1 and n(adm, "system", "PB Trade issue needs review") == 1)
check("trade issue reported: an unrelated member is not told", n(c, "system", "trade") == 0)
upd("trade_issues", iss, {"resolved_at": now, "resolution_note": "Resolved in test"})
check("trade issue resolved: both members are told once", n(a, "system", "issue on your trade was resolved") == 1 and n(b, "system", "issue on your trade was resolved") == 1)
t2 = ins("trades", {"from_user": a, "to_user": b, "status": "pending"})["id"]; upd("trades", t2, {"status": "cancelled"})
check("trade cancelled: both members are told", n(a, "system", "trade was cancelled") == 1 and n(b, "system", "trade was cancelled") == 1)
# 3. wishlist trade match
ins("wishlist_items", {"user_id": c, "name": "Charizard", "notify_trade": True}); ins("wishlist_items", {"user_id": a, "name": "Charizard", "notify_trade": True})
v = ins("vault_cards", {"user_id": a, "name": "Charizard Holo 1999"})["id"]
check("adding a Vault card tells nobody", n(c, "listing", "wishlist card") == 0)
s, r = upd("vault_cards", v, {"accept_trades": True})
check("marking a Vault card for trade succeeds", s == 200 and r and r[0]["accept_trades"] is True, (s, r))
check("the member who wants that card is told", n(c, "listing", 'wishlist card "Charizard"') == 1)
check("the card owner is not told about their own card", n(a, "listing", "wishlist card") == 0)
upd("vault_cards", v, {"name": "Charizard Holo 1999 (edited)"})
check("editing the card afterwards does not tell them again", n(c, "listing", "wishlist card") == 1)
# 4. payout review alert
s, r = rpc("notify_payout_reviewers", {"_body": "A withdrawal needs review (test).", "_link": "/admin"})
check("payout review alert runs", s in (200, 204), (s, r))
check("payout review alert reaches the Owner and the administrator", n(own, "admin_note", "withdrawal needs review") == base_own["withdrawal needs review"] + 1 and n(adm, "admin_note", "withdrawal needs review") == 1)
check("payout review alert reaches no ordinary member", all(n(u, "admin_note", "withdrawal") == 0 for u in (a, b, c)))
# 5. unpaid-win restriction
res = None
for _ in range(9): s, res = rpc("record_unpaid_auction_win", {"_buyer_id": b})
p = svc("GET", f"/rest/v1/profiles?id=eq.{b}&select=bid_restricted_until,unpaid_strikes")[1][0]
check("nine unpaid wins: counted, no restriction", res and res.get("strikes") == 9 and res.get("restricted") is False and p["bid_restricted_until"] is None, (res, p))
addr = {"ship_name": "T", "ship_address": "1 Test St", "ship_city": "Testville", "ship_zip": "12345"}
made = True
for k in range(10):
    s1, st = svc("POST", "/rest/v1/live_streams", {"seller_id": a, "title": f"Test show {k}", "status": "ended"})
    if s1 not in (200, 201): made = False; print("   live_streams insert:", s1, st); break
    s2, o = svc("POST", "/rest/v1/orders", {"buyer_id": b, "seller_id": a, "title": f"Test win {k}", "amount": 5, "stream_id": st[0]["id"], "payment_status": "failed", **addr})
    if s2 not in (200, 201): made = False; print("   orders insert:", s2, o); break
if made:
    s, res = rpc("record_unpaid_auction_win", {"_buyer_id": b})
    p = svc("GET", f"/rest/v1/profiles?id=eq.{b}&select=bid_restricted_until")[1][0]
    check("tenth unpaid win across ten shows: bidding is restricted", res and res.get("restricted") is True and p["bid_restricted_until"] is not None, (s, res, p))
    check("the member is told once and placed in the review list", n(b, "warning", "on hold due to repeated unpaid") == 1 and len(svc("GET", f"/rest/v1/buyer_review_queue?buyer_id=eq.{b}&select=buyer_id")[1]) == 1)
else: check("unpaid-win restriction fixtures could be created", False, "see above")
# 6. missing sale-evidence alert
cfg = svc("GET", "/rest/v1/live_sale_evidence_config?select=*")[1]
since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=1)).isoformat()
if cfg: s, r = svc("PATCH", "/rest/v1/live_sale_evidence_config?missing_sweep_from=not.is.null", {"missing_sweep_from": since}); s2, r2 = svc("PATCH", "/rest/v1/live_sale_evidence_config?missing_sweep_from=is.null", {"missing_sweep_from": since})
else: s, r = svc("POST", "/rest/v1/live_sale_evidence_config", {"missing_sweep_from": since})
s1, st = svc("POST", "/rest/v1/live_streams", {"seller_id": a, "title": "Evidence test show", "status": "ended"})
old = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=1)).isoformat()
s2, o = svc("POST", "/rest/v1/orders", {"buyer_id": c, "seller_id": a, "title": "Evidence test sale", "amount": 5, "stream_id": st[0]["id"] if s1 in (200, 201) else None, "created_at": old, **addr})
if s1 in (200, 201) and s2 in (200, 201):
    s, cnt = rpc("live_evidence_sweep_missing")
    ev = svc("GET", f"/rest/v1/live_sale_evidence_orders?order_id=eq.{o[0]['id']}&select=photo_status,video_status,staff_notified_at")[1]
    check("a live sale with no evidence is marked missing by the sweep", s == 200 and isinstance(cnt, int) and cnt >= 1 and ev and "missing" in (ev[0]["photo_status"], ev[0]["video_status"]), (s, cnt, ev))
    check("the Owner and the administrator are alerted", n(own, "admin_note", "missing photo or video evidence") == base_own["missing photo or video evidence"] + 1 and n(adm, "admin_note", "missing photo or video evidence") == 1)
    s, cnt2 = rpc("live_evidence_sweep_missing")
    check("a second sweep does not alert again", cnt2 == 0 and n(adm, "admin_note", "missing photo or video evidence") == 1, cnt2)
else: check("evidence fixtures could be created", False, (s1, st, s2, o))
ok = sum(1 for _, k in results if k); print(f"\n{ok} passed, {len(results) - ok} failed")
sys.exit(0 if ok == len(results) else 1)
