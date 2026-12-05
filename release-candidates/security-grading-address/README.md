# Graded-certificate ownership + cancelled-order addresses (candidate, NOT applied)

Prepared Dec 5 2026 for scan items "Concurrent grading lookups can reassign another user's record" and
"Any signed-in seller can see canceled buyers' shipping addresses". Needs the owner's explicit approval.

Rehearsal: `run.sh` on a throwaway Postgres applies `apply.sql` twice, runs 31 scenarios, then `rollback.sql`
and 3 more checks. Result on Dec 5: ALL 34 CHECKS PASSED. The harness copies the live graded_cards table,
grants and policies exactly; for orders it copies only the address columns, the participant read rule and the
seller address guard, NOT the ~30 other live order triggers.

## What apply.sql changes
graded_cards (0 rows live)
- Removes all access for signed-out visitors (they held read/insert/update/delete).
- Removes member INSERT and UPDATE; drops policies "graded cards owner insert" and "graded cards owner update".
  Members keep reading and deleting their own row. Only the server writes.
- New trigger `graded_cards_ownership_guard`: owner, grader and certificate number can never change, for any
  caller including the server; a certificate can only sit on its owner's own Vault card.

orders
- New table `order_address_archive` (name, street, city, postal code). Read: owner, admins, and the buyer of
  that order. No member writes.
- New trigger `zzz_orders_archive_address` (runs after every existing order guard): when an order is cancelled
  or its payment is cancelled/refunded, those four fields move to the archive and are cleared on the order.
  State and country stay on the order. Paid, shipped and unpaid orders are untouched.
- `backfill.sql` (separate approval) does the same for orders cancelled or refunded earlier (4 on Dec 5).

## Before applying
- Rehearse `zzz_orders_archive_address` against a copy of the real orders table (all triggers) in a draft.
- App follow-up needed in the same release: buyer order list, admin order screens and dispute screens must read
  cancelled/refunded addresses from the archive instead of the order.
- Not covered: sellers can also read the address on an order that was never paid (awaiting payment).
