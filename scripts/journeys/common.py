"""Shared helpers for purchase-journey runs. Draft backend + the Owner's payment account in TEST mode only.
Members act through the same public data address the browser uses, with their own sign-in, so every access rule applies."""
import os, sys, json, time, hmac, hashlib, uuid, urllib.request, urllib.error
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "live-sale-test"))
from fixtures import stripe, svc, must, URL, signing_secret  # refuses anything but the draft backend and a test key
ANON = os.environ["SUPABASE_PUBLISHABLE_KEY"]; res = []
def check(name, ok, got=None): res.append(bool(ok)); print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   [got {str(got)[:500]}]"), flush=True)
def done(): print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed")
def http(method, url, body, headers):
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t[:300]
class Member:
    """A real signed-in member: every call carries their own session, never the server credential."""
    def __init__(self, kind, run, profile=None):
        self.email = f"jr-{kind}-{run}@example.com"; pw = "Jr!" + uuid.uuid4().hex
        self.id = must(*svc("POST", "/auth/v1/admin/users", {"email": self.email, "password": pw, "email_confirm": True, "user_metadata": {"username": f"jr{kind}{run}"}}))["id"]
        if profile: must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{self.id}", profile))
        s, b = http("POST", f"{URL}/auth/v1/token?grant_type=password", {"email": self.email, "password": pw}, {"apikey": ANON}); assert s == 200, b
        self.h = {"apikey": ANON, "Authorization": "Bearer " + b["access_token"], "Prefer": "return=representation"}
    def rest(self, method, path, body=None): return http(method, URL + "/rest/v1/" + path, body, self.h)
    def rpc(self, fn, args): return http("POST", URL + "/rest/v1/rpc/" + fn, args, self.h)
def the_owner(run):
    """The draft's single Owner account, signed in. Created when the draft has none; an existing test Owner gets a fresh test password."""
    have = svc("GET", "/rest/v1/user_roles?role=eq.owner&select=user_id")[1]
    if not have:
        m = Member("owner", run); must(*svc("POST", "/rest/v1/user_roles", {"user_id": m.id, "role": "owner"})); return m
    m = Member.__new__(Member); m.id = have[0]["user_id"]; pw = "Jr!" + uuid.uuid4().hex
    u = must(*svc("PUT", f"/auth/v1/admin/users/{m.id}", {"password": pw})); m.email = u["email"]
    s, b = http("POST", f"{URL}/auth/v1/token?grant_type=password", {"email": m.email, "password": pw}, {"apikey": ANON}); assert s == 200, b
    m.h = {"apikey": ANON, "Authorization": "Bearer " + b["access_token"], "Prefer": "return=representation"}; return m
ADDRESS = {"full_name": "Test Buyer", "address_line1": "1 Centre St", "address_city": "New York", "address_state": "NY", "address_zip": "10007", "address_country": "US", "phone": "2125550100"}
SELLER = {"full_name": "Test Seller", "is_seller": True, "seller_status": "approved", "address_line1": "215 Clayton St", "address_city": "San Francisco", "address_state": "CA", "address_zip": "94117", "address_country": "US", "phone": "4155550100"}
def test_seller_account(seller_id, d):
    """Links one ready test seller account of the Owner's test account to this run's seller; restore() undoes the label."""
    taken = {r["stripe_account_id"] for r in must(*svc("GET", "/rest/v1/stripe_test_accounts?select=stripe_account_id"))}
    acct = next(a for a in stripe("GET", "/v1/accounts?limit=30")["data"] if a["charges_enabled"] and a["payouts_enabled"] and (a.get("metadata") or {}).get("purpose") and a["id"] not in taken)
    json.dump({"acct": acct["id"], "old_label": acct["metadata"]["seller_id"]}, open(f"{d}/restore.json", "w"))
    sched = stripe("POST", f"/v1/accounts/{acct['id']}", {"metadata[seller_id]": seller_id, "settings[payouts][schedule][interval]": "manual"})["settings"]["payouts"]["schedule"]
    must(*svc("POST", "/rest/v1/stripe_test_accounts", {"seller_id": seller_id, "stripe_account_id": acct["id"], "charges_enabled": True, "payouts_enabled": True, "details_submitted": True, "transfers_active": True, "onboarding_status": "complete", "country": "US"}))
    must(*svc("POST", "/rest/v1/rpc/payout_control_observe", {"_environment": "test", "_account": acct["id"], "_seller": seller_id, "_type": "express", "_dashboard": "express", "_country": "US", "_interval": sched["interval"], "_delay": sched.get("delay_days", 2), "_payouts_enabled": True, "_owner_matches": True, "_available": 0, "_pending": 0, "_source": "test_fixture"}))
    return acct["id"]
def restore(d):
    r = json.load(open(f"{d}/restore.json"))
    a = stripe("POST", f"/v1/accounts/{r['acct']}", {"metadata[seller_id]": r["old_label"], "settings[payouts][schedule][interval]": "daily"})
    svc("DELETE", f"/rest/v1/stripe_test_accounts?stripe_account_id=eq.{r['acct']}")
    return (a.get("metadata") or {}).get("seller_id") == r["old_label"]
def deliver(ev, path="/api/public/stripe/test-webhook", secret=None):
    body = json.dumps(ev, separators=(",", ":")); t = str(int(time.time()))
    sig = hmac.new((os.environ[secret] if secret else signing_secret(ev)).encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
    req = urllib.request.Request("http://localhost:8080" + path, method="POST", data=body.encode(), headers={"stripe-signature": f"t={t},v1={sig}", "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r: return r.status
    except urllib.error.HTTPError as e: return e.code
def genuine_event(kind, match, tries=15):
    for _ in range(tries):
        ev = next((e for e in stripe("GET", f"/v1/events?type={kind}&limit=40")["data"] if match(e["data"]["object"])), None)
        if ev: return ev
        time.sleep(2)
def cron(path):
    return http("POST", "http://localhost:8080" + path, {}, {"Authorization": "Bearer " + os.environ["LOVABLE_CRON_SECRET"]})

def app_call(user_id, calls):
    """Runs the app's own server actions as that signed-in member (through the browser session); returns one {ok|err} per call."""
    import subprocess
    subprocess.run(["lovable", "auth-session", "--user", user_id, "--json"], capture_output=True, check=True)
    r = subprocess.run(["python3", os.path.join(os.path.dirname(__file__), "call.py"), json.dumps(calls)], capture_output=True, text=True)
    line = [l for l in r.stdout.splitlines() if l.startswith("RESULT ")]
    if not line: raise SystemExit(r.stdout[-600:] + r.stderr[-900:])
    return json.loads(line[0][7:])

def accept_agreements(member, seller=False):
    """Fixture for on-screen runs: the member accepts the required agreements through the member's own step (the first-visit
    screens themselves are exercised by offer_screen.py and listing_visibility.py)."""
    r = [member.rpc("accept_required_legal_documents", {"_version": "1.2", "_user_agent": "journey"})]
    if seller: r.append(member.rpc("accept_seller_agreement", {"_version": "1.0", "_user_agent": "journey"}))
    assert all(s < 300 for s, _ in r), r

def smart_checkout(on):
    """Live Smart Checkout switch in this draft. Journeys for the earlier one-charge-per-win path turn it off first."""
    must(*svc("PATCH", "/rest/v1/live_checkout_settings?id=eq.true", {"enabled": bool(on)}))
