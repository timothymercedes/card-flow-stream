#!/usr/bin/env python3
"""One payment, several orders: refunding one order returns only its own share. Draft backend + the Owner's account in TEST mode only.
Genuine test payments, refunds, seller-transfer reversals and the provider's genuine refund notices (delivered locally, because
the provider cannot reach a draft). Run after `lovable auth-session --user <seller1>`; first run with `fixtures` to create them."""
import sys, os, json, time, hmac, hashlib, asyncio, uuid, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
from fixtures import stripe, svc, must, signing_secret
D = "/tmp/browser/refundsplit"; res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:500]}]"), flush=True)
def order(i): return svc("GET", f"/rest/v1/orders?id=eq.{i}&select=*")[1][0]
def ledger(i): return sorted((r["kind"], r["amount_cents"]) for r in svc("GET", f"/rest/v1/platform_revenue?order_id=eq.{i}&select=kind,amount_cents")[1])
def pi_ledger(pi, kind): return [r["amount_cents"] for r in svc("GET", f"/rest/v1/platform_revenue?stripe_payment_intent_id=eq.{pi}&kind=eq.{kind}&order_id=is.null&select=amount_cents")[1]]
def refunds(pi): return stripe("GET", f"/v1/refunds?payment_intent={pi}&limit=20")["data"]
def charge(pi): return stripe("GET", f"/v1/payment_intents/{pi}?expand[]=latest_charge.transfer&expand[]=latest_charge.application_fee")["latest_charge"]
def told(user, title): return sum(1 for x in svc("GET", f"/rest/v1/notifications?user_id=eq.{user}&select=body")[1] if "Refund issued" in (x["body"] or "") and title in x["body"])
def deliver(ev):
    body = json.dumps(ev, separators=(",", ":")); t = str(int(time.time()))
    sig = hmac.new(signing_secret(ev).encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request("http://localhost:8080/api/public/stripe/test-webhook", method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
def notice(pi, refunded_cents, times=2):
    """The provider's genuine charge.refunded event for this payment at this refunded total, delivered `times` times."""
    for _ in range(15):
        ev = next((e for e in stripe("GET", "/v1/events?type=charge.refunded&limit=40")["data"] if e["data"]["object"]["payment_intent"] == pi and e["data"]["object"]["amount_refunded"] == refunded_cents), None)
        if ev: return [deliver(ev) for _ in range(times)]
        time.sleep(2)
    return ["no event"]

def fixtures():
    run = uuid.uuid4().hex[:8]
    def user(kind): return must(*svc("POST", "/auth/v1/admin/users", {"email": f"rs-{kind}-{run}@example.com", "email_confirm": True, "user_metadata": {"username": f"rs{kind}{run}"}}))["id"]
    s1, s2, buyer = user("seller"), user("other"), user("buyer")
    acct = next(a for a in stripe("GET", "/v1/accounts?limit=30")["data"] if a["charges_enabled"] and a["payouts_enabled"] and (a.get("metadata") or {}).get("purpose"))["id"]
    def pay(cents, extra=None):
        p = stripe("POST", "/v1/payment_intents", {"amount": cents, "currency": "usd", "payment_method": "pm_card_bypassPending", "confirm": "true", "automatic_payment_methods[enabled]": "true", "automatic_payment_methods[allow_redirects]": "never", "metadata[purpose]": "launch_readiness_refund_split", **(extra or {})})
        assert p.get("status") == "succeeded", p
        return p["id"]
    def paid(seller, pi, title, amount, ship, tax, total, commission, payout, seller_fee=0):
        o = must(*svc("POST", "/rest/v1/orders", {"buyer_id": buyer, "seller_id": seller, "title": f"RS {run} {title}", "amount": amount, "shipping_amount": ship, "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US",
            "payment_status": "paid", "paid_at": "2026-12-12T12:00:00Z", "stripe_payment_intent_id": pi, "tax_cents": tax, "final_charged_total_cents": total, "commission_amount": commission, "seller_payout_amount": payout, "fee_split_mode": "seller_absorbed", "seller_processing_fee_cents": seller_fee, "processing_fee_cents": seller_fee, "buyer_processing_fee_cents": 0, "platform_fee_cents": 0, **({"tax_jurisdiction": "US-NY", "tax_country": "US", "tax_state": "NY", "tax_provider": "state_table", "taxable_subtotal_cents": round(amount * 100), "tax_rate_bps": 400} if tax else {})}))[0]["id"]
        for kind, cents in (("marketplace_commission", round(commission * 100)), ("sales_tax_collected", tax)):
            must(*svc("POST", "/rest/v1/rpc/log_platform_revenue", {"_kind": kind, "_amount_cents": cents, "_seller_id": seller, "_buyer_id": buyer, "_order_id": o, "_stripe_pi": pi, "_stripe_event": f"rs:{run}:{kind}:{o}"}))
        return o
    def pair(pi, s=s1, b_total=832): return {"pi": pi, "a": paid(s, pi, "A big", 30, 5, 120, 3120, 1.25, 22.30, 145), "b": paid(s, pi, "B small", 8, 0, 32, b_total, 0.40, 7.60)}
    fx = {"run": run, "s1": s1, "s2": s2, "buyer": buyer, "acct": acct,
          "P": pair(pay(3952)), "D": pair(pay(3952, {"application_fee_amount": 962, "transfer_data[destination]": acct})), "X": pair(pay(3952)),
          "F": pair(pay(3952), b_total=900), "M": pair("pi_3RS" + run + "doesnotexist")}
    spi = pay(1000); fx["S"] = {"pi": spi, "a": paid(s2, spi, "other seller", 10, 0, 0, 1000, 0.5, 9.5)}
    json.dump(fx, open(f"{D}/fx.json", "w")); print(s1)

JS = """async ([id]) => { const m = await import('/src/lib/order-actions.functions.ts'); try { return { ok: await m.refundOrderAction({ data: { orderId: id, reason: 'refund split test' } }) }; } catch (e) { return { err: String(e && e.message || e) }; } }"""
async def main():
    from playwright.async_api import async_playwright, expect
    from lovable_playwright_defaults import signed_in_context
    fx = json.load(open(f"{D}/fx.json")); P, Dd, X, F, M, S = (fx[k] for k in "PDXFMS")
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True); ctx = await signed_in_context(b, viewport={"width": 1280, "height": 900}); pg = await ctx.new_page()
        await pg.goto("http://localhost:8080/", wait_until="domcontentloaded")
        gate = pg.get_by_label("Beta password"); shell = pg.get_by_role("navigation", name="Primary")  # staff skip the beta gate
        await expect(gate.or_(shell).first).to_be_visible(timeout=30000)
        if await gate.count():
            await gate.fill(os.environ["BETA_PASSWORD"]); await pg.get_by_role("button", name="Enter beta").click(); await expect(gate).to_be_hidden(timeout=20000)
        async def refund(*ids): return await asyncio.gather(*[pg.evaluate(JS, [i]) for i in ids])
        ok = lambda r: (r.get("ok") or {}).get("refunded") is True
        print("— the reported case: one $39.52 test payment for a $31.20 order and an $8.32 order (no seller transfer, as in test checkout)")
        r = await refund(P["b"], P["b"], P["b"])
        rf = refunds(P["pi"]); ch = charge(P["pi"])
        check("three refund presses at the same moment on the $8.32 order send exactly one refund of $8.32", [(x["amount"], x["status"]) for x in rf] == [(832, "succeeded")] and ch["amount_refunded"] == 832 and any(ok(x) for x in r), (r, [(x["amount"], x["status"]) for x in rf]))
        check("no press reported a refund that did not happen", all(ok(x) or (x.get("ok") or {}).get("refunded") is False for x in r), r)
        a, bb = order(P["a"]), order(P["b"])
        check("the $8.32 order is refunded with its own amount and tax", bb["payment_status"] == "refunded" and bb["refunded_tax_cents"] == 32 and float(bb["refunded_amount"]) == 8.0, (bb["payment_status"], bb["refunded_amount"], bb["refunded_tax_cents"]))
        check("the $31.20 order paid in the same payment is still paid, with nothing refunded", a["payment_status"] == "paid" and a["refunded_amount"] is None and a["refunded_tax_cents"] == 0 and a["status"] == "pending", (a["payment_status"], a["refunded_amount"]))
        check("owner ledger: the refunded order's tax nets to zero and its $0.40 commission is taken back once", ledger(P["b"]) == [("marketplace_commission", 40), ("refund_loss", -40), ("sales_tax_collected", 32), ("sales_tax_refund", -32)], ledger(P["b"]))
        check("owner ledger: the other order's commission and tax are unchanged", ledger(P["a"]) == [("marketplace_commission", 125), ("sales_tax_collected", 120)], ledger(P["a"]))
        check("buyer and seller are each told once, about the refunded order only", (told(fx["buyer"], "B small"), told(fx["s1"], "B small"), told(fx["buyer"], "A big")) == (1, 1, 0), (told(fx["buyer"], "B small"), told(fx["s1"], "B small"), told(fx["buyer"], "A big")))
        n = notice(P["pi"], 832); a2, b2 = order(P["a"]), order(P["b"])
        check("the provider's genuine refund notice, delivered twice, changes neither order and adds no ledger entry", n == [200, 200] and a2 == a and b2 == bb and len(ledger(P["b"])) == 4 and len(ledger(P["a"])) == 2 and pi_ledger(P["pi"], "refund_loss") == [], (n, a2["payment_status"], ledger(P["b"]), pi_ledger(P["pi"], "refund_loss")))
        r = await refund(P["a"]); r2 = await refund(P["a"]); rf = refunds(P["pi"]); ch = charge(P["pi"])
        check("refunding the second order afterwards returns its $31.20, so the two refunds equal the charge exactly", ok(r[0]) and sorted(x["amount"] for x in rf) == [832, 3120] and ch["amount_refunded"] == 3952 == ch["amount"], (r, [x["amount"] for x in rf]))
        check("pressing refund again sends nothing more and tells nobody twice", ok(r2[0]) and len(refunds(P["pi"])) == 2 and told(fx["buyer"], "A big") == 1, (r2, told(fx["buyer"], "A big")))
        n = notice(P["pi"], 3952)
        check("after the full notice both orders are refunded with their own figures, each ledger entry once", n == [200, 200] and float(order(P["a"])["refunded_amount"]) == 30.0 and order(P["a"])["refunded_tax_cents"] == 120 and ledger(P["a"]) == [("marketplace_commission", 125), ("refund_loss", -125), ("sales_tax_collected", 120), ("sales_tax_refund", -120)] and len(ledger(P["b"])) == 4, (n, ledger(P["a"]), ledger(P["b"])))

        print("— the same two orders paid the way real sales are (the seller's share sent to the seller's test account)")
        def seller_side():
            c = charge(Dd["pi"]); fee = c["application_fee"]; fr = stripe("GET", f"/v1/application_fees/{fee['id']}/refunds?limit=10")["data"]
            return c, c["transfer"]["amount_reversed"], fee["amount_refunded"], sorted((x["amount"], x["metadata"].get("order_id")) for x in fr)
        ch0 = charge(Dd["pi"])
        check("before any refund the seller's test account holds $29.90: sent $39.52, less the $9.62 PullBid Live keeps", ch0["transfer"]["amount"] == 3952 and ch0["application_fee"]["amount"] == 962, (ch0["transfer"]["amount"], ch0["application_fee"]["amount"]))
        r = await refund(Dd["b"]); ch, reversed_, kept_back, fr = seller_side()
        check("refunding the $8.32 order returns $8.32 and costs the seller only that order's earnings ($8.32 taken back, $0.72 kept amount handed back = $7.60)", ok(r[0]) and ch["amount_refunded"] == 832 and reversed_ == 832 and kept_back == 72 and fr == [(72, Dd["b"])], (r, ch["amount_refunded"], reversed_, kept_back, fr))
        check("its sibling is still paid and its $22.30 seller earnings are untouched", order(Dd["a"])["payment_status"] == "paid" and (3952 - reversed_) - (962 - kept_back) == 2230, (order(Dd["a"])["payment_status"], reversed_, kept_back))
        r = await refund(Dd["a"], Dd["b"], Dd["a"]); ch, reversed_, kept_back, fr = seller_side()
        check("refunding the other order while repeating the first: the buyer gets back $39.52 in total, never more", ch["amount_refunded"] == 3952 and sorted(x["amount"] for x in refunds(Dd["pi"])) == [832, 3120], (r, [x["amount"] for x in refunds(Dd["pi"])]))
        check("the seller gives back exactly $7.60 and $22.30 (= $29.90), each once, and PullBid Live keeps nothing from the refunded payment", reversed_ == 3952 and kept_back == 962 and fr == sorted([(72, Dd["b"]), (890, Dd["a"])]), (reversed_, kept_back, fr))
        if not ok(r[0]) or order(Dd["a"])["payment_status"] != "refunded": r = await refund(Dd["a"])
        check("both orders end refunded; a press that lost the race is completed by a retry without a new refund", order(Dd["a"])["payment_status"] == "refunded" and order(Dd["b"])["payment_status"] == "refunded" and len(refunds(Dd["pi"])) == 2, (r, order(Dd["a"])["payment_status"]))

        print("— refunds made outside the app (provider dashboard), reaching the app only as notices")
        stripe("POST", "/v1/refunds", {"payment_intent": X["pi"], "amount": 500}); n = notice(X["pi"], 500)
        check("a $5.00 part refund that names no order changes neither order", n == [200, 200] and order(X["a"])["payment_status"] == "paid" and order(X["b"])["payment_status"] == "paid", (n, order(X["a"])["payment_status"]))
        check("it is entered once as a $5.00 loss for review, also when the notice repeats", pi_ledger(X["pi"], "refund_loss") == [-500], pi_ledger(X["pi"], "refund_loss"))
        stripe("POST", "/v1/refunds", {"payment_intent": X["pi"]}); n = notice(X["pi"], 3952, 3)
        check("once the whole payment is back, each order is refunded with its own amount and tax", n == [200, 200, 200] and [(order(X[k])["payment_status"], float(order(X[k])["refunded_amount"]), order(X[k])["refunded_tax_cents"]) for k in "ab"] == [("refunded", 30.0, 120), ("refunded", 8.0, 32)], n)
        check("owner ledger: loss entries plus returned tax equal the $39.52 returned, counted once", sum(pi_ledger(X["pi"], "refund_loss")) == -3800 and ledger(X["a"])[-1] == ("sales_tax_refund", -120) and ledger(X["b"])[-1] == ("sales_tax_refund", -32) and len(pi_ledger(X["pi"], "refund_loss")) == 2, (pi_ledger(X["pi"], "refund_loss"), ledger(X["a"])))

        print("— refusals")
        r = await refund(F["b"])
        check("when the recorded shares do not add up to the charge, the refund is refused for staff review and nothing is sent", "staff review" in str((r[0].get("ok") or {}).get("reason")) and refunds(F["pi"]) == [] and order(F["b"])["payment_status"] == "paid" and order(F["a"])["payment_status"] == "paid", r)
        r = await refund(M["b"])
        check("when the payment provider refuses the request, the app reports failure and the order stays paid", (r[0].get("ok") or {}).get("refunded") is False and order(M["b"])["payment_status"] == "paid" and len(ledger(M["b"])) == 2 and len(ledger(M["a"])) == 2, r)
        r = await refund(S["a"])
        check("a seller cannot refund another seller's order, and that order and payment are untouched", "Only the seller" in str(r[0].get("err")) and order(S["a"])["payment_status"] == "paid" and refunds(S["pi"]) == [], r)
        await b.close()
    for k in ("F", "S"): stripe("POST", "/v1/refunds", {"payment_intent": fx[k]["pi"]})
    print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
if __name__ == "__main__":
    fixtures() if sys.argv[1:] == ["fixtures"] else asyncio.run(main())
