**APPLIED LIVE Dec 29 2026 (migration 0299, Owner-authorized, body identical to apply.sql; live preflight fingerprints matched immediately before).**

# Overdue shipments, refunds due and staff notices — rehearsed, NOT applied

Adds one table (`order_staff_exceptions`), six functions and two triggers. Replaces nothing that exists.

- **A case opens once** when a paid, unshipped order passes its own ship-by time (`orders.shipping_due_at`, set by the existing rule: three business days after payment), or when a paid order is cancelled without a refund. Local Pickup orders, test fixtures, unpaid orders, failed payments and orders inside their ship-by time are never cases. PB Bazaar supplier orders live in their own tables and keep their own exception queue.
- **A case closes itself** the moment the order ships (status, shipped time, first carrier scan or drop-off scan), is cancelled, is refunded or gets a later ship-by time; if a moved ship-by time later passes, a new case opens. An Owner or Admin can close one by hand with a note, after entering their personal staff code, never on an order they bought or sold; that is written to the administration history.
- **Staff notices:** one in-app notice per new case, and one when a buyer or seller asks PullBid Live to step in, to owners and administrators only, through the existing notice step (each person's own notification choices apply). No notice is repeated. Push delivery was not exercised.
- The hourly shipping job calls `order_exceptions_sweep`; until this is applied the app skips it and hides the queue.
- A fault in this feature can never stop an order from being saved.

**Evidence (`bash run.sh`):** the notice step, its checks and the cancellation guard are byte-identical copies of live (hashes in `live-hashes.txt`); 55 checks pass, covering every rule above with realistic roles (buyer, seller, administrator who also sells, owner, administrator, support, administrator with notices off); switch-off keeps every case and lets orders save; full removal refuses while cases exist.

**Preflight on live:** `preflight.sql` with `notice_md5=48bdff70f1229d1c3a3e9aae49126db5`.
**Switch off in production:** `recovery.sql` (keeps records; `recovery-undo.sql` reverses it). `rollback.sql` is rehearsal-only.

**Effect on applying (live data read Dec 29 2026):** no order is past its ship-by time; one cancelled paid order has not been refunded and will appear as one "refund due" case with one notice to the owner and each administrator who has system notices on.
