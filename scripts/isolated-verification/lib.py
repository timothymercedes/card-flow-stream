"""Isolated end-to-end verification helpers (Dec 31 2026). Made-up accounts only, on a draft's own loopback backend.

Refuses to run unless (1) the backend is the sandbox loopback address and (2) the app under test is the SEALED copy
on port 8090, started by scripts/isolated-verification/start-sealed.sh with no provider keys and an egress guard that
refuses every non-loopback connection. The browser also aborts and records any request that would leave the sandbox.
"""
import os, sys, json, uuid, subprocess, urllib.request, urllib.error
from pathlib import Path
from urllib.parse import urlparse
URL = os.environ.get("SUPABASE_URL", "")
if not URL.startswith("http://127.0.0.1:"): sys.exit("REFUSED: draft loopback backend only")
APP = "http://127.0.0.1:8090"
# The browser sees the sealed copy as http://localhost:8080 (the only local address checkout accepts as a return address).
# Every such request is answered from the sealed copy on 8090 by the guard below; nothing is ever sent to the port-8080 server.
APPB = "http://localhost:8080"
SRK = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; ANON = os.environ["SUPABASE_PUBLISHABLE_KEY"]
STATE = Path("/tmp/verify/state.json"); OUT = Path("/tmp/browser/iso"); OUT.mkdir(parents=True, exist_ok=True)
EGRESS = Path("/tmp/verify/egress.log")
VIEWPORTS = {"phone": (390, 844), "tablet": (820, 1180), "desktop": (1280, 1800)}

def sealed_pid():
    out = subprocess.run(["ss", "-ltnpH"], capture_output=True, text=True).stdout
    line = next((l for l in out.splitlines() if "127.0.0.1:8090" in l), None)
    if not line: sys.exit("REFUSED: sealed app copy is not running on 8090")
    return int(line.split("pid=")[1].split(",")[0])
def assert_sealed():
    names = {kv.split("=", 1)[0] for kv in Path(f"/proc/{sealed_pid()}/environ").read_text().split("\0") if kv}
    bad = [n for n in names if any(t in n for t in ("STRIPE", "EASYPOST", "SHIPPO", "RESEND", "FCM", "VAPID", "TWILIO", "CJ_", "CLOUDFLARE", "LOVABLE_API", "RELEASED"))]
    env = dict(kv.split("=", 1) for kv in Path(f"/proc/{sealed_pid()}/environ").read_text().split("\0") if "=" in kv)
    # Provider names are allowed only for the made-up placeholders that point the copy at the loopback stand-in.
    MADE_UP = {"EASYPOST_TEST_API_KEY": "EZTKisolatedmadeupnotakey", "EASYPOST_WEBHOOK_SECRET": "isolated-carrier-secret", "STRIPE_TEST_SECRET_KEY": "sk_test_isolatedMadeUpNotAKey", "STRIPE_TEST_PLATFORM_WEBHOOK_SECRET": "whsec_isolatedplatformmadeup", "STRIPE_TEST_WEBHOOK_SECRET": "whsec_isolatedconnectedmadeup"}
    bad = [n for n in bad if env.get(n) != MADE_UP.get(n)]
    if bad: sys.exit(f"REFUSED: sealed copy holds provider settings: {bad}")
    if "egress-guard" not in env.get("NODE_OPTIONS", "") or env.get("SUPABASE_URL") != URL: sys.exit("REFUSED: sealed copy is not guarded")
assert_sealed()

