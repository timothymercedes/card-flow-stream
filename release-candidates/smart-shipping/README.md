# Smart Shipping: seller shipping profiles and the shipping ledger

Status: APPLIED LIVE Dec 19 2026 as migration 0265 (Owner approval Dec 19 2026 03:54 UTC; 34 checks re-run before applying; order, queue and notice fingerprints identical before and after). Shipping ledger lines are written by the app from payment, label purchase, carrier-confirmed label refund and full refund, for orders paid from Dec 19 2026 04:00 UTC only.

What it adds
- `seller_shipping_profiles`: one row per seller holding up to 20 saved shipping profiles and where they are assigned. A seller reads only their own row. Browsers cannot write: every save goes through the server, which checks each value.
- `shipping_ledger`: a permanent, append-only record of shipping money (buyer paid, postage bought, postage refunded, carrier change, seller-funded, promotion, bundle change, buyer refund, Owner-approved allocation). No browser can read or write it. `shipping_ledger_unassigned_cents` gives what is still unassigned on an order. Unassigned money is neither profit nor earnings.

What it does not do
- It replaces no live function, changes no order, moves no money and records no line by itself. Recording lines from checkout, label purchase and refunds is a separate step for the same release review.

Undo
- Production: `recovery.sql` (keeps every record), reversed by `recovery-undo.sql`.
- `rollback.sql` is rehearsal-only and refuses to run once a record exists.
