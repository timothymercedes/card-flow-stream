# Buyer address privacy on orders — APPLIED LIVE (Dec 16 2026, migration 0243, Owner request)

The column lock is on: members cannot read ship_name, ship_address, ship_city, ship_zip or label_purchase_started_at from orders.
Switch back with `SELECT public.order_address_lock_release();` (nothing is deleted either way).

Scan item "Any signed-in seller can see cancelled buyers' shipping addresses", plus the owner's Dec 5 2026 request
to cover orders that were never paid.

## Why sellers can read these addresses today
The row rule "Order participants view" lets the buyer and the seller read the whole order row, and a row rule
cannot hide single columns. The address is written on the order when it is created (before payment), so the seller
can read it for unpaid, failed, cancelled and refunded orders. The "Hidden" label on the seller screen is cosmetic.

## Why the earlier idea (move the address to an archive) was dropped
Rehearsed on the full copy it fails: ship_name, ship_address, ship_city and ship_zip are required (NOT NULL) on the
live table, so blanking them is rejected. It also could not cover unpaid orders, because checkout needs the address
on the order to work out tax and shipping.

## The rule
Name, street, city and postal code are readable by: the buyer of the order (always); the owner and administrators
(always); the seller only while the order was paid and is neither cancelled nor fully refunded (payment state paid,
partial_refund, disputed, chargeback or chargeback_lost). State and country stay visible for tax and packing.
No address is moved, copied or deleted, and no trigger or row rule on orders changes.

## Files and order of release
1. `apply-1-address-function.sql` — adds `order_addresses(uuid[])`. Additive; safe with the published site.
2. Publish the updated screens (they use the function, and fall back to the old read while it is missing).
3. `apply-2-column-lock.sql` — signed-in members lose direct read of the four columns. Applying this before step 2
   breaks the published order screens, because they still read whole orders.
`rollback.sql` undoes both.

## Rehearsal
`run.sh` (non-root, throwaway Postgres) builds a structure-only copy of the live database read on Dec 5 2026: all
261 tables (columns, defaults, unique rules), 464 database functions, and for orders the exact constraints,
31 triggers, 7 row rules, privileges and 106 columns. No live rows are copied; 14 invented orders cover every state,
including those of the four live cancelled/refunded orders. Result on Dec 5 2026: ALL 52 CHECKS PASSED
(today's problem shown, step 1, step 2 applied twice, existing seller/buyer/server workflows, rollback).

## Review of the existing order rules
- 7 row rules: unchanged. The two that re-read the order (buyer and seller update rules) only use columns that stay
  readable.
- 31 triggers: 23 run with the database owner's rights and are unaffected; the 8 that run with the member's rights
  only compare old and new values and never read the closed columns from the table.
- 3 other member-run functions touch orders (dispute hold, insurance sync, queue sale guard): none reads an address.
- Server code uses the service credential and is unaffected. Views on orders run with the owner's rights.

## Not covered by the rehearsal
- Live updates: the hosted realtime service is expected to drop the closed columns from what members receive; this
  cannot be reproduced locally and must be checked right after step 2.
- Triggers on other tables are not in the copy (only their tables and functions).
- Signed-out visitors keep their table privilege; row rules already return them no orders.
- After step 2, a column added to orders is unreadable by members until the grant block in apply-2 is run again.

## Found along the way (not changed)
- The admin screen's direct "cancel" and "mark refunded" on orders change nothing unless the administrator is the
  buyer or seller: no row rule lets staff edit orders, and "refunded" is not an allowed order status.
