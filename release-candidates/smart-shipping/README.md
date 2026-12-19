# Smart Shipping: seller shipping profiles and the shipping ledger

Status: prepared and rehearsed (run.sh, 34 checks). NOT applied to the shared database. Waits for the Owner's release review.

What it adds
- `seller_shipping_profiles`: one row per seller holding up to 20 saved shipping profiles and where they are assigned. A seller reads only their own row. Browsers cannot write: every save goes through the server, which checks each value.
- `shipping_ledger`: a permanent, append-only record of shipping money (buyer paid, postage bought, postage refunded, carrier change, seller-funded, promotion, bundle change, buyer refund, Owner-approved allocation). No browser can read or write it. `shipping_ledger_unassigned_cents` gives what is still unassigned on an order. Unassigned money is neither profit nor earnings.

What it does not do
- It replaces no live function, changes no order, moves no money and records no line by itself. Recording lines from checkout, label purchase and refunds is a separate step for the same release review.

Undo
- Production: `recovery.sql` (keeps every record), reversed by `recovery-undo.sql`.
- `rollback.sql` is rehearsal-only and refuses to run once a record exists.
