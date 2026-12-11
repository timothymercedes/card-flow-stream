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


## Update Dec 11 2026 (still NOT applied live)
- Still exactly two existing steps replaced. New since the first review: 8 tables (pickup_places, listing_pickup_options, order_pickup_places, pickup_reschedule_grants, pickup_identity_status, pickup_identity_events, pickup_notices_sent) and their steps. `order_pickup_places` references `orders` (a foreign key, no rule on orders); `pickup_listing_set` reads `listings` to check ownership and changes nothing there.
- Marketplace and Live are now EXECUTED against the package (regression.sh): on a copy of the live structure (262 tables, 467 steps, 31 order rules; snapshot Dec 5 2026 + 0191) 33 steps run twice, without the package and with it switched on — Marketplace payment (two orders, replay, second notice, wrong amount, wrong buyer), weekly commission, shipping, carrier delivery, payout block reason, release percentage, payout breakdown, refund, Live Buy Now (and replay), bids, round close (and replay), Live payment, revenue entries. Every answer and every row of all 17 tables with records is identical, and nothing is written to pickup, wallet, debt or fund records.
- Simultaneous requests (races.sh, 16 checks): one purchase held once under ten requests; pay versus release gives one outcome; twelve purchases never exceed the wallet; duplicate payment, refund, collection and payout notices count once; ten collections never exceed the penalty and keep 80/20 exact; ten payouts never recover more than is owed; ten starts create one pickup and one fee entry; ten code entries complete once; no deadlock.
- Limits: the copy predates migrations 0161-0191 except pickup codes; the payout steps exercised are the database ones, not the Stripe transfer code; pickup tax is tested with a stand-in tax service, never a real Stripe Tax call.
- THREE existing steps are now replaced, not two: the two handover steps and the withdrawal rule `assert_payout_within_available_balance` (trigger on payout_requests). The replacement is the live text plus one check, "no withdrawal while the seller owes PullBid Live", which is always false while the programme is off, so withdrawals then behave exactly as today (checked). Everything that depends on it: every insert into `payout_requests`, i.e. `requestPayout` in src/lib/payouts.functions.ts (the Payouts page). Live hash recorded in live-hashes.txt; rollback restores it from base-assert-payout.sql (hash checked).
- Rehearsal now 271 checks (17 simultaneous runs, including ten recoveries racing ten withdrawal requests) and regression 12. In the regression copy the withdrawal steps stop at the existing identity rule before reaching the changed rule, so that rule is proven in run.sh, not in regression.sh.
