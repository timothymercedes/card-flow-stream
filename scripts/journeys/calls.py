#!/usr/bin/env python3
"""Private calling rules through the same database steps the app calls, as real signed-in members. Draft backend only.
No audio or video is carried here: this checks who may call whom, ringing, answering, one call at a time, privacy and records."""
import sys, os, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def q(path): return svc("GET", "/rest/v1/" + path)[1]
def main():
    run = uuid.uuid4().hex[:8]; a = Member("ca", run, SELLER); b = Member("cb", run, SELLER); c = Member("cc", run, SELLER); u = Member("cu", run, ADDRESS); x = Member("cx", run, SELLER)
    for m in (a, b, c, x): must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{m.id}", {"verification_status": "approved"}))
    fol = lambda f, t: must(*svc("POST", "/rest/v1/follows", {"follower_id": f.id, "followee_id": t.id}))
    for p, r in ((a, b), (b, a), (a, c), (c, a), (u, b), (b, u)): fol(p, r)
    s, r = http("POST", URL + "/rest/v1/rpc/private_call_start", {"_kind": "voice", "_peer": b.id, "_group": None}, {"apikey": ANON, "Content-Type": "application/json"}); check("a signed-out visitor cannot start a call", s >= 400, (s, r))
    s, r = u.rpc("private_call_start", {"_kind": "voice", "_peer": b.id, "_group": None}); check("an unverified member cannot start a call", s >= 400 and "verified" in json.dumps(r), (s, r))
    s, r = a.rpc("private_call_start", {"_kind": "voice", "_peer": x.id, "_group": None}); check("a member cannot call someone who has not followed back or accepted their messages", s >= 400, (s, r))
    s, r = a.rpc("private_call_start", {"_kind": "voice", "_peer": u.id, "_group": None}); check("an unverified member cannot be called", s >= 400, (s, r))
    s, r = a.rpc("private_call_start", {"_kind": "voice", "_peer": b.id, "_group": None}); cid = r.get("call_id") if isinstance(r, dict) else None
    check("a verified member starts a voice call to a mutual follower: it rings", s < 300 and cid and b.id in r.get("invited", []), (s, r))
    call = q(f"private_calls?id=eq.{cid}&select=max_minutes,cooldown_minutes,max_participants,status")[0]; ring = q(f"private_call_participants?call_id=eq.{cid}&user_id=eq.{b.id}&select=status,ring_expires_at")[0]
    check("the call carries the Owner's limits: 10 minutes, 8 people, 4-hour cooldown, and it rings for a limited time", (call["max_minutes"], call["max_participants"], call["cooldown_minutes"]) == (10, 8, 240) and ring["status"] == "ringing" and ring["ring_expires_at"], (call, ring))
    s, r = a.rpc("private_call_start", {"_kind": "voice", "_peer": c.id, "_group": None}); check("a member already in a call cannot start another", s >= 400, (s, r))
    s, r = c.rpc("private_call_start", {"_kind": "voice", "_peer": a.id, "_group": None}); check("a member who is on a call cannot be rung by someone else", s >= 400, (s, r))
    s, r = c.rpc("private_call_answer", {"_call": cid, "_accept": True}); s2, r2 = c.rest("GET", f"private_calls?id=eq.{cid}&select=id"); s3, r3 = c.rest("GET", f"private_call_participants?call_id=eq.{cid}&select=user_id")
    check("someone who was not invited cannot answer the call or see it", s >= 400 and r2 == [] and r3 == [], (s, r, r2, r3))
    s, r = b.rpc("private_call_answer", {"_call": cid, "_accept": True}); st = q(f"private_calls?id=eq.{cid}&select=status,connected_at")[0]
    check("the person called answers and the call connects", s < 300 and st["connected_at"] is not None, (s, r, st))
    s, r = b.rest("PATCH", f"private_calls?id=eq.{cid}", {"max_minutes": 600}); s2, r2 = b.rest("DELETE", f"private_calls?id=eq.{cid}"); now = q(f"private_calls?id=eq.{cid}&select=max_minutes")
    check("a participant cannot lengthen the call or delete its record", now and now[0]["max_minutes"] == 10, (s, s2, now))
    s, r = a.rpc("private_call_leave", {"_call": cid}); s2, r2 = a.rpc("private_call_leave", {"_call": cid}); end = q(f"private_calls?id=eq.{cid}&select=status,ended_at")[0]
    check("hanging up ends the call for both; hanging up again changes nothing", s < 300 and end["status"] == "ended" and end["ended_at"], (s, r, s2, end))
    s, r = a.rpc("private_call_start", {"_kind": "voice", "_peer": b.id, "_group": None}); cool = q(f"private_call_cooldowns?user_id=eq.{a.id}&select=*"); print("      after a connected call:", s, str(r)[:140], "| cooldown rows:", len(cool))
    check("after a connected call the caller must wait out the cooldown before calling again", s >= 400 and "cooldown" in json.dumps(r).lower(), (s, r))
    ev = q(f"private_call_participants?call_id=eq.{cid}&select=user_id,status,joined_at"); s, r = a.rest("DELETE", f"private_call_participants?call_id=eq.{cid}"); ev2 = q(f"private_call_participants?call_id=eq.{cid}&select=user_id")
    check("the ended call and who took part stay on record; a member cannot erase them", len(ev) == 2 and len(ev2) == 2 and q(f"private_calls?id=eq.{cid}&select=id") != [], (ev, s))
    s, r = u.rpc("owner_set_private_call_settings", {"_settings": {"max_minutes": 999}}); check("a member cannot change the calling settings", s >= 400 and q("private_call_settings?select=max_minutes")[0]["max_minutes"] == 10, (s, r))
    done()
main()
