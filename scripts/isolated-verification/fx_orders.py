import sys; sys.path.insert(0, "scripts/isolated-verification")
from lib import *
s = state(); P = s["people"]; O = s.setdefault("orders", {})
def order(key, title, amount, ship, buyer="buyer", extra=None):
    if key in O: return O[key]
    b = P[buyer]["id"]
    row = must(*svc("POST", "/rest/v1/orders", {"buyer_id": b, "seller_id": P["seller"]["id"], "title": title, "amount": amount, "shipping_amount": ship, "ship_name": "Iso Buyer", "ship_address": "1 Centre St", "ship_city": "New York", "ship_state": "NY", "ship_zip": "10007", "ship_country": "US", **(extra or {})}))[0]
    st, body = svc("PATCH", f"/rest/v1/orders?id=eq.{row['id']}", {"payment_status": "paid", "paid_at": "now()", "stripe_payment_intent_id": f"pi_isolated_{key}"})
    print(key, row["id"], row.get("order_number"), "paid->", st, str(body)[:200] if st >= 300 else "")
    O[key] = row["id"]; save(s); return row["id"]
order("tracked", "ISO tracked item - graded slab", 45, 6.5)
order("untracked", "ISO untracked item - raw card", 6, 0.8)
order("cancel", "ISO order to cancel", 12, 4)
order("refund", "ISO order to refund", 18, 4)
order("help", "ISO order with help request", 22, 4, buyer="buyer2")
print(sql("select order_number, title, status, payment_status, shipping_status, shipping_due_at, payout_eligible_at, commission_rate, seller_payout_amount, delivery_choice from public.orders order by created_at"))
