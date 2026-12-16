#!/usr/bin/env python3
"""Practical, safe speed check on the draft only (never the published site): server response time of the main public pages,
and the public Marketplace search under 40 simultaneous requests. Local sandbox figures; they are a regression guide, not a
measurement of the published site."""
import sys, os, json, time, statistics, urllib.request, concurrent.futures
sys.path.insert(0, os.path.dirname(__file__))
from common import *
def t(url, headers=None, body=None):
    a = time.time(); req = urllib.request.Request(url, headers=headers or {}, data=None if body is None else json.dumps(body).encode(), method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as r: n = len(r.read()); s = r.status
    except urllib.error.HTTPError as e: n = 0; s = e.code
    return s, (time.time() - a) * 1000, n
rows = []
for p in ["/", "/market", "/live", "/trending", "/bazaar", "/store", "/pickup", "/feed", "/auth", "/legal/tos"]:
    t("http://localhost:8080" + p); r = [t("http://localhost:8080" + p) for _ in range(5)]
    rows.append((p, r[0][0], statistics.median(x[1] for x in r), max(x[1] for x in r), r[0][2])); print(f"      {p:12} HTTP {r[0][0]}  median {rows[-1][2]:6.0f} ms  slowest {rows[-1][3]:6.0f} ms  {r[0][2]/1024:6.0f} KB")
check("every main page answers successfully", all(r[1] == 200 for r in rows), [(r[0], r[1]) for r in rows if r[1] != 200])
check("every main page's server answer has a median under 1.5 seconds in the sandbox", all(r[2] < 1500 for r in rows), [(r[0], round(r[2])) for r in rows if r[2] >= 1500])
H = {"apikey": ANON, "Content-Type": "application/json"}
call = lambda q: t(URL + "/rest/v1/rpc/search_marketplace", H, {"_query": q, "_department": "all", "_filters": {}, "_page": 1, "_limit": 40})
call("card")
with concurrent.futures.ThreadPoolExecutor(40) as ex: res = list(ex.map(call, ["card", "pokemon", "", "holo", "box"] * 8))
ms = sorted(x[1] for x in res); print(f"      search x40 at once: median {statistics.median(ms):.0f} ms, 95th {ms[int(len(ms)*0.95)-1]:.0f} ms, slowest {ms[-1]:.0f} ms, failures {sum(1 for x in res if x[0] != 200)}")
check("40 simultaneous Marketplace searches all succeed", all(x[0] == 200 for x in res), [x[0] for x in res if x[0] != 200][:5])
check("…with the 95th percentile under 2 seconds", ms[int(len(ms) * 0.95) - 1] < 2000, ms[-3:])
done()
