#!/usr/bin/env python3
"""Speed with a realistic catalog, on this draft's own data only (never the published site): 2,000 listings from three
sellers are added, the public search, listing pages, home and cart reads are measured one at a time and under 100
simultaneous requests, then every added row is removed. Sandbox figures: a guide for regressions and for spotting a
slow query, not a measurement of the published site."""
import sys, os, json, time, statistics, urllib.request, urllib.error, concurrent.futures, subprocess, uuid
sys.path.insert(0, os.path.dirname(__file__))
from common import *
SRK = os.environ["SUPABASE_SERVICE_ROLE_KEY"]   # draft backend only (common.py refuses anything else)
N = 2000; TAG = "load-" + uuid.uuid4().hex[:6]
def sql(q): r = subprocess.run(["psql", "-At", "-v", "ON_ERROR_STOP=1", "-c", q], capture_output=True, text=True); assert r.returncode == 0, r.stderr[-600:]; return r.stdout.strip()
def t(url, headers=None, body=None):
    a = time.time(); req = urllib.request.Request(url, headers=headers or {}, data=None if body is None else json.dumps(body).encode(), method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as r: n = len(r.read()); s = r.status
    except urllib.error.HTTPError as e: n = 0; s = e.code
    except Exception: n = 0; s = 0
    return s, (time.time() - a) * 1000, n
def pct(ms, p): ms = sorted(ms); return ms[min(len(ms) - 1, int(len(ms) * p))]
H = {"apikey": ANON, "Content-Type": "application/json"}
def search(q, dept="all", page=1, filters=None): return t(URL + "/rest/v1/rpc/search_marketplace", H, {"_query": q, "_department": dept, "_filters": filters or {}, "_page": page, "_limit": 40})
def main():
    sellers = [Member(f"ld{i}", TAG.replace("-", ""), SELLER) for i in range(3)]   # three real sign-ins; the rest are bulk rows
    while True:   # leftovers of an interrupted run
        ids = [r["id"] for r in svc("GET", "/rest/v1/listings?select=id&title=like.*load-*&limit=400")[1]]
        if not ids: break
        http("DELETE", URL + "/rest/v1/listings?id=in.(" + ",".join(ids) + ")", None, {"apikey": SRK, "Authorization": "Bearer " + SRK, "Prefer": "return=minimal"})
    base = sql("select count(*) from listings")
    try:
        t0 = time.time()
        # Bulk rows are written with the server credential in batches (no browser could do this); the three test
        # sellers have no followers, so no notices are produced.
        names = ['Charizard', 'Pikachu holo', 'Booster box', 'Vintage jersey', 'Graded slab PSA 10', 'Sneakers', 'Camera lens', 'Comic issue', 'Watch', 'Vinyl record']; cats = ['pokemon', 'sports', 'magic', 'yugioh', 'other']
        for b in range(0, N, 200):
            rows = [{"seller_id": sellers[g % 3].id, "title": f"{names[g % 10]} {TAG} #{g}", "category": cats[g % 5], "price": 1 + (g % 900), "listing_type": "buy_now", "image_url": "https://example.com/a.jpg", "back_image_url": "https://example.com/b.jpg", "product_details": {"photos": ["https://example.com/a.jpg", "https://example.com/b.jpg"]}, "shipping_price": 4, "description": "Load test row"} for g in range(b, b + 200)]
            st, x = http("POST", URL + "/rest/v1/listings", rows, {"apikey": SRK, "Authorization": "Bearer " + SRK, "Prefer": "return=minimal"}); assert st in (200, 201), (st, str(x)[:300])
        total = int(sql("select count(*) from listings")); print(f"      added {total - int(base):,} listings in {time.time() - t0:.1f}s (catalog now {total:,})")
        check("the catalog holds 2,000 more listings", total - int(base) == N, total)
        one = lambda f: [f() for _ in range(6)][1:]
        cases = {"empty search, first page": lambda: search(""), "word search 'charizard'": lambda: search("charizard"), "two words 'graded slab'": lambda: search("graded slab"),
                 "no matches": lambda: search("zzzzqqqq"), "page 50": lambda: search("", page=50), "price filter": lambda: search("", filters={"min_price": 100, "max_price": 200}),
                 "home page": lambda: t("http://localhost:8080/"), "market page": lambda: t("http://localhost:8080/market"), "trending page": lambda: t("http://localhost:8080/trending")}
        rows = {}
        for name, f in cases.items():
            f(); r = one(f); rows[name] = r; print(f"      {name:26} HTTP {r[0][0]}  median {statistics.median(x[1] for x in r):6.0f} ms  slowest {max(x[1] for x in r):6.0f} ms  {r[0][2]/1024:6.0f} KB")
        check("every read answers successfully with 2,000 listings", all(x[0] == 200 for r in rows.values() for x in r), [(n, r[0][0]) for n, r in rows.items() if r[0][0] != 200])
        check("each search has a median under 1 second", all(statistics.median(x[1] for x in r) < 1000 for n, r in rows.items() if "page" not in n or n == "page 50"), None)
        check("each page's server answer has a median under 2 seconds", all(statistics.median(x[1] for x in rows[n]) < 2000 for n in ("home page", "market page", "trending page")), None)
        s, ms, size = search("charizard"); body = http("POST", URL + "/rest/v1/rpc/search_marketplace", {"_query": "charizard", "_department": "all", "_filters": {}, "_page": 1, "_limit": 40}, H)[1]
        n = len(body if isinstance(body, list) else body.get("items", body.get("rows", [])))
        check("a page of results never returns more than the page size (no unbounded read)", n <= 40 and size < 400_000, (n, size))
        qs = (["charizard", "pikachu", "", "booster", "slab", "watch", "vinyl", "jersey", "camera", "comic"] * 10)
        with concurrent.futures.ThreadPoolExecutor(100) as ex: res = list(ex.map(search, qs))
        ms = [x[1] for x in res]; bad = sum(1 for x in res if x[0] != 200); print(f"      100 searches at once: median {statistics.median(ms):.0f} ms, 95th {pct(ms, .95):.0f} ms, slowest {max(ms):.0f} ms, failures {bad}")
        check("100 simultaneous searches: no failures", bad == 0, [x[0] for x in res if x[0] != 200][:5])
        check("…95th percentile under 3 seconds", pct(ms, .95) < 3000, round(pct(ms, .95)))
        ids = sql(f"select id from listings where title like '%{TAG}%' order by random() limit 60").split()
        with concurrent.futures.ThreadPoolExecutor(30) as ex: res = list(ex.map(lambda i: t(f"http://localhost:8080/market/{i}"), ids))
        ms = [x[1] for x in res]; bad = sum(1 for x in res if x[0] != 200); print(f"      60 listing pages, 30 at once: median {statistics.median(ms):.0f} ms, 95th {pct(ms, .95):.0f} ms, failures {bad}")
        check("60 listing pages opened 30 at a time: no failures, 95th percentile under 4 seconds", bad == 0 and pct(ms, .95) < 4000, (bad, round(pct(ms, .95))))
        with concurrent.futures.ThreadPoolExecutor(40) as ex: res = list(ex.map(lambda i: sellers[i % 3].rest("GET", "orders?select=id&payment_status=eq.awaiting_payment&limit=50"), range(80)))
        check("80 signed-in cart reads at once all succeed", all(s == 200 for s, _ in res), [s for s, _ in res if s != 200][:5])
    finally:
        removed = 0
        while True:   # in small batches: each removal runs the listing's own clean-up steps
            ids = [r["id"] for r in svc("GET", "/rest/v1/listings?select=id&title=like.*load-*&limit=400")[1]]
            if not ids: break
            st, x = http("DELETE", URL + "/rest/v1/listings?id=in.(" + ",".join(ids) + ")", None, {"apikey": SRK, "Authorization": "Bearer " + SRK, "Prefer": "return=minimal"})
            if st >= 300: print("      removal:", st, str(x)[:200]); break
            removed += len(ids)
        svc("DELETE", "/rest/v1/listings?title=like.Insert%20probe*")
        left = int(sql("select count(*) from listings")); check("every added listing is removed again", left <= int(base), (left, base))
    done()
main()
