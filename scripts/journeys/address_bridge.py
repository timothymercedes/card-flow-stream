#!/usr/bin/env python3
"""The release bridge for buyer-address protection: off = today's behaviour (order screens published earlier keep
working), on = members cannot read address columns; only the Owner can switch it. Draft backend only."""
import sys, os, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
F = "launchReadiness.functions.ts"
def main():
    run = uuid.uuid4().hex[:8]; seller = Member("abs", run, SELLER); buyer = Member("abb", run, ADDRESS); owner = the_owner(run)
    o = must(*svc("POST", "/rest/v1/orders", {"buyer_id": buyer.id, "seller_id": seller.id, "title": "Bridge fixture", "amount": 20, "ship_name": "Test Buyer", "ship_address": "1 Test St", "ship_city": "Testville", "ship_zip": "10001"}))[0]["id"]
    old = lambda m: m.rest("GET", f"orders?id=eq.{o}&select=id,title,ship_name,ship_address,ship_city,ship_zip")   # how the screens published today read an order
    new = lambda m: m.rest("GET", f"orders?id=eq.{o}&select=id,title,ship_state,ship_country")
    try:
        r = app_call(buyer.id, [[F, "setAddressProtectionFn", {"on": False}], [F, "getAddressProtectionFn", {}]]); check("a member cannot switch the protection or read its state", all("err" in x for x in r), r)
        s, x = buyer.rpc("order_address_lock_release", {}); check("…nor call the database step directly", s >= 400, (s, x))
        r = app_call(owner.id, [[F, "setAddressProtectionFn", {"on": False}]])[0]; s, x = old(seller); s2, x2 = new(seller)
        check("off (the state right after acceptance): the order read used by today's published screens still works, so nothing breaks before publishing", (r.get("ok") or {}).get("on") is False and s == 200 and x and x[0]["ship_address"] == "1 Test St" and s2 == 200, (r, s, x))
        r = app_call(owner.id, [[F, "setAddressProtectionFn", {"on": True}]])[0]; check("switching on is refused without the Owner confirming the updated screens are published", (r.get("ok") or {}).get("ok") is False, r)
        r = app_call(owner.id, [[F, "setAddressProtectionFn", {"on": True, "confirm": "I have published the updated screens"}]] * 2); s, x = old(seller); s2, x2 = new(seller); s3, x3 = old(buyer)
        check("on: address columns can no longer be read from orders by seller or buyer, while the updated screens' read keeps working; pressing twice is harmless", all((y.get("ok") or {}).get("on") is True for y in r) and s >= 400 and s3 >= 400 and s2 == 200 and len(x2) == 1, (r, s, s2, s3))
        log = svc("GET", f"/rest/v1/admin_action_log?admin_id=eq.{owner.id}&action=like.orders.address_protection*&select=action&order=created_at.desc&limit=3")[1]; check("each switch is in the staff action history", len(log) >= 2 and log[0]["action"] == "orders.address_protection_on", log)
    finally:
        svc("POST", "/rest/v1/rpc/order_address_lock_apply", {}); print("      protection left ON in this draft:", svc("POST", "/rest/v1/rpc/order_address_lock_state", {})[1])
    done()
if __name__ == "__main__": main()
