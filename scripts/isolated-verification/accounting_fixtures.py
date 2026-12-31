"""Loads the made-up rows the nine isolated accounting tests expect, through the draft's own trusted data address
(the older psql loader in scripts/verify-marketplace-accounting.sh is refused by today's order rules)."""
import os, re, sys, json, urllib.request
sys.path.insert(0, "scripts/isolated-verification")
from lib import svc, http, URL
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]; H = {"apikey": KEY, "Authorization": "Bearer " + KEY}
src = open("scripts/verify-marketplace-accounting.sh").read()
def rows(table):
    m = re.search(r"INSERT INTO public\." + table + r"\(([^)]*)\) VALUES\n?(.*?);\n", src, re.S); cols = m.group(1).split(","); out = []
    for tup in re.findall(r"\((.*?)\)[,;]?\s*(?:\n|$)", m.group(2) + "\n"):
        vals = [v.strip() for v in re.findall(r"'(?:[^']|'')*'|[^,]+", tup)]
        out.append({c: (None if v == "NULL" else "now" if v == "now()" else v[1:-1] if v.startswith("'") else float(v) if "." in v else int(v)) for c, v in zip(cols, vals)})
    return out
for n, who in ((1, "buyer"), (2, "seller")):
    uid = f"aaaa1122-1111-4000-8000-{n:012d}"
    print("user", who, http("POST", URL + "/auth/v1/admin/users", {"id": uid, "email": f"accounting-{who}@example.com", "password": "DraftOnly-Accounting-2026!", "email_confirm": True}, H)[0])
for t in ("orders", "platform_revenue", "processed_webhook_events"):
    r = rows(t); s, b = svc("POST", "/rest/v1/" + t, r); print(t, len(r), s, "" if s < 300 else str(b)[:300])
