#!/usr/bin/env python3
"""Launch readiness: carrier (Shippo) checks in TEST mode only. Refuses a live key. No real label, no real money."""
import os, sys, json, urllib.request, urllib.error
K = os.environ.get("SHIPPO_API_KEY", "")
if not K.startswith("shippo_test_"): sys.exit("REFUSED: the stored carrier key is not a test key; this script never uses a live key")
res = []
def call(method, path, body=None):
    req = urllib.request.Request("https://api.goshippo.com" + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={"Authorization": "ShippoToken " + K, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=40) as r: return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try: return e.code, json.load(e)
        except Exception: return e.code, {}
def check(name, ok, detail=""): res.append(ok); print(("PASS  " if ok else "FAIL  ") + name + (" — " + detail if detail else ""))
frm = {"name": "Test Seller", "street1": "215 Clayton St", "city": "San Francisco", "state": "CA", "zip": "94117", "country": "US", "phone": "4155550100", "email": "seller@example.com"}
to = {"name": "Test Buyer", "street1": "1 Centre St", "city": "New York", "state": "NY", "zip": "10007", "country": "US", "phone": "2125550100", "email": "buyer@example.com"}
parcel = {"length": "9", "width": "6", "height": "1", "distance_unit": "in", "weight": "4", "mass_unit": "oz"}
s, sh = call("POST", "/shipments/", {"address_from": frm, "address_to": to, "parcels": [parcel], "async": False})
rates = sh.get("rates", []) if isinstance(sh, dict) else []
check("a shipment quote is created in test mode", s in (200, 201) and sh.get("test") is True, f"status {s}, test={sh.get('test')}")
check("carrier rates come back for a small package", len(rates) > 0, f"{len(rates)} rates; cheapest ${min((float(r['amount']) for r in rates), default=0):.2f}")
usps = sorted([r for r in rates if r.get("provider") == "USPS"], key=lambda r: float(r["amount"]))
if usps:
    s, tx = call("POST", "/transactions/", {"rate": usps[0]["object_id"], "label_file_type": "PDF", "async": False})
    check("a TEST label is issued (not a real label)", s in (200, 201) and tx.get("status") == "SUCCESS" and tx.get("test") is True and bool(tx.get("label_url")), f"status {tx.get('status')}, test={tx.get('test')}, tracking {tx.get('tracking_number')}, ${usps[0]['amount']} {usps[0]['servicelevel'].get('name')}")
    if tx.get("object_id"):
        s, rf = call("POST", "/refunds/", {"transaction": tx["object_id"], "async": False})
        check("the test label can be voided", s in (200, 201) and rf.get("status") in ("QUEUED", "PENDING", "SUCCESS"), f"refund {rf.get('status')}")
else: check("a USPS rate is available to issue a test label", False, "no USPS rate returned")
s, bad = call("POST", "/shipments/", {"address_from": frm, "address_to": {**to, "zip": "00000", "street1": "No Such Street 99999", "city": "Nowhere"}, "parcels": [parcel], "async": False})
check("an undeliverable address returns no usable rate or a carrier message", s >= 400 or not bad.get("rates") or bool(bad.get("messages")), f"status {s}, rates {len(bad.get('rates', []))}")
s, tr = call("GET", "/tracks/shippo/SHIPPO_DELIVERED")
check("carrier tracking answers with a delivered status for the test tracking number", s == 200 and (tr.get("tracking_status") or {}).get("status") == "DELIVERED", f"status {(tr.get('tracking_status') or {}).get('status')}")
print(f"\n{sum(res)} passed, {len(res) - sum(res)} failed"); sys.exit(0 if all(res) else 1)
