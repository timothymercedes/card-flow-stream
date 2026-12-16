"""Published app (origin/main, port 8090) against this draft's upgraded database. Read-only page loads as four kinds of visitor;
records every page error and every refused or failed data call. Touches only the draft's own backend."""
import asyncio, json, os, re, sys, subprocess, urllib.request, uuid
from playwright.async_api import async_playwright, expect
BASE = "http://localhost:8090"; SRK = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; API = "http://127.0.0.1:8001"
def svc(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"apikey": SRK, "Authorization": "Bearer " + SRK, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r: return json.loads(r.read().decode() or "null")
def q(sql): return subprocess.check_output(["psql", "-Atc", sql], text=True).strip().splitlines()
routes = sorted(f for f in os.listdir("/tmp/mainapp/src/routes") if f.endswith(".tsx") and "$" not in f and not f.startswith("__") and not f.startswith("api"))
def path(f):
    p = f[:-4]
    if p == "index": return "/"
    p = re.sub(r"_(?=\.)", "", p); p = p.replace(".index", "").replace(".", "/")
    return "/" + p
paths = sorted({path(f) for f in routes if not f.startswith("_") and "{" not in f})
listing = q("select id from listings where visibility='public' and closed_at is null limit 1")[0]
uname = q("select username from profiles where username is not null limit 1")[0]
paths += [f"/listing/{listing}", f"/@{uname}", f"/seller/{uname}"]
if os.environ.get("ONLY"): paths = os.environ["ONLY"].split(",")
owner = q("select r.user_id from user_roles r where r.role='owner' limit 1")[0]
WHO = {"guest": None, "buyer": "15a5106c-c1f3-436f-9056-d19c72ba7a31", "seller": "732ff919-544d-4a5b-ba03-a9c0888903b4", "owner": owner}
async def run(kind, uid, pw_ctx):
    out = {"kind": kind, "pages": 0, "crash": [], "errorscreen": [], "calls": {}}
    ctx = await pw_ctx.new_context(viewport={"width": 1280, "height": 1800})
    async def to_draft(route):
        # the rehearsal copy runs on its own port, so its data calls are sent to this draft's local backend here
        try:
            assert route.request.frame.url.startswith("http://localhost:8090/")
            await route.fulfill(response=await route.fetch(url="http://127.0.0.1:8001" + route.request.url.split("/_port_8001", 1)[1], max_redirects=0, timeout=0))
        except Exception:
            await route.abort()
    await ctx.route(re.compile(r"^https?://[^/]+/_port_8001/"), to_draft)
    page = await ctx.new_page()
    cur = {"p": ""}
    def on_resp(r):
        u = r.url
        if r.status >= 400 and ("/_port_8001/" in u or "/_serverFn" in u or ":8001/" in u):
            m = re.search(r"/(rest/v1/(?:rpc/)?[\w]+|auth/v1/\w+|storage/v1/\w+|_serverFn)", u); key = f"{r.status} {m.group(1) if m else u[:80]}"
            out["calls"].setdefault(key, {"n": 0, "pages": [], "sample": u[-200:]}); c = out["calls"][key]; c["n"] += 1
            if cur["p"] not in c["pages"] and len(c["pages"]) < 6: c["pages"].append(cur["p"])
    page.on("response", on_resp)
    live = {"n": 0, "t": 0.0}
    loop = asyncio.get_event_loop()
    def start(_): live["n"] += 1; live["t"] = loop.time()
    def end(_): live["n"] = max(0, live["n"] - 1); live["t"] = loop.time()
    page.on("request", start); page.on("requestfinished", end); page.on("requestfailed", end)
    async def quiet():
        # the page's data calls have all answered and nothing new started for a moment
        while live["n"] > 0 or loop.time() - live["t"] < 0.6: await asyncio.sleep(0.1)
    page.on("pageerror", lambda e: out["crash"].append([cur["p"], str(e)[:200]]))
    if uid:
        pw = "Cmp!" + uuid.uuid4().hex; email = svc("PUT", f"/auth/v1/admin/users/{uid}", {"password": pw})["email"]
        cur["p"] = "/auth"; await page.goto(BASE + "/auth")
        await page.get_by_label("Email").fill(email); await page.get_by_label("Password").fill(pw)
        await page.get_by_label("Password").press("Enter")
        await page.wait_for_function("() => Object.keys(localStorage).some(k => k.includes('auth-token'))", timeout=20000)
    for p in paths:
        cur["p"] = p
        try:
            await page.goto(BASE + p, wait_until="domcontentloaded", timeout=30000)
            await page.wait_for_load_state("load", timeout=15000)
            try: await asyncio.wait_for(quiet(), 4)
            except Exception: pass
            body = (await page.locator("body").inner_text())[:4000]
            if re.search(r"Something went wrong|Application error|Unexpected error|This page didn.t load", body): out["errorscreen"].append([p, body[:160].replace("\n", " ")])
            out["pages"] += 1
        except Exception as e: out["crash"].append([p, "nav: " + str(e)[:160]])
    await ctx.close(); json.dump(out, open(f"/tmp/browser/compat/{kind}.json", "w"), indent=1); print(kind, "pages", out["pages"], "crashes", len(out["crash"]), "error screens", len(out["errorscreen"]), "failed calls", len(out["calls"]), flush=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True)
        await asyncio.gather(*[run(kind, WHO[kind], b) for kind in (sys.argv[1:] or WHO)])
        await b.close()
print("paths", len(paths)); asyncio.run(main())
