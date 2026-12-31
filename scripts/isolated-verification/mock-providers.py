"""Loopback imitation of the postage and payment services for the sealed verification copy. Holds no credentials, contacts nothing,
moves no money and buys no postage. Every request is written to /tmp/verify/mock.log. POST /_control sets one-shot failures."""
import json, sys, uuid, time, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qsl
LOG = "/tmp/verify/mock.log"; PLATFORM = "acct_1TTpKjEFKvOVcKUh"
S = {"shipments": {}, "stripe": {}, "fail": {}, "n": 0}; LOCK = threading.Lock()
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")
def log(*a): open(LOG, "a").write(json.dumps([time.strftime("%H:%M:%S"), *a], default=str)[:1500] + "\n")
def nest(pairs):
    out = {}
    for k, v in pairs:
        parts = k.replace("]", "").split("["); d = out
        for p in parts[:-1]: d = d.setdefault(p, {})
        d[parts[-1]] = v
    return out
def take_fail(key):
    with LOCK:
        n = S["fail"].get(key, 0)
        if n > 0: S["fail"][key] = n - 1; return True
    return False
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype="application/json"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(raw))); self.send_header("Request-Id", "req_iso_" + uuid.uuid4().hex[:10]); self.end_headers(); self.wfile.write(raw)
    def body(self):
        n = int(self.headers.get("Content-Length") or 0); raw = self.rfile.read(n).decode() if n else ""
        if "json" in (self.headers.get("Content-Type") or ""): return json.loads(raw or "{}")
        return nest(parse_qsl(raw, keep_blank_values=True))
    def do_GET(self): self.route("GET")
    def do_POST(self): self.route("POST")
    def do_DELETE(self): self.route("DELETE")
    def route(self, m):
        u = urlparse(self.path); path = u.path; b = self.body() if m == "POST" else {}
        q = nest(parse_qsl(u.query))
        try:
            if path == "/_control":
                S["fail"].update(b.get("fail", {})); log("CONTROL", b); return self.send(200, {"ok": True, "fail": S["fail"]})
            if path == "/_seed":
                S["stripe"][b["id"]] = b; log("SEED", b["id"]); return self.send(200, {"ok": True})
            if path == "/_complete":
                st = S["stripe"]; cs = st[b["session"]]; pid = cs["_payment_intent_data"]; amt = int(b.get("amount") or cs["amount_total"]); now = int(time.time())
                tag = uuid.uuid4().hex[:18]; fee = round(amt * 0.029) + 30
                txn = {"id": "txn_iso" + tag, "object": "balance_transaction", "amount": amt, "fee": fee, "net": amt - fee, "currency": "usd", "fee_details": [{"amount": fee, "type": "stripe_fee", "currency": "usd"}]}
                ch = {"id": "ch_iso" + tag, "object": "charge", "amount": amt, "amount_captured": amt, "amount_refunded": 0, "currency": "usd", "status": "succeeded", "paid": True, "captured": True, "refunded": False, "livemode": False, "payment_intent": "pi_iso" + tag, "balance_transaction": txn["id"], "transfer": None, "transfer_group": pid.get("transfer_group"), "refunds": {"object": "list", "data": [], "has_more": False}, "payment_method_details": {"type": "card", "card": {"brand": "visa", "last4": "4242"}}}
                pi = {"id": "pi_iso" + tag, "object": "payment_intent", "amount": amt, "amount_received": amt, "currency": "usd", "status": "succeeded", "livemode": False, "latest_charge": ch["id"], "created": now, "metadata": pid.get("metadata") or cs.get("metadata") or {}, "transfer_group": pid.get("transfer_group"), "transfer_data": pid.get("transfer_data"), "on_behalf_of": pid.get("on_behalf_of"), "application_fee_amount": (int(pid["application_fee_amount"]) if pid.get("application_fee_amount") else None), "customer": cs.get("customer"), "payment_method": "pm_isoCard4242", "payment_method_types": ["card"], "capture_method": pid.get("capture_method", "automatic")}
                for o in (txn, ch, pi): st[o["id"]] = o
                cs.update(status="complete", payment_status="paid", payment_intent=pi["id"]); log("COMPLETE", cs["id"], pi["id"], amt)
                return self.send(200, {"session": cs, "payment_intent": pi, "charge": ch})
            if path == "/_state": return self.send(200, {"shipments": S["shipments"], "stripe": S["stripe"]})
            if path.startswith("/files"): log("FILE", path); return self.send(200, PNG, "image/png")
            if path.startswith("/easypost/v2"): return self.easypost(m, path[len("/easypost/v2"):], b)
            if path.startswith("/stripe/v1"): return self.stripe(m, path[len("/stripe/v1"):], b, q)
            log("UNHANDLED", m, path); return self.send(404, {"error": {"message": "stand-in: unknown path"}})
        except Exception as e:
            log("ERROR", m, path, repr(e)); return self.send(500, {"error": {"message": "stand-in error " + repr(e)[:200]}})
    def easypost(self, m, p, b):
        log("EASYPOST", m, p, b if m == "POST" else "")
        parts = [x for x in p.split("/") if x]
        if take_fail("easypost"): return self.send(503, {"error": {"message": "stand-in: carrier service unavailable"}})
        if parts == ["addresses"] and m == "POST":
            ad = dict(b.get("address") or {}); bad = "INVALID" in str(ad.get("street1", "")).upper()
            ad.update(id="adr_" + uuid.uuid4().hex[:20], object="Address", verifications={"delivery": {"success": not bad, "errors": ([{"message": "Address not found"}] if bad else []), "details": {}}}); return self.send(201, ad)
        if parts == ["shipments"] and m == "POST":
            sh = b.get("shipment", b); sid = "shp_" + uuid.uuid4().hex[:24]; to = dict(sh.get("to_address") or {}); letter = (sh.get("parcel") or {}).get("predefined_package") == "Letter"
            to["verifications"] = {"delivery": {"success": True, "errors": []}}
            rates = [{"id": "rate_" + uuid.uuid4().hex[:20], "carrier": "USPS", "service": "First", "rate": "0.73", "delivery_days": 4}] if letter else [
                {"id": "rate_" + uuid.uuid4().hex[:20], "carrier": "USPS", "service": "GroundAdvantage", "rate": "4.85", "delivery_days": 3},
                {"id": "rate_" + uuid.uuid4().hex[:20], "carrier": "USPS", "service": "Priority", "rate": "8.40", "delivery_days": 2}]
            o = {"id": sid, "object": "Shipment", "mode": "test", "reference": sh.get("reference"), "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "to_address": to, "from_address": sh.get("from_address"), "parcel": sh.get("parcel"), "options": sh.get("options") or {}, "rates": rates, "selected_rate": None, "tracking_code": None, "postage_label": None, "tracker": None, "fees": [], "refund_status": None, "insurance": None}
            S["shipments"][sid] = o; return self.send(201, o)
        if len(parts) >= 2 and parts[0] == "shipments" and parts[1] in S["shipments"]:
            o = S["shipments"][parts[1]]
            if len(parts) == 2 and m == "GET": return self.send(200, o)
            if len(parts) == 3 and parts[2] == "buy":
                if o["postage_label"]: return self.send(422, {"error": {"code": "SHIPMENT.POSTAGE.EXISTS", "message": "Postage already exists for this shipment."}})
                rid = (b.get("rate") or {}).get("id"); rate = next((r for r in o["rates"] if r["id"] == rid), None)
                if not rate: return self.send(422, {"error": {"message": "stand-in: rate not found"}})
                with LOCK: S["n"] += 1; n = S["n"]
                code = "94001" + str(10**16 + n)
                o.update(selected_rate=rate, tracking_code=code, insurance=b.get("insurance"), postage_label={"label_url": f"https://easypost-files.s3.us-west-2.amazonaws.com/files/postage_label/iso/{o['id']}.png"}, tracker={"id": "trk_" + uuid.uuid4().hex[:20], "public_url": None, "status": "pre_transit"}, fees=[{"type": "LabelFee", "amount": "0.00"}, {"type": "PostageFee", "amount": rate["rate"]}])
                return self.send(200, o)
            if len(parts) == 3 and parts[2] == "refund": o["refund_status"] = "submitted"; return self.send(200, o)
        log("UNHANDLED", "easypost", m, p); return self.send(404, {"error": {"message": "stand-in: not imitated"}})
    def stripe(self, m, p, b, q):
        log("STRIPE", m, p, b if m == "POST" else q, {"acct": self.headers.get("Stripe-Account"), "idem": self.headers.get("Idempotency-Key")})
        parts = [x for x in p.split("/") if x]; st = S["stripe"]; now = int(time.time())
        if parts and parts[0] in ("checkout", "tax") and len(parts) > 1: parts = [parts[0] + "_" + parts[1]] + parts[2:]
        idem0 = self.headers.get("Idempotency-Key")
        if m == "POST" and idem0 and ("idem:" + idem0) in st and not take_fail("__never__"): return self.send(200, st["idem:" + idem0])
        def keep(o):
            st[o["id"]] = o
            if m == "POST" and idem0: st["idem:" + idem0] = o
            return self.send(200, o)
        if parts and parts[0] == "tax_calculations":
            if m == "POST" and len(parts) == 1:
                if take_fail("tax"): return self.send(503, {"error": {"message": "stand-in: tax service unavailable"}})
                RATE = 0.08875; brk = lambda amt, tax: [{"amount": tax, "jurisdiction": {"country": "US", "state": "NY", "level": "state", "display_name": "New York"}, "sourcing": "destination", "tax_rate_details": {"display_name": "Sales Tax", "percentage_decimal": "8.875", "tax_type": "sales_tax"}, "taxability_reason": "standard_rated", "taxable_amount": amt}]
                items = []; total = 0; tax_total = 0
                for k, li in sorted((b.get("line_items") or {}).items()):
                    amt = int(li.get("amount") or 0); tax = round(amt * RATE); total += amt; tax_total += tax
                    items.append({"id": "tax_li_iso" + uuid.uuid4().hex[:14], "object": "tax.calculation_line_item", "amount": amt, "amount_tax": tax, "reference": li.get("reference"), "tax_behavior": "exclusive", "tax_code": li.get("tax_code") or "txcd_99999999", "quantity": int(li.get("quantity") or 1), "livemode": False, "tax_breakdown": brk(amt, tax)})
                sc = b.get("shipping_cost") or {}; samt = int(sc.get("amount") or 0); stax = round(samt * RATE)
                o = {"id": "taxcalc_iso" + uuid.uuid4().hex[:18], "object": "tax.calculation", "currency": b.get("currency", "usd"), "livemode": False, "amount_total": total + samt + tax_total + stax, "tax_amount_exclusive": tax_total + stax, "tax_amount_inclusive": 0, "customer_details": b.get("customer_details"), "expires_at": now + 86400 * 30, "tax_date": now,
                     "line_items": {"object": "list", "data": items, "has_more": False, "url": "/v1/tax/calculations/x/line_items"}, "shipping_cost": ({"amount": samt, "amount_tax": stax, "tax_behavior": "exclusive", "tax_code": "txcd_92010001", "tax_breakdown": brk(samt, stax)} if sc else None),
                     "tax_breakdown": [{"amount": tax_total + stax, "inclusive": False, "tax_rate_details": {"country": "US", "state": "NY", "percentage_decimal": "8.875", "tax_type": "sales_tax"}, "taxability_reason": "standard_rated", "taxable_amount": total + samt}]}
                return keep(o)
            o = st.get(parts[1]) if len(parts) > 1 else None
            if not o: return self.send(404, {"error": {"message": "stand-in: no such calculation"}})
            return self.send(200, o["line_items"] if len(parts) == 3 else o)
        if parts and parts[0] == "tax_transactions":
            if m == "POST": return keep({"id": "tax_iso" + uuid.uuid4().hex[:18], "object": "tax.transaction", "livemode": False, "type": "reversal" if parts[-1] == "create_reversal" else "transaction", "reference": b.get("reference"), "created": now, "currency": "usd", "metadata": b.get("metadata") or {}})
            return self.send(200, st.get(parts[1]) or {"id": parts[1], "object": "tax.transaction"})
        if parts and parts[0] == "checkout_sessions":
            if m == "POST" and len(parts) == 1:
                if take_fail("checkout"): return self.send(503, {"error": {"message": "stand-in: checkout unavailable"}})
                lis = []; total = 0
                for k, li in sorted((b.get("line_items") or {}).items()):
                    pd = li.get("price_data") or {}; unit = int(pd.get("unit_amount") or 0); qty = int(li.get("quantity") or 1); total += unit * qty
                    lis.append({"id": "li_iso" + uuid.uuid4().hex[:14], "object": "item", "amount_total": unit * qty, "amount_subtotal": unit * qty, "quantity": qty, "description": (pd.get("product_data") or {}).get("name"), "price": {"unit_amount": unit, "currency": pd.get("currency", "usd"), "product": {"name": (pd.get("product_data") or {}).get("name"), "metadata": (pd.get("product_data") or {}).get("metadata") or {}}}})
                sid = "cs_test_iso" + uuid.uuid4().hex[:24]
                o = {"id": sid, "object": "checkout.session", "livemode": False, "status": "open", "payment_status": "unpaid", "mode": b.get("mode", "payment"), "ui_mode": b.get("ui_mode"), "client_secret": sid + "_secret_isolated", "url": None, "amount_total": total, "amount_subtotal": total, "currency": "usd", "payment_intent": None, "customer": b.get("customer"), "customer_email": b.get("customer_email"), "metadata": b.get("metadata") or {}, "client_reference_id": b.get("client_reference_id"), "return_url": b.get("return_url"), "expires_at": int(b.get("expires_at") or now + 1800), "created": now, "total_details": {"amount_tax": 0, "amount_shipping": 0, "amount_discount": 0}, "_line_items": lis, "_payment_intent_data": b.get("payment_intent_data") or {}, "_request": b}
                return keep(o)
            o = st.get(parts[1]) if len(parts) > 1 else None
            if not o: return self.send(404, {"error": {"type": "invalid_request_error", "code": "resource_missing", "message": "stand-in: no such session"}})
            if len(parts) == 3 and parts[2] == "line_items": return self.send(200, {"object": "list", "data": o["_line_items"], "has_more": False})
            if len(parts) == 3 and parts[2] == "expire":
                if o["status"] == "open": o["status"] = "expired"
            return self.send(200, o)
        if parts == ["account"]: return self.send(200, {"id": PLATFORM, "object": "account", "charges_enabled": True, "payouts_enabled": True, "details_submitted": True})
        kind = parts[0] if parts else ""
        if take_fail(kind): return self.send(402, {"error": {"type": "invalid_request_error", "code": "balance_insufficient", "message": "stand-in: simulated provider refusal"}})
        idem = self.headers.get("Idempotency-Key")
        if m == "POST" and idem and ("idem:" + idem) in st: return self.send(200, st["idem:" + idem])
        prefix = {"payouts": "po", "transfers": "tr", "refunds": "re", "payment_intents": "pi", "customers": "cus", "accounts": "acct", "account_links": "al", "checkout": "cs", "setup_intents": "seti", "charges": "ch", "payment_methods": "pm", "balance_transactions": "txn", "disputes": "dp"}.get(kind)
        if kind == "balance": return self.send(200, {"object": "balance", "livemode": False, "available": [{"amount": 500000, "currency": "usd"}], "pending": [{"amount": 0, "currency": "usd"}], "instant_available": [{"amount": 500000, "currency": "usd"}]})
        if prefix is None: log("UNHANDLED", "stripe", m, p); return self.send(404, {"error": {"type": "invalid_request_error", "message": "stand-in: not imitated " + p}})
        if m == "POST" and len(parts) == 1:
            oid = prefix + "_iso" + uuid.uuid4().hex[:18]; num = {k: (int(v) if isinstance(v, str) and v.isdigit() and k in ("amount", "application_fee_amount") else v) for k, v in b.items()}
            status = {"payouts": "paid", "refunds": "succeeded", "payment_intents": "requires_payment_method"}.get(kind)
            o = {"id": oid, "object": kind.rstrip("s"), "created": now, "livemode": False, "currency": "usd", **num, **({"status": status} if status else {}), **({"charges_enabled": True, "payouts_enabled": True, "details_submitted": True, "capabilities": {"transfers": "active", "card_payments": "active"}, "requirements": {"currently_due": [], "past_due": [], "disabled_reason": None}} if kind == "accounts" else {}), **({"arrival_date": now + 86400, "method": b.get("method", "standard")} if kind == "payouts" else {}), **({"reversals": {"data": []}, "amount_reversed": 0} if kind == "transfers" else {})}
            st[oid] = o
            if idem: st["idem:" + idem] = o
            return self.send(200, o)
        if len(parts) == 1 and m == "GET": return self.send(200, {"object": "list", "has_more": False, "url": "/v1/" + kind, "data": [o for k, o in st.items() if k.startswith(prefix + "_")][:20]})
        if len(parts) == 2 and parts[1] == "search" and m == "GET":
            import re as _re
            want = _re.findall(r"'([^']+)'", q.get("query", "")); want = want[-1] if want else None
            data = [o for k, o in st.items() if k.startswith(prefix + "_") and want and want in json.dumps(o.get("metadata") or {})]
            return self.send(200, {"object": "search_result", "data": data, "has_more": False, "url": "/v1/" + kind + "/search", "next_page": None})
        if len(parts) >= 2:
            o = st.get(parts[1])
            if o is None and kind == "accounts": o = {"id": parts[1], "object": "account", "type": "custom", "country": "US", "charges_enabled": True, "payouts_enabled": True, "details_submitted": True, "capabilities": {"transfers": "active", "card_payments": "active"}, "requirements": {"currently_due": [], "past_due": [], "eventually_due": [], "disabled_reason": None}, "settings": {"payouts": {"schedule": {"interval": "manual"}}}, "external_accounts": {"object": "list", "data": [{"id": "ba_iso1", "object": "bank_account", "last4": "6789", "bank_name": "STAND-IN BANK", "default_for_currency": True, "currency": "usd", "status": "new"}]}}; st[parts[1]] = o
            if o is None: return self.send(404, {"error": {"type": "invalid_request_error", "code": "resource_missing", "message": "stand-in: no such object"}})
            if m == "POST" and len(parts) == 2: o.update(b)
            if len(parts) == 3 and parts[2] == "reversals" and m == "POST":
                r = {"id": "trr_iso" + uuid.uuid4().hex[:16], "object": "transfer_reversal", "amount": int(b.get("amount") or o.get("amount") or 0), "transfer": o["id"], "created": now}; o.setdefault("reversals", {"data": []})["data"].append(r); o["amount_reversed"] = o.get("amount_reversed", 0) + r["amount"]; return self.send(200, r)
            if len(parts) == 3 and parts[2] == "external_accounts": return self.send(200, o.get("external_accounts") or {"object": "list", "data": []})
            if len(parts) == 3 and parts[2] == "cancel": o["status"] = "canceled"
            return self.send(200, o)
        return self.send(404, {"error": {"message": "stand-in: not imitated"}})
ThreadingHTTPServer(("127.0.0.1", 8099), H).serve_forever()
