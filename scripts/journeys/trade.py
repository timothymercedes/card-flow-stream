#!/usr/bin/env python3
"""PB Trade / Vault journey through the same database functions the app calls, as real signed-in members:
two-sided consent, card locking, shipping, receipt, completion, privacy and Vault ownership. Draft backend only; no money moves."""
import sys, os, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def card(m, name, tradeable=True, visibility="public"):
    s, b = m.rest("POST", "vault_cards?select=id", {"user_id": m.id, "name": name, "visibility": visibility, "accept_trades": tradeable, "estimated_value": 40, "purchase_price": 12})
    if s != 201: s, b = m.rest("POST", "vault_cards?select=id", {"user_id": m.id, "name": name, "visibility": visibility, "accept_trades": tradeable})
    return must(s, b)[0]["id"]
def T(i): return svc("GET", f"/rest/v1/trades?id=eq.{i}&select=*")[1][0]
def owner(c): return svc("GET", f"/rest/v1/vault_cards?id=eq.{c}&select=user_id,is_sold,status")[1][0]
def main():
    run = uuid.uuid4().hex[:8]; a = Member("ann", run, ADDRESS); b = Member("bob", run, ADDRESS); c = Member("cy", run, ADDRESS)
    a1 = card(a, f"JR {run} A1"); a2 = card(a, f"JR {run} A2"); b1 = card(b, f"JR {run} B1"); bp = card(b, f"JR {run} B private", False, "private"); c1 = card(c, f"JR {run} C1")
    new = lambda m, to, mine, theirs, **k: m.rpc("trade_create", {"p_to": to, "p_from_cards": mine, "p_to_cards": theirs, "p_cash": k.get("cash", 0), "p_direction": k.get("direction", "none"), "p_message": k.get("msg", "Trade?"), "p_parent": k.get("parent")})
    s, r = new(a, b.id, [c1], [b1]); check("a member cannot offer a card they do not own", s >= 400, (s, r))
    s, r = new(a, b.id, [a1], [bp]); check("a member cannot ask for a card its owner keeps private / not for trade", s >= 400, (s, r))
    s, r = new(a, a.id, [a1], [a2]); check("a member cannot trade with themselves", s >= 400, (s, r))
    s, r = new(a, b.id, [a1], [b1]); check("a card in a Vault its owner has not opened to others cannot be asked for", s >= 400, (s, r))
    for m in (b, c):
        s, r = m.rest("POST", "vault_settings?on_conflict=user_id", {"user_id": m.id, "visibility": "public"})
        if s >= 400: s, r = m.rest("PATCH", f"vault_settings?user_id=eq.{m.id}", {"visibility": "public"})
    check("Bob opens his Vault to the public himself", s < 300, (s, r))
    s, t = new(a, b.id, [a1], [b1]); check("Ann offers her card for Bob's card", s == 200 and t, (s, t)); t = t if isinstance(t, str) else (t or {}).get("id")
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "accept"}); check("the member who made the offer cannot accept it for the other side", s >= 400, (s, r))
    s, r = c.rpc("trade_action", {"p_trade": t, "p_action": "accept"}); check("an outsider cannot act on the trade", s >= 400, (s, r))
    s, r = c.rest("GET", f"trades?id=eq.{t}&select=id"); s2, r2 = c.rest("GET", f"trade_items?trade_id=eq.{t}&select=id"); check("…or read it", r == [] and r2 == [], (r, r2))
    s, r = b.rest("PATCH", f"trades?id=eq.{t}", {"status": "completed"}); check("a trader cannot rewrite the trade's state directly", T(t)["status"] == "pending", (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "accept"}); check("Bob accepts", s == 200 and T(t)["status"] == "accepted", (s, r))
    check("accepting moved nothing: both items are still with their owners", owner(a1)["user_id"] == a.id and owner(b1)["user_id"] == b.id and not owner(a1)["is_sold"], None)
    s, r = new(a, c.id, [a1], [c1]); check("a card committed to an accepted trade cannot be offered in a second trade", s >= 400, (s, r))
    s, r = a.rest("DELETE", f"vault_cards?id=eq.{a1}"); check("…and cannot be removed from the Vault while committed", owner(a1)["user_id"] == a.id, (s, r))
    s, r = a.rest("POST", "listings", {"seller_id": a.id, "title": "sneaky", "price": 5, "listing_type": "buy_now", "vault_card_id": a1}); check("…or put up for sale", s >= 400, (s, r))
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "receive"}); check("receipt cannot be confirmed before the other side ships", s >= 400, (s, r))
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "ship", "p_carrier": "USPS", "p_tracking": ""}); check("shipping needs a carrier and tracking number", s >= 400, (s, r))
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "ship", "p_carrier": "USPS", "p_tracking": "9400100000000000000001"}); check("Ann ships with tracking", s == 200, (s, r))
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "cancel"}); check("a trade cannot be cancelled after a side has shipped", s >= 400 and T(t)["status"] != "cancelled", (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "ship", "p_carrier": "UPS", "p_tracking": "1Z999AA10123456784"}); check("Bob ships; the trade shows shipped", s == 200 and T(t)["status"] == "shipped", (s, T(t)["status"]))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "issue", "p_body": "Card arrived with a creased corner."}); check("Bob reports a problem", s == 200, (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "receive"}); s2, r2 = a.rpc("trade_action", {"p_trade": t, "p_action": "receive"})
    check("with a problem open the trade does not complete, even after both confirm receipt", T(t)["status"] != "completed", T(t)["status"])
    iss = svc("GET", f"/rest/v1/trade_issues?trade_id=eq.{t}&select=id")[1][0]["id"]
    s, r = a.rpc("trade_action", {"p_trade": t, "p_action": "resolve_issue", "p_issue": iss}); check("only the member who reported the problem can close it", s >= 400, (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "resolve_issue", "p_issue": iss}); check("Bob closes it and the trade completes", s == 200 and T(t)["status"] == "completed", (s, r, T(t)["status"]))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "receive"}); check("confirming again changes nothing", T(t)["status"] == "completed", (s, r))
    # ownership: nothing moved before completion (checked above while locked); now both items moved, once
    X = lambda q: svc("GET", f"/rest/v1/vault_trade_transfers?{q}")[1]
    tr = X(f"trade_id=eq.{t}&select=*"); bysrc = {x["source_card_id"]: x for x in tr}
    check("completion moved exactly the two traded items, each to the other member", len(tr) == 2 and bysrc[a1]["to_owner"] == b.id and bysrc[b1]["to_owner"] == a.id and bysrc[a1]["from_owner"] == a.id and bysrc[b1]["from_owner"] == b.id, tr)
    na = svc("GET", f"/rest/v1/vault_cards?id=eq.{bysrc[b1]['new_card_id']}&select=*")[1][0]; nb = svc("GET", f"/rest/v1/vault_cards?id=eq.{bysrc[a1]['new_card_id']}&select=*")[1][0]
    check("Ann now holds Bob's item and Bob holds Ann's, as available items in their own Vaults", na["user_id"] == a.id and nb["user_id"] == b.id and na["status"] == "available" and nb["status"] == "available" and na["name"].endswith("B1") and nb["name"].endswith("A1"), (na["user_id"], nb["user_id"]))
    check("the received items start private and carry no purchase price, private value or certificate from the previous owner", all(x["visibility"] == "private" and x["purchase_price"] is None and not x["grading_cert"] and float(x["estimated_value"] or 0) == 0 and x["custom_price"] is None and x["purchased_from"] == "PB Trade" for x in (na, nb)), (na["purchase_price"], nb["estimated_value"]))
    oa = owner(a1); ob = owner(b1); check("the originals stay in their first owners' history as closed records", oa["user_id"] == a.id and ob["user_id"] == b.id and oa["is_sold"] and ob["is_sold"], (oa, ob))
    s, r = a.rest("GET", f"vault_cards?user_id=eq.{a.id}&is_sold=eq.false&select=id"); ids = [x["id"] for x in r]; check("Ann's active Vault shows the item she received and no longer the one she traded away", na["id"] in ids and a1 not in ids, ids)
    s, r = a.rest("PATCH", f"vault_cards?id=eq.{a1}", {"name": "rewritten", "is_sold": False, "status": "available"}); check("the previous owner cannot reopen or rewrite the traded original", owner(a1)["is_sold"] and svc("GET", f"/rest/v1/vault_cards?id=eq.{a1}&select=name")[1][0]["name"].endswith("A1"), (s, r))
    s, r = a.rest("PATCH", f"vault_cards?id=eq.{nb['id']}", {"name": "mine now"}); check("the previous owner cannot touch the item once it is the other member's", svc("GET", f"/rest/v1/vault_cards?id=eq.{nb['id']}&select=name")[1][0]["name"].endswith("A1"), (s, r))
    s, r = a.rest("PATCH", f"vault_cards?id=eq.{na['id']}&select=id", {"visibility": "public"}); check("the new owner controls the received item (can make it public)", s < 300 and svc("GET", f"/rest/v1/vault_cards?id=eq.{na['id']}&select=visibility")[1][0]["visibility"] == "public", (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t, "p_action": "receive"}); s2, r2 = a.rpc("trade_action", {"p_trade": t, "p_action": "receive"}); check("repeating the confirmation moves nothing a second time", len(X(f"trade_id=eq.{t}&select=id")) == 2, (s, s2))
    s, r = a.rpc("trade_transfer_ownership", {"p_trade": t}); check("a member cannot run the transfer step themselves", s >= 400, (s, r))
    s, r = svc("POST", "/rest/v1/rpc/trade_transfer_ownership", {"p_trade": t}); check("even a server replay of the transfer step moves nothing", r == 0 and len(X(f"trade_id=eq.{t}&select=id")) == 2, (s, r))
    s, r = a.rest("GET", f"vault_trade_transfers?trade_id=eq.{t}&select=id"); s2, r2 = c.rest("GET", f"vault_trade_transfers?trade_id=eq.{t}&select=id"); check("the two traders can read the transfer record; an outsider cannot", len(r) == 2 and r2 == [], (r, r2))
    s, r = a.rest("POST", "vault_trade_transfers", {"trade_id": t, "trade_item_id": str(uuid.uuid4()), "source_card_id": a2, "new_card_id": str(uuid.uuid4()), "from_owner": b.id, "to_owner": a.id}); check("a member cannot write a transfer record", s >= 400, (s, r))
    s, r = svc("PATCH", f"/rest/v1/vault_trade_transfers?trade_id=eq.{t}", {"to_owner": c.id}); s2, r2 = svc("DELETE", f"/rest/v1/vault_trade_transfers?trade_id=eq.{t}"); check("the transfer record cannot be edited or removed, even by the server", s >= 400 and s2 >= 400 and len(X(f"trade_id=eq.{t}&select=id")) == 2, (s, s2))
    s, r = svc("PATCH", f"/rest/v1/trades?id=eq.{t}", {"status": "cancelled"}); s2, r2 = svc("DELETE", f"/rest/v1/trade_items?trade_id=eq.{t}"); s3, r3 = svc("DELETE", f"/rest/v1/trades?id=eq.{t}"); check("a completed trade and its items cannot be reopened, edited or deleted, even by the server", s >= 400 and s2 >= 400 and s3 >= 400 and T(t)["status"] == "completed", (s, s2, s3))
    orig = svc("GET", f"/rest/v1/trade_items?trade_id=eq.{t}&select=owner_id,vault_card_id")[1]; check("the trade still records who originally owned each item", {x["vault_card_id"]: x["owner_id"] for x in orig} == {a1: a.id, b1: b.id}, orig)
    locks = svc("GET", f"/rest/v1/trade_card_locks?trade_id=eq.{t}&select=vault_card_id")[1]; check("the cards are released from the trade once it completes", locks == [], locks)
    told = lambda m: [x["type"] for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{m.id}&select=type,body")[1]]
    check("both traders were told about the trade's progress", len(told(a)) >= 1 and len(told(b)) >= 1, (told(a), told(b)))
    # second trade: decline/cancel path and counter-offer
    b2 = card(b, f"JR {run} B2", True, "public"); s, t2 = new(a, b.id, [a2], [b2]); t2 = t2 if isinstance(t2, str) else (t2 or {}).get("id")
    s, r = b.rpc("trade_action", {"p_trade": t2, "p_action": "cancel"}); check("the recipient can turn an offer down; nothing is held afterwards", s == 200 and T(t2)["status"] == "cancelled" and svc("GET", f"/rest/v1/trade_card_locks?trade_id=eq.{t2}&select=vault_card_id")[1] == [], (s, r))
    s, r = b.rpc("trade_action", {"p_trade": t2, "p_action": "accept"}); check("a cancelled offer cannot be accepted later", s >= 400, (s, r))
    # cancellation after acceptance: ownership untouched
    s, t3 = new(a, b.id, [a2], [b2]); t3 = t3 if isinstance(t3, str) else (t3 or {}).get("id")
    b.rpc("trade_action", {"p_trade": t3, "p_action": "accept"})
    check("accepting a trade moves nothing", owner(a2)["user_id"] == a.id and owner(b2)["user_id"] == b.id and X(f"trade_id=eq.{t3}&select=id") == [], None)
    s, r = a.rest("POST", "auction_queue", {"stream_id": str(uuid.uuid4()), "vault_card_id": a2, "seller_id": a.id, "title": "x"}); q = svc("GET", f"/rest/v1/auction_queue?vault_card_id=eq.{a2}&select=id")[1]; check("a reserved item cannot be queued for a live show", q == [], (s, r))
    s, r = a.rest("PATCH", f"vault_cards?id=eq.{a2}", {"accept_offers": True}); check("…or opened to offers", s >= 400, (s, r))
    s, r = a.rpc("trade_action", {"p_trade": t3, "p_action": "cancel"}); check("cancelling an accepted trade leaves both items with their original owners, free again", s == 200 and owner(a2)["user_id"] == a.id and owner(b2)["user_id"] == b.id and not owner(a2)["is_sold"] and X(f"trade_id=eq.{t3}&select=id") == [] and svc("GET", f"/rest/v1/trade_card_locks?trade_id=eq.{t3}&select=vault_card_id")[1] == [], (s, r))
    # dispute: no transfer while a problem is open; staff cancellation keeps ownership
    s, t4 = new(a, b.id, [a2], [b2]); t4 = t4 if isinstance(t4, str) else (t4 or {}).get("id"); b.rpc("trade_action", {"p_trade": t4, "p_action": "accept"})
    a.rpc("trade_action", {"p_trade": t4, "p_action": "ship", "p_carrier": "USPS", "p_tracking": "9400100000000000000002"}); b.rpc("trade_action", {"p_trade": t4, "p_action": "ship", "p_carrier": "UPS", "p_tracking": "1Z999AA10123456785"})
    check("shipping moves nothing", owner(a2)["user_id"] == a.id and X(f"trade_id=eq.{t4}&select=id") == [], None)
    a.rpc("trade_action", {"p_trade": t4, "p_action": "issue", "p_body": "Wrong card in the envelope."}); a.rpc("trade_action", {"p_trade": t4, "p_action": "receive"}); b.rpc("trade_action", {"p_trade": t4, "p_action": "receive"})
    check("with a problem open nothing moves, even after both confirm", T(t4)["status"] != "completed" and X(f"trade_id=eq.{t4}&select=id") == [] and not owner(a2)["is_sold"], T(t4)["status"])
    s, r = svc("POST", "/rest/v1/rpc/trade_transfer_ownership", {"p_trade": t4}); check("the transfer step refuses a trade that is not completed", s >= 400 and X(f"trade_id=eq.{t4}&select=id") == [], (s, r))
    # simultaneous confirmations: a fresh trade completed by both sides at the same instant
    import threading
    a3 = card(a, f"JR {run} A3"); b3 = card(b, f"JR {run} B3", True, "public"); s, t5 = new(a, b.id, [a3], [b3]); t5 = t5 if isinstance(t5, str) else (t5 or {}).get("id"); b.rpc("trade_action", {"p_trade": t5, "p_action": "accept"})
    a.rpc("trade_action", {"p_trade": t5, "p_action": "ship", "p_carrier": "USPS", "p_tracking": "9400100000000000000003"}); b.rpc("trade_action", {"p_trade": t5, "p_action": "ship", "p_carrier": "UPS", "p_tracking": "1Z999AA10123456786"})
    th = [threading.Thread(target=lambda m=m: m.rpc("trade_action", {"p_trade": t5, "p_action": "receive"})) for m in (a, b, a, b, a, b)]; [x.start() for x in th]; [x.join() for x in th]
    tr5 = X(f"trade_id=eq.{t5}&select=source_card_id,to_owner"); copies = svc("GET", f"/rest/v1/vault_cards?name=in.(%22JR%20{run}%20A3%22,%22JR%20{run}%20B3%22)&is_sold=eq.false&select=user_id,name")[1]
    check("six confirmations sent at once complete the trade and move each item exactly once", T(t5)["status"] == "completed" and len(tr5) == 2 and len(copies) == 2 and {x["name"][-2:]: x["user_id"] for x in copies} == {"A3": b.id, "B3": a.id}, (tr5, copies))
    # rollback: if an item is no longer with its owner at completion, nothing moves and the trade does not complete
    a4 = card(a, f"JR {run} A4"); b4 = card(b, f"JR {run} B4", True, "public"); s, t6 = new(a, b.id, [a4], [b4]); t6 = t6 if isinstance(t6, str) else (t6 or {}).get("id"); b.rpc("trade_action", {"p_trade": t6, "p_action": "accept"})
    a.rpc("trade_action", {"p_trade": t6, "p_action": "ship", "p_carrier": "USPS", "p_tracking": "9400100000000000000004"}); b.rpc("trade_action", {"p_trade": t6, "p_action": "ship", "p_carrier": "UPS", "p_tracking": "1Z999AA10123456787"})
    svc("DELETE", f"/rest/v1/trade_card_locks?vault_card_id=eq.{b4}")   # simulate a lost reservation on one side
    a.rpc("trade_action", {"p_trade": t6, "p_action": "receive"}); s, r = b.rpc("trade_action", {"p_trade": t6, "p_action": "receive"})
    check("if one item fails its ownership check, the whole completion is undone: no item moves and the trade stays open", s >= 400 and T(t6)["status"] != "completed" and X(f"trade_id=eq.{t6}&select=id") == [] and not owner(a4)["is_sold"] and not owner(b4)["is_sold"], (s, r, T(t6)["status"]))
    # privacy: no partner values in what a trader can read
    s, items = b.rest("GET", f"trade_items?trade_id=eq.{t}&select=*"); leak = [k for i in items for k in i if any(w in k for w in ("value", "price", "cost"))]
    s, av = b.rest("GET", f"vault_cards?id=eq.{a2}&select=purchase_price,estimated_value"); s3, av2 = b.rest("GET", f"vault_cards?id=eq.{a2}&select=id,name"); av = (s, av, s3, av2); print("      partner card money fields readable by the other trader:", av, "| trade item money columns:", sorted(set(leak)))
    done()
main()
