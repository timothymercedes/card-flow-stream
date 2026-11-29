"""Delete only this verification's synthetic rows through the local service API."""
import os
from pathlib import Path
import requests

BASE = "http://127.0.0.1:8001"
session = requests.Session()
key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
session.headers.update({"apikey": key, "Authorization": "Bearer " + key})
orders = [f"aaaa1122-0000-4000-8000-{n:012d}" for n in range(1, 7)]
users = [f"aaaa1122-1111-4000-8000-{n:012d}" for n in range(1, 3)]
order_filter = "in.(" + ",".join(orders) + ")"
user_filter = "in.(" + ",".join(users) + ")"
event_filter = "(event_id.eq.evt_isolated_remaining_fulfillment,event_id.like.evt_isolated_accounting_*)"

def delete(table, filters):
    response = session.delete(BASE + "/rest/v1/" + table, params=filters, timeout=20)
    response.raise_for_status()

delete("platform_revenue", {"order_id": order_filter})
delete("processed_webhook_events", {"provider": "eq.stripe", "or": event_filter})
delete("audit_logs", {"target_id": order_filter})
delete("audit_logs", {"actor_id": user_filter})
delete("orders", {"id": order_filter})
for user in users:
    response = session.delete(BASE + "/auth/v1/admin/users/" + user, timeout=20)
    if response.status_code != 404:
        response.raise_for_status()

for table, filters in [("orders", {"id": order_filter}),
                       ("platform_revenue", {"order_id": order_filter}),
                       ("profiles", {"id": user_filter}),
                       ("processed_webhook_events", {"or": event_filter}),
                       ("audit_logs", {"target_id": order_filter})]:
    response = session.get(BASE + "/rest/v1/" + table,
                           params={**filters, "select": "*"}, timeout=20)
    response.raise_for_status()
    remaining = len(response.json())
    if remaining:
        raise RuntimeError("Fixture cleanup incomplete for " + table)
    print("Cleanup verified:", table, "0 fixture rows")
Path("db/seed.sql").unlink(missing_ok=True)