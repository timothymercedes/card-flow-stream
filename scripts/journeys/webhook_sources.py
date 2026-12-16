"""Two signing secrets on the test notice address: payments on the Owner's account, and seller accounts.
Draft backend, test mode only. Notices are signed and delivered locally (Stripe cannot reach a draft): this proves the
address's own checks, not that Stripe delivers to it."""
import os, json, time, hmac, hashlib, uuid, urllib.request, urllib.error
from common import check, done, svc, stripe, signing_secret
ADDR = "http://localhost:8080/api/public/stripe/test-webhook"; RUN = uuid.uuid4().hex[:10]
PAY = signing_secret({}); SELLER = signing_secret({"account": "acct_x"})
def post(ev, secret, at=None, alter=None):
    body = json.dumps(ev, separators=(",", ":")); t = str(int(at or time.time()))
    sig = "t=%s,v1=%s" % (t, hmac.new(secret.encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest())
    req = urllib.request.Request(ADDR, method="POST", data=(alter or body).encode(), headers={"stripe-signature": sig, "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return r.status, r.read().decode()[:200]
    except urllib.error.HTTPError as e: return e.code, e.read().decode()[:200]
def ev(kind, obj, account=None, live=False, tag=""):
    e = {"id": f"evt_ws{RUN}{tag}", "object": "event", "api_version": "2024-12-18.acacia", "created": int(time.time()), "livemode": live, "type": kind, "data": {"object": obj}}
    if account: e["account"] = account
    return e
def marks(e): return len(svc("GET", f"/rest/v1/processed_webhook_events?event_id=eq.{e['id']}&select=event_id")[1])
check("the two signing secrets are different values", PAY != SELLER and PAY and SELLER)
acct = next(a["id"] for a in stripe("GET", "/v1/accounts?limit=5")["data"])
pay = ev("payment_intent.payment_failed", {"id": "pi_ws" + RUN, "object": "payment_intent", "metadata": {}}, tag="p")
# source check
r = post(pay, SELLER); check("a payment notice signed with the seller-account secret is refused and nothing is recorded", r[0] == 400 and marks(pay) == 0, (r, marks(pay)))
po = ev("payout.paid", {"id": "po_ws" + RUN, "object": "payout", "amount": 100, "currency": "usd", "status": "paid", "metadata": {}}, account=acct, tag="o")
r = post(po, PAY); check("a seller-account payout notice signed with the payment secret is refused", r[0] == 400, r)
bad = ev("payout.paid", po["data"]["object"], account="acct_x; drop", tag="b")
r = post(bad, SELLER); check("a seller-account notice with a malformed account id is refused", r[0] == 400, r)
# signature check
r = post(pay, "whsec_wrong" + RUN); check("a notice signed with neither secret is refused", r[0] == 400, r)
r = post(pay, PAY, alter=json.dumps(pay, separators=(",", ":")).replace("pi_ws", "pi_zz")); check("a notice altered after signing is refused", r[0] == 400, r)
r = post(pay, PAY, at=time.time() - 3600); check("a correctly signed notice replayed an hour later is refused", r[0] == 400, r)
req = urllib.request.Request(ADDR, method="POST", data=b"{}", headers={"content-type": "application/json"})
try: urllib.request.urlopen(req, timeout=30); code = 200
except urllib.error.HTTPError as e: code = e.code
check("a notice with no signature is refused", code == 400, code)
# accepted, once
a = post(pay, PAY); b = post(pay, PAY)
check("a payment notice signed with the payment secret is accepted", a[0] == 200, a)
check("the same notice delivered again is answered as a duplicate and recorded once", b[0] == 200 and "duplicate" in b[1] and marks(pay) == 1, (b, marks(pay)))
r = post(po, SELLER); check("a seller-account payout notice signed with the seller-account secret is accepted (withdrawal sending is off here, so nothing is paid)", r[0] == 200, r)
au = ev("account.updated", {"id": acct, "object": "account"}, account=acct, tag="a")
r = post(au, SELLER); check("a seller account update signed with the seller-account secret is accepted and read back from Stripe", r[0] == 200 and "synced" in r[1], r)
own = ev("account.updated", {"id": acct, "object": "account"}, tag="w")
r = post(own, PAY); check("the Owner's own account update on the payment secret changes no seller", r[0] == 200 and "platform account event" in r[1], r)
lv = ev("payment_intent.succeeded", {"id": "pi_live" + RUN, "object": "payment_intent", "metadata": {}}, live=True, tag="l")
r = post(lv, PAY); check("a real-money notice, even correctly signed, is applied to nothing", r[0] == 200 and "not a test event" in r[1] and marks(lv) == 0, (r, marks(lv)))
# retry: a failed step answers 500 and leaves no "handled" mark, so the provider's retry is processed again
fail = ev("payment_intent.succeeded", {"id": "pi_wsf" + RUN, "object": "payment_intent", "amount": 500, "metadata": {"order_ids": str(uuid.uuid4()), "buyer_id": str(uuid.uuid4()), "seller_id": str(uuid.uuid4())}}, tag="f")
if os.environ.get("LATE_PAYMENT_RECOVERY_RELEASED") == "true": print("SKIPPED  retry check (late payment recovery is released here)")
else:
    a = post(fail, PAY); b = post(fail, PAY)
    check("a notice whose step fails answers 'retry' both times and is never marked handled", a[0] == 500 and b[0] == 500 and marks(fail) == 0, (a, b, marks(fail)))
svc("DELETE", f"/rest/v1/processed_webhook_events?event_id=like.evt_ws{RUN}*")
done()
