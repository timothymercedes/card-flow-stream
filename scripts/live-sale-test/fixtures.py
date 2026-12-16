#!/usr/bin/env python3
"""Fixtures for the in-app live-show charge test. Isolated draft backend + the Owner's payment account in TEST mode only."""
import os, sys, json, uuid, urllib.request, urllib.error, urllib.parse
DIR = os.environ.get("LS_DIR", "/tmp/browser/livesale")
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"): sys.exit("REFUSED: draft backend only")
K = os.environ["STRIPE_TEST_SECRET_KEY"]
if not K.startswith(("sk_test_", "rk_test_")): sys.exit("REFUSED: not a test key")
SRK = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; RUN = uuid.uuid4().hex[:8]
def stripe(method, path, data=None, idem=None):
    h = {"Authorization": "Bearer " + K}
    if idem: h["Idempotency-Key"] = idem
    req = urllib.request.Request("https://api.stripe.com" + path, method=method, headers=h, data=None if data is None else urllib.parse.urlencode(data).encode())
    try:
        with urllib.request.urlopen(req, timeout=40) as r: o = json.load(r)
    except urllib.error.HTTPError as e: o = json.load(e)
    if isinstance(o, dict) and o.get("livemode") is True: sys.exit("ABORT: a non-test object was returned")
    return o
def svc(method, path, body=None):
    req = urllib.request.Request(URL + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"apikey": SRK, "Authorization": "Bearer " + SRK, "Content-Type": "application/json", "Prefer": "return=representation"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read().decode() or "{}")
def signing_secret(ev):
    """Payment notices and seller-account notices are signed with different secrets, as the two Stripe destinations are.
    In a draft the payment secret is a local value in .env.local (Stripe cannot reach a draft); a stored setting wins."""
    if isinstance(ev, dict) and ev.get("account"): return os.environ["STRIPE_TEST_WEBHOOK_SECRET"]
    name = "STRIPE_TEST_PLATFORM_WEBHOOK_SECRET"; v = os.environ.get(name)
    if not v:
        try: v = next(l.split("=", 1)[1].strip() for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".env.local")) if l.startswith(name + "="))
        except (OSError, StopIteration): sys.exit("REFUSED: " + name + " is not set (see docs/development/team-test-setup.md)")
    return v
def must(s, b): assert s in (200, 201, 204), (s, b); return b
if __name__ == "__main__":
    # The ready test sellers carry short labels from earlier tests, not app account ids, so the app's ownership check
    # cannot match them. For this run only, one test seller is labelled with this run's seller id; verify.py restores it.
    taken = {r["stripe_account_id"] for r in must(*svc("GET", "/rest/v1/stripe_test_accounts?select=stripe_account_id"))}
    acct = next(a for a in stripe("GET", "/v1/accounts?limit=30")["data"] if a["charges_enabled"] and a["payouts_enabled"] and (a.get("metadata") or {}).get("purpose") and a["id"] not in taken)
    old_label = acct["metadata"]["seller_id"]
    seller_id = must(*svc("POST", "/auth/v1/admin/users", {"email": f"ls-seller-{RUN}@example.com", "email_confirm": True, "user_metadata": {"username": f"lsseller{RUN}"}}))["id"]
    json.dump({"acct": acct["id"], "old_label": old_label}, open(f"{DIR}/restore.json", "w"))
    # The seller's test account pays out only on request for this run, so the new-sale gate lets the sale through; the verify step restores it.
    sched = stripe("POST", f"/v1/accounts/{acct['id']}", {"metadata[seller_id]": seller_id, "settings[payouts][schedule][interval]": "manual"})["settings"]["payouts"]["schedule"]
    must(*svc("POST", "/rest/v1/stripe_test_accounts", {"seller_id": seller_id, "stripe_account_id": acct["id"], "charges_enabled": True, "payouts_enabled": True, "details_submitted": True, "transfers_active": True, "onboarding_status": "complete", "country": "US"}))
    must(*svc("POST", "/rest/v1/rpc/payout_control_observe", {"_environment": "test", "_account": acct["id"], "_seller": seller_id, "_type": "express", "_dashboard": "express", "_country": "US", "_interval": sched["interval"], "_delay": sched.get("delay_days", 2), "_payouts_enabled": True, "_owner_matches": True, "_available": 0, "_pending": 0, "_source": "live-sale-test"}))
    must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{seller_id}", {"full_name": "Test Seller", "address_line1": "215 Clayton St", "address_city": "San Francisco", "address_state": "CA", "address_zip": "94117", "address_country": "US", "phone": "4155550100"}))
    pw = "Ls!" + uuid.uuid4().hex
    buyer = must(*svc("POST", "/auth/v1/admin/users", {"email": f"ls-buyer-{RUN}@example.com", "password": pw, "email_confirm": True, "user_metadata": {"username": f"lsbuyer{RUN}"}}))["id"]
    must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{buyer}", {"address_country": "US", "address_state": "NY"}))
    cus = stripe("POST", "/v1/customers", {"email": f"ls-buyer-{RUN}@example.com", "metadata[userId]": buyer, "metadata[user_id]": buyer, "metadata[purpose]": "launch_readiness_test"})["id"]
    good = stripe("POST", "/v1/payment_methods/pm_card_visa/attach", {"customer": cus})["id"]
    bad = stripe("POST", "/v1/payment_methods/pm_card_chargeCustomerFail/attach", {"customer": cus})["id"]
    must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": buyer, "stripe_customer_id": cus, "stripe_payment_method_id": good, "is_default": True}))
    badrow = must(*svc("POST", "/rest/v1/buyer_payment_methods", {"user_id": buyer, "stripe_customer_id": cus, "stripe_payment_method_id": bad, "is_default": False}))[0]["id"]
    def order(title, amount, ship):
        return must(*svc("POST", "/rest/v1/orders", {"buyer_id": buyer, "seller_id": seller_id, "title": title, "amount": amount, "shipping_amount": ship, "ship_name": "Test Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US"}))[0]["id"]
    out = {"old_label": old_label, "buyer": buyer, "seller": seller_id, "acct": acct["id"], "customer": cus, "good_pm": good, "bad_pm_row": badrow, "order1": order(f"LS {RUN} win", 30, 5), "order2": order(f"LS {RUN} declined", 12, 0)}
    json.dump(out, open(f"{DIR}/fx.json", "w")); print("buyer", buyer)
