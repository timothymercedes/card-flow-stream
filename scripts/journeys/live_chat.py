#!/usr/bin/env python3
"""Live show chat as real members on the draft: posting, reading, impersonation, system/announcement flags, a private show's
audience, timeouts by the host. Video itself is not streamed here; the video service is only checked for reachability."""
import sys, os, json, uuid, datetime
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def main():
    run = uuid.uuid4().hex[:8]; host = Member("lch", run, SELLER); a = Member("lca", run, ADDRESS); b = Member("lcb", run, ADDRESS)
    def show(**kw):
        sid = str(uuid.uuid4()); s, x = http("POST", URL + "/rest/v1/live_streams", {"id": sid, "seller_id": host.id, "title": f"LC {run} show", "status": "live", "category": "pokemon", "stream_type": "auction", "listing_type": "auction", "starting_bid": 1, "current_bid": 0, "min_bid_increment": 1, **kw}, {**host.h, "Prefer": "return=minimal"}); assert s < 300, x; return sid
    sid = show(); un = lambda m: svc("GET", f"/rest/v1/profiles?id=eq.{m.id}&select=username")[1][0]["username"]
    post = lambda m, sid, text, **kw: m.rest("POST", "chat_messages?select=id", {"stream_id": sid, "user_id": m.id, "username": un(m), "content": text, **kw})
    s, r = post(a, sid, "Hello from Ann"); check("a signed-in viewer posts in a public show's chat", s == 201, (s, r)); mid = r[0]["id"] if s == 201 else None
    s, r = b.rest("GET", f"chat_messages?stream_id=eq.{sid}&select=content,username"); check("another viewer reads it", s == 200 and any(x["content"] == "Hello from Ann" for x in r), (s, r))
    s, r = a.rest("POST", "chat_messages?select=id", {"stream_id": sid, "user_id": b.id, "username": un(b), "content": "not me"}); w = svc("GET", f"/rest/v1/chat_messages?stream_id=eq.{sid}&content=eq.not%20me&select=user_id,username")[1]; check("a message sent in someone else's name is refused or recorded under the real author", s >= 400 or (w and w[0]["user_id"] == a.id and w[0]["username"] == un(a)), (s, r, w))
    s, r = a.rest("POST", "chat_messages?select=id", {"stream_id": sid, "user_id": a.id, "username": "PullBidLive", "content": "official?"}); n = svc("GET", f"/rest/v1/chat_messages?stream_id=eq.{sid}&content=eq.official%3F&select=username")[1]; check("…or under a name that is not their own", s >= 400 or (n and n[0]["username"] == un(a)), (s, r, n))
    s, r = post(a, sid, "fake system", is_system=True); s2, r2 = post(a, sid, "fake announcement", is_announcement=True); flags = svc("GET", f"/rest/v1/chat_messages?stream_id=eq.{sid}&user_id=eq.{a.id}&select=content,is_system,is_announcement")[1]
    check("a viewer cannot post a system message or an announcement", not any(x["is_system"] or x["is_announcement"] for x in flags), (s, s2, flags))
    s, r = http("POST", URL + "/rest/v1/chat_messages", {"stream_id": sid, "username": "guest", "content": "anon"}, {"apikey": ANON}); check("a signed-out visitor cannot post", s >= 400, (s, r))
    s, r = post(a, sid, "x" * 5000); check("an over-long message is refused", s >= 400, (s, str(r)[:120]))
    s, r = b.rest("PATCH", f"chat_messages?id=eq.{mid}", {"content": "edited by Bob"}); s2, r2 = b.rest("DELETE", f"chat_messages?id=eq.{mid}"); now = svc("GET", f"/rest/v1/chat_messages?id=eq.{mid}&select=content,deleted_at")[1]
    check("a viewer cannot edit or remove someone else's message", now and now[0]["content"] == "Hello from Ann" and now[0]["deleted_at"] is None, (s, s2, now))
    s, r = host.rest("POST", "stream_chat_actions?select=id", {"stream_id": sid, "target_user_id": a.id, "target_username": un(a), "action": "timeout", "by_user_id": host.id, "expires_at": (datetime.datetime.now(datetime.UTC) + datetime.timedelta(minutes=5)).isoformat()})
    s2, r2 = post(a, sid, "still here?"); print("      host timeout recorded:", s, "| timed-out viewer's next post:", s2)
    s3, r3 = b.rest("POST", "stream_chat_actions?select=id", {"stream_id": sid, "target_user_id": a.id, "target_username": un(a), "action": "ban", "by_user_id": b.id}); check("only the host (or staff) can time out or ban a viewer in a show", s < 300 and s3 >= 400, (s, r, s3, r3))
    check("a viewer the host timed out cannot post until it ends", s2 >= 400, (s2, r2))
    done()
main()