def http(method, url, body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            t = r.read().decode(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read().decode()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t[:400]
def svc(method, path, body=None, prefer="return=representation"):
    return http(method, URL + path, body, {"apikey": SRK, "Authorization": "Bearer " + SRK, "Prefer": prefer})
def must(s, b):
    assert s in (200, 201, 204), (s, b); return b
def sql(q):
    r = subprocess.run(["psql", "-At", "-F", " | ", "-v", "ON_ERROR_STOP=1", "-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr.strip()[:600])
    return r.stdout.strip()
def state(): return json.loads(STATE.read_text()) if STATE.exists() else {}
def save(s): STATE.write_text(json.dumps(s, indent=1))

def member(kind, profile=None, roles=()):
    """Creates (once) a made-up member and returns {id,email,pw}. Passwords stay in /tmp only."""
    s = state(); ppl = s.setdefault("people", {})
    if kind not in ppl:
        email = f"iso-{kind}@example.com"; pw = "Iso!" + uuid.uuid4().hex
        uid = must(*svc("POST", "/auth/v1/admin/users", {"email": email, "password": pw, "email_confirm": True, "user_metadata": {"username": f"iso_{kind}"}}))["id"]
        ppl[kind] = {"id": uid, "email": email, "pw": pw}; save(s)
        if profile: must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{uid}", profile))
        for r in roles: must(*svc("POST", "/rest/v1/user_roles", {"user_id": uid, "role": r}))
    return ppl[kind]
def session(kind):
    p = state()["people"][kind]
    s, b = http("POST", f"{URL}/auth/v1/token?grant_type=password", {"email": p["email"], "password": p["pw"]}, {"apikey": ANON}); assert s == 200, b
    return b
class Api:
    """The member's own session against the data address, so every access rule applies."""
    def __init__(self, kind): self.s = session(kind); self.h = {"apikey": ANON, "Authorization": "Bearer " + self.s["access_token"], "Prefer": "return=representation"}
    def rest(self, method, path, body=None): return http(method, URL + "/rest/v1/" + path, body, self.h)
    def rpc(self, fn, args=None): return http("POST", URL + "/rest/v1/rpc/" + fn, args or {}, self.h)

async def context(browser, kind, vp="desktop", ua=None, headers=None, device=None):
    """A browser signed in as that made-up member on the sealed copy; anything that would leave the sandbox is aborted and listed."""
    w, h = VIEWPORTS[vp]; sess = session(kind) if kind else None
    ls = [{"name": "sb-127-auth-token", "value": json.dumps(sess)}] if sess else []
    if device: ls.append({"name": "pb_device_id", "value": device})
    ctx = await browser.new_context(viewport={"width": w, "height": h}, **({"user_agent": ua} if ua else {}), **({"extra_http_headers": headers} if headers else {}), storage_state={"cookies": [], "origins": [{"origin": APPB, "localStorage": ls}]})
    ctx.left = []; ctx.errors = []; ctx.bad = []
    async def guard(route):
        u = urlparse(route.request.url)
        if u.hostname == "localhost" and u.port == 8080:
            try: return await route.fulfill(response=await route.fetch(url=APP + route.request.url[len(APPB):], max_redirects=0, timeout=0))
            except Exception as e: ctx.bad.append(f"ALIAS-FAIL {route.request.method} {route.request.url[:110]} {str(e)[:120]}"); return await route.abort()
        if u.hostname == "localhost": ctx.left.append("localhost:" + str(u.port)); return await route.abort()
        if u.scheme in ("data", "blob") or u.hostname == "127.0.0.1": return await route.continue_()
        ctx.left.append(u.hostname); await route.abort()
    await ctx.route("**/*", guard)
    await ctx.route_web_socket(lambda url: urlparse(url).hostname != "127.0.0.1" and urlparse(url).hostname != "localhost", lambda ws: ws.close())
    # The page's own live-reload socket would go to port 8080: it is held open and silent instead (never connected anywhere).
    await ctx.route_web_socket(lambda url: urlparse(url).hostname == "localhost", lambda ws: None)
    def attach(p):
        p.on("pageerror", lambda e: ctx.errors.append(str(e)[:300]))
        p.on("response", lambda r: ctx.bad.append(f"{r.status} {r.request.method} {r.url[:160]}") if r.status >= 400 and urlparse(r.url).hostname in ("127.0.0.1", "localhost") else None)
    ctx.on("page", attach)
    return ctx
RESULTS = Path("/tmp/verify/results.jsonl")
def record(flow, step, status, evidence):
    RESULTS.open("a").write(json.dumps({"flow": flow, "step": step, "status": status, "evidence": str(evidence)[:900]}) + "\n")
    print(f"{status:8} {flow} :: {step} :: {str(evidence)[:300]}", flush=True)
def egress_count(): return len(EGRESS.read_text().splitlines()) if EGRESS.exists() else 0

# The page is delivered by the guard (see APPB), so Chromium would otherwise treat the draft's loopback data address as a different network.
CHROME_ARGS = ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"]
