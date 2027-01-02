# Order postage privacy (Jan 2 2027) — NOT APPLIED, needs the Owner's approval

What it does: signed-in members can no longer read `label_cost_cents` or `shipping_margin_cents` from `orders`
(`schema.sql`). It also replaces the two steps behind the Owner's address-protection switch on Launch Readiness
(`order_address_lock_apply`, `order_address_lock_release`, migration 0229), which would otherwise hand both columns
back: switching on now grants the member column list without them, and switching off reopens every column except
them. No row, row rule, trigger or other column changes; the switch steps stay server-only.

Why: on the live database both columns were readable by the buyer and the seller of an order (read-only check,
Jan 2 2027: column grant to `authenticated`; 0 orders hold a value today, so nothing has leaked yet).

Order of work: publish the screens that no longer list the two columns FIRST (a screen that still lists them has
its whole order read refused), then apply. A browser tab left open on the older version must be reloaded.

Who still reads them: the server (accounting, reconciliation, Owner Finance, sale evidence for the Owner) and the
owner accounting functions. Staff browsers read these figures only through those server screens.

Undo: `rollback.sql` (one GRANT and the two switch steps exactly as in 0229, proven against hashes read from the
live database in `live-hashes.txt`; changes no row).

Rehearsal: `run.sh` on a throwaway local database built from the structure snapshot, invented rows with non-empty
values; `rehearsal-output.txt` — 39 checks, including the switch off and on again: buyer, seller, unrelated member, administrator browser, signed-out
visitor, filter/sort/sum/update-returning/whole-record/nested reads refused; ordinary order reads, updates, the
server and the stored figures unchanged; undo restores the earlier state.

Not covered here: signed-out visitors hold a table-wide read grant on orders but no row rule, so they see no rows.
