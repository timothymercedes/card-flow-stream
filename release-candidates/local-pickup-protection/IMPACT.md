# Impact review — Local Pickup Protection candidate (Dec 10 2026, NOT applied live)

## What it replaces in the live database
Exactly two existing steps (both from migration 0191); everything else is new:
- `pickup_handoff_status` — shows the buyer's code only after Accept Item, while the code is unexpired and nothing blocks the handover.
- `confirm_pickup_handoff` — refuses unless the order is a protected pickup with every prerequisite met; code expires.
`register_pickup_order` is kept unchanged. Live copies match `live-hashes.txt` (re-read Dec 10 2026 20:16 UTC).

## Everything that depends on those two steps
`src/lib/pickupHandoff.server.ts` -> `pickupHandoff.functions.ts` -> `PickupHandoffPanel` -> Buyer Orders (`/orders`), Seller Hub (`/store`) and the new `/pickup` card. Nothing else calls them.
No code calls `register_pickup_order` or `pickup_begin`, and the live database holds 0 pickup records, so no existing order changes behaviour.
Known behaviour change: an order registered the old way (code only, no protection record) could no longer be completed with a code (`not_protected`). None exist.

## What is proven unchanged (run.sh)
- A before/after snapshot of every function, column, trigger, access rule and table permission in the rehearsal base: all 225 pre-existing items identical except the two steps above.
- No trigger or access rule is added to any existing table (orders, payouts, shipping, listings).
- The rehearsal base holds the payout protection, envelope release and pickup-code structure only. Marketplace checkout, Live auction settlement and commission functions are not in the base; they are untouched because the package adds nothing to their tables and replaces none of their functions (checked by name against schema.sql), not because they were executed here.

## Server-side off switch
`pickup_programme_enabled()` is the single switch (off by default). The Owner decided on Dec 10 2026 that switching off blocks new pickups only; already-paid pickups must finish normally. While off:
- refuse: `pickup_begin` and `seller_debt_add`;
- allow for an already-registered paid pickup: propose/answer appointment, live check, address release, check-in, Accept Item and handover completion;
- change nothing: `recover_seller_debt` returns the full earnings as payable, `seller_withdrawal_allowed` is true, `compensation_reserve` holds 0, `assess_seller_verification_fee` assesses nothing;
- still allowed: reports (unsafe, no-show, reject), staff decisions, releasing wallet holds, refunds restoring credit.
Browsers hold no permission on any table or step; the app reaches them only through server functions that pass the verified member. `recovery.sql` revokes only the two new-pickup entry points and leaves the existing-pickup completion steps available to the trusted server.

## Rehearsal (184 checks with `APP_TEST=1 bash run.sh`; 148 without the app flow)
Positive, negative, security and money checks in scenarios.sql; the app's own server module (`src/lib/pickupCenter.server.ts`) run through a private data service in app-flow.ts (36 checks: full buyer/seller flow, address timing, outsiders refused, Admin vs Owner limits, fund and wallet identities, off switch). A complete paid pickup — appointment, live checks, address, arrivals, Accept Item, 15-minute code and handover — is rehearsed while new pickups are switched off.

## Recovery
`recovery.sql` blocks new pickups and keeps every record while leaving paid-pickup completion available (fingerprint compared); `recovery-undo.sql` reverses it; `rollback.sql` is rehearsal-only and refuses when records exist.

## Not covered yet
Simultaneous requests; checkout, payout and refund code calling these steps; Marketplace/Live settlement executed against the package; liveness provider; tax by pickup place; listing pickup options; Shipping Reserve; reminders; expiry sweep.
