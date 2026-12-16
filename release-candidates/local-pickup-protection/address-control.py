"""Rehearsal of seller-controlled meeting address release, against an ISOLATED draft backend only.
Usage: ORDER=<paid pickup order id with a confirmed appointment> python3 address-control.py
Uses the draft's own service API (127.0.0.1:8001); refuses any other backend. Leaves the order without an appointment."""
import json, os, sys, urllib.request, datetime
BASE = os.environ.get("DRAFT_API", "http://127.0.0.1:8001")
assert BASE.startswith("http://127.0.0.1:"), "isolated draft backend only"
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; ORDER = os.environ["ORDER"]
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}
def call(path, body=None, method=None):
    req = urllib.request.Request(f"{BASE}/rest/v1/{path}", data=None if body is None else json.dumps(body).encode(), headers=H, method=method or ("POST" if body is not None else "GET"))
    try:
        with urllib.request.urlopen(req) as r: t = r.read().decode(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e: return {"__err": json.loads(e.read().decode() or "{}").get("message", str(e))}
rpc = lambda fn, **a: call(f"rpc/{fn}", a)
passed = failed = 0
def check(name, ok, detail=None):
    global passed, failed
    if ok: passed += 1; print("PASS", name)
    else: failed += 1; print("FAIL", name, detail)
o = call(f"orders?id=eq.{ORDER}&select=buyer_id,seller_id")[0]; B, S = o["buyer_id"], o["seller_id"]
stranger = call(f"profiles?id=not.in.({B},{S})&select=id&limit=1")[0]["id"]
addr = lambda u: rpc("pickup_meeting_address", _order_id=ORDER, _user=u)
setm = lambda u, m: rpc("pickup_address_access_set", _order_id=ORDER, _user=u, _mode=m)
events = lambda: call(f"order_pickup_events?order_id=eq.{ORDER}&kind=like.address_*&kind=neq.address_view&select=kind,details,appointment_id&order=id")
bad = lambda r: isinstance(r, dict) and "__err" in r

# Fresh appointment two days out, so nothing is live-checked and the automatic window is far away.
rpc("pickup_postpone_appointment", _order_id=ORDER, _user=S)
start = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=2)).isoformat()
p = rpc("pickup_propose_appointment", _order_id=ORDER, _user=S, _starts_at=start, _lat=None, _lng=None, _address=None)
ap = call(f"order_pickup_appointments?order_id=eq.{ORDER}&status=eq.proposed&select=id")
check("a new appointment is proposed", not bad(p) and len(ap) == 1, p)
r = rpc("pickup_answer_appointment", _appointment=ap[0]["id"], _user=B, _accept=True, _lat=None, _lng=None, _address=None)
check("the buyer confirms it", not bad(r) and r.get("confirmed") is True, r)
APPT = ap[0]["id"]; e0 = len(events())

check("hidden by default: buyer refused before any selfie", addr(B).get("reason") == "liveness_required", addr(B))
r = setm(S, "released"); check("seller cannot release before the buyer's selfie", bad(r) and "safety selfie" in r["__err"], r)
r = setm(B, "released"); check("the buyer cannot release the address", bad(r) and "only the seller" in r["__err"], r)
r = setm(stranger, "released"); check("a stranger cannot release the address", bad(r) and "order not found" in r["__err"], r)
check("a stranger cannot read the address", bad(addr(stranger)), None)
rpc("pickup_record_liveness", _order_id=ORDER, _user=S, _provider="rehearsal", _reference="seller-1")
r = setm(S, "released"); check("the seller's own selfie does not unlock release", bad(r), r)
call(f"order_pickup_events?appointment_id=eq.{APPT}&kind=eq.liveness", method="DELETE")  # permanent history: must be refused
check("selfie history cannot be removed", len(call(f"order_pickup_events?appointment_id=eq.{APPT}&kind=eq.liveness&select=id")) == 1)

# New appointment again so only the BUYER is live-checked.
rpc("pickup_postpone_appointment", _order_id=ORDER, _user=S)
rpc("pickup_propose_appointment", _order_id=ORDER, _user=S, _starts_at=start, _lat=None, _lng=None, _address=None)
ap = call(f"order_pickup_appointments?order_id=eq.{ORDER}&status=eq.proposed&select=id"); APPT = ap[0]["id"]
rpc("pickup_answer_appointment", _appointment=APPT, _user=B, _accept=True, _lat=None, _lng=None, _address=None)
rpc("pickup_record_liveness", _order_id=ORDER, _user=B, _provider="rehearsal", _reference="buyer-1")
check("buyer selfie alone does not show the address automatically", addr(B).get("reason") == "liveness_required", addr(B))
n0 = call(f"notifications?user_id=eq.{B}&select=id&order=created_at.desc&limit=1")
r = setm(S, "released"); check("seller releases right after the buyer's selfie (seller selfie not needed)", not bad(r) and r.get("changed") is True, r)
a = addr(B); check("buyer now sees the address, two days early", a.get("available") is True and a.get("address"), a)
ADDRESS = (a.get("address") or "~none~")
check("seller sees it too", addr(S).get("available") is True)
r = setm(S, "released"); check("repeating the same choice records nothing twice", r.get("changed") is False and len(events()) == e0 + 1, (r, len(events()) - e0))
r = setm(S, "disabled"); check("seller disables access", not bad(r) and r.get("changed") is True, r)
check("buyer is refused after disabling", addr(B).get("reason") == "seller_disabled" and "address" not in addr(B), addr(B))
rpc("pickup_record_liveness", _order_id=ORDER, _user=S, _provider="rehearsal", _reference="seller-2")
check("both selfies do not override the seller's disable", addr(B).get("reason") == "seller_disabled", addr(B))
r = setm(S, "automatic"); check("seller turns automatic release back on", not bad(r), r)
a = addr(B); check("automatic: both selfies but too early -> hidden until 10 minutes before", a.get("reason") == "too_early" and a.get("opens_at"), a)
if a.get("opens_at"):
    gap = datetime.datetime.fromisoformat(start) - datetime.datetime.fromisoformat(a["opens_at"].replace("Z", "+00:00"))
    check("the automatic window opens 10 minutes before the appointment", abs(gap.total_seconds() - 600) < 2, gap)
setm(S, "released")
notes = call(f"notifications?user_id=eq.{B}&select=body,link,created_at&order=created_at.desc&limit=6")
mine = [n for n in notes if "meeting address" in (n.get("body") or "") or "address release" in (n.get("body") or "")]
check("the buyer was notified of each change (4)", len(mine) >= 4, [n.get("body") for n in notes])
check("no notice contains the address", all(ADDRESS not in json.dumps(n) and ADDRESS.split(",")[0] not in json.dumps(n) for n in notes), None)
ev = events()[e0:]; kinds = [e["kind"] for e in ev]
check("every action is in the permanent history", kinds == ["address_released", "address_disabled", "address_automatic", "address_released"], kinds)
check("the history holds no address", ADDRESS.split(",")[0] not in json.dumps(ev))
rpc("pickup_postpone_appointment", _order_id=ORDER, _user=B)
check("postponing clears the seller's choice", call(f"order_pickup_address_access?order_id=eq.{ORDER}&select=mode") == [], None)
check("the reset is recorded", events()[-1]["kind"] == "address_reset", events()[-1])
check("address closed after postponing", addr(B).get("reason") == "no_appointment", addr(B))
r = setm(S, "released"); check("no release without a confirmed appointment", bad(r), r)
print(f"\n{passed} passed, {failed} failed"); sys.exit(1 if failed else 0)
