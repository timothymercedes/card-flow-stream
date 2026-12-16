#!/usr/bin/env python3
"""Live updates and buyer addresses: what a seller's and an outsider's open page RECEIVES over the live-update connection
when an order changes, with address protection on. Real members, the same connection the browser uses. Draft backend."""
import sys, os, uuid, json, asyncio
sys.path.insert(0, os.path.dirname(__file__))
from common import *
import websockets
import datetime
PAID = {"payment_status": "paid", "paid_at": datetime.datetime.now(datetime.UTC).isoformat()}
ADDR = {"ship_name": "Private Buyer", "ship_address": "77 Secret Lane", "ship_city": "Hiddenville", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"}
WS = URL.replace("http", "ws", 1) + f"/realtime/v1/websocket?apikey={ANON}&vsn=1.0.0"
async def listen(member, order_id, got, ready):
    async with websockets.connect(WS) as ws:
        tok = member.h["Authorization"].split(" ", 1)[1]
        await ws.send(json.dumps({"topic": f"realtime:t-{uuid.uuid4().hex[:6]}", "event": "phx_join", "ref": "1", "payload": {"access_token": tok, "config": {"broadcast": {"self": False}, "presence": {"key": ""}, "postgres_changes": [{"event": "*", "schema": "public", "table": "orders", "filter": f"id=eq.{order_id}"}]}}}))
        try:
            while True:
                m = json.loads(await asyncio.wait_for(ws.recv(), 25))
                if m["event"] == "phx_reply": got.append(("reply", m["payload"]))
                if m["event"] == "system": got.append(("system", m["payload"])); ready.set()
                if m["event"] == "postgres_changes": got.append(("change", m["payload"]))
        except (asyncio.TimeoutError, asyncio.CancelledError): pass
async def main():
    run = uuid.uuid4().hex[:8]; seller = Member("ars", run, SELLER); buyer = Member("arb", run, ADDRESS); other = Member("aro", run)
    print("      protection:", svc("POST", "/rest/v1/rpc/order_address_lock_apply", {})[1], svc("POST", "/rest/v1/rpc/order_address_lock_state", {})[1])
    o = must(*svc("POST", "/rest/v1/orders", {"buyer_id": buyer.id, "seller_id": seller.id, "title": "Realtime fixture", "amount": 20, "status": "pending", "payment_status": "awaiting_payment", **ADDR}))[0]["id"]
    got = {"seller": [], "buyer": [], "other": []}; ev = {k: asyncio.Event() for k in got}
    tasks = [asyncio.create_task(listen(m, o, got[k], ev[k])) for k, m in (("seller", seller), ("buyer", buyer), ("other", other))]
    await asyncio.wait_for(asyncio.gather(*(e.wait() for e in ev.values())), 30); await asyncio.sleep(2)
    import datetime
    for step in ({"title": "Realtime fixture (edited)"}, PAID, {"ship_address": "78 Secret Lane"}, {"payment_status": "refunded", "refunded_at": datetime.datetime.now(datetime.UTC).isoformat(), "refunded_amount": 20}):
        s, b = svc("PATCH", f"/rest/v1/orders?id=eq.{o}", step); print("      step", list(step)[0], s); await asyncio.sleep(1.5)
    await asyncio.sleep(5); [t.cancel() for t in tasks]; await asyncio.gather(*tasks, return_exceptions=True)
    ch = {k: [p for kind, p in v if kind == "change"] for k, v in got.items()}; blob = {k: json.dumps(v) for k, v in ch.items()}
    for k in got: print(f"      {k}: {len(ch[k])} updates; system: {[p.get('message') for kind, p in got[k] if kind == 'system'][:2]}; sample: {blob[k][:260]}")
    leaks = lambda t: any(x in t for x in ("Secret Lane", "Hiddenville", "Private Buyer", "10007"))
    check("the seller's open page receives live order updates (the connection really delivers)", len(ch["seller"]) >= 1, got["seller"][:3])
    check("no live update to the seller carries the buyer's name, street, city or ZIP, at any stage: unpaid, paid, address corrected or refunded", not leaks(blob["seller"]), blob["seller"][:600])
    check("an unrelated member receives nothing about the order", ch["other"] == [], blob["other"][:300])
    check("no live update to the buyer's own page carries address columns either (their page reads its address through the protected step)", not leaks(blob["buyer"]), blob["buyer"][:600])
    s, x = seller.rpc("order_address_for", {"_order_id": o}) if False else (0, None)
    done()
asyncio.run(main())
