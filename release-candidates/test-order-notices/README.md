# test-order-notices

**Status: APPLIED LIVE Dec 26 2026 as migration 0294, Owner-approved, body identical to schema.sql.**

## Why
The payment regression script creates a fixture order ("Sandbox regression …") on the signed-in account in the
shared database. One fixture from Nov 27 2026 was left behind when a run stopped early; the database then sent that
account a real "expired due to non-payment" notice (Nov 28) and a real "was cancelled" notice (Dec 26).

## What changes
Three existing functions get one extra condition each: `notify_order_status`, `notify_buyer_on_prep_change`,
`reconcile_stale_payments`. An order whose buyer is its own seller and that belongs to no listing and no show sends
no buyer notice. Its status still changes exactly as before. No table, column, grant or record is added or removed.
A genuine purchase is never such an order: members cannot buy their own items and every real sale has a listing or a show.

## Proof
`bash run.sh` (throwaway local Postgres, structure-only copy; the shared database is never contacted): 33 checks,
see rehearsal-output.txt. The functions replaced are checked against hashes read from the shared database
(live-hashes.txt) before the package and again after the undo.

## Undo
`rollback.sql` restores the three functions byte for byte and removes no record.
