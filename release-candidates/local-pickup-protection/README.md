# Local Pickup Protection, Compensation Wallet, Seller Debt, Verification Fund — candidate

**Not applied live.** Rehearsed only on throwaway local Postgres. Dec 11 2026: `APP_TEST=1 bash release-candidates/local-pickup-protection/run.sh` = 271 checks (database scenarios, 17 simultaneous-request runs in races.sh, 59 run by the app's own server code through a private data service); `bash release-candidates/local-pickup-protection/regression.sh` = 12 checks (real Marketplace payment and Live Auction steps on a copy of the live structure, with and without the package). Impact review: IMPACT.md.
Owner approval for isolated work: docs/development/unified-master-approval-dec10.md. Applying it live needs separate Owner approval.

What it adds (all service-only, off until the Owner sets `pickup_protection_settings.enabled`):
- Owner-adjustable settings with permanent change history (approved values as defaults).
- Protected pickup order (`pickup_begin`), appointments (7 days, 14 when both agree, one free reschedule each with 12 h notice),
  appointment liveness record, address release 10 minutes before, GPS arrival (300 ft / 30 m / 60 s), departure (500 ft, safety prompt only),
  one 15-minute coordination extension, Accept Item, expiring single-use code, Reject Item, "I feel unsafe", no-show report with 24 h to respond,
  Owner/Admin decisions, strikes (warning, final warning, suspension at three with Owner/Admin review).
- Stricter `pickup_handoff_status` and `confirm_pickup_handoff` (replace the live 0191 versions; run.sh proves the base equals live by hash).
- Compensation Wallet: credit only from collected penalty money (80%), holds for purchases and bids, release, settle once, restore on refund.
- Seller debts with oldest-first recovery from earnings; one-time $5 verification fee after $50 shipped + Live sales (pickup sales never count).
- Verification Fund ledger (protection fees, collected seller fees, refunds, penalty reclassification, provider bills, Owner withdrawals).

Undo: production = `recovery.sql` (blocks new pickups, keeps every record, and lets paid pickups finish; `recovery-undo.sql` reverses it). `rollback.sql` is rehearsal-only and refuses to run when records exist.

Added Dec 10-11 2026 (Owner instructions of Dec 10 23:41 UTC, docs/development/unified-master-continuation-dec10-2341.md):
- Renewed handover code always differs from the one it replaces; the old one is refused at once.
- Staff-approved extra reschedules (`pickup_grant_reschedule`, Owner/Admin, written reason, optional waiver of the 12-hour notice, deadline still applies, never their own).
- ID reverification (`pickup_identity_status`, `pickup_identity_events`): a valid earlier check is reused; it stops counting when the document expires, verification is revoked, fraud is suspected or identity details change (`pickup_require_reverification`), until a new provider pass (`pickup_identity_verified`).
- Private pickup places (`pickup_places`), listing option shipping / pickup / both (`listing_pickup_options`), public projection with the area label only, Explore Nearby (`pickup_nearby`, whole miles).
- The meeting place and the tax for that exact address are fixed BEFORE payment (`pickup_lock_place`, `order_pickup_places`); only the tax service's answer is accepted; `pickup_begin` refuses without it; after payment the place cannot move and appointments always use it. App side: src/lib/pickupTax.server.ts, src/lib/pickupSelling.server.ts.
- Reminders (24 h, 1 h, address available, waiting alone, 48 h to the deadline) and an overdue sweep, each notice claimed before sending; they never decide fault or money. The scheduled route is prepared in activation/ and is not part of the app yet.

Still to do before this can be proposed for the live database:
- regression.sh uses the structure snapshot of Dec 5 2026 plus 0191; live changes after Dec 5 (0161-0191 order rules, Vault ownership step) are not in that copy. Refresh the snapshot before proposing.
- Seller debt and withdrawals ARE now in the candidate: `pickup_settle_debt_from_available` applies available earnings (never held, disputed, unreleased or promised to a withdrawal in progress) to the debt and marks them used on the orders (`payout_ledger_events` reason `seller_debt_recovered`); `pickup_recover_debts_due` does it on a schedule; the live withdrawal rule `assert_payout_within_available_balance` is replaced with ONE added check (no withdrawal while a debt remains; identical to live while the programme is off; base copy = live hash ba976e77…). `requestPayout` calls the settlement first and ignores a missing step. Not connected: the older `compute_seller_payable` / `request_payout` path (the app does not use it for withdrawals), refunds, and the Stripe transfer itself.
- Found in TODAY's live withdrawal rule (not changed here): each request is compared with the available balance, but requests still in progress are not subtracted and no lock is taken, so two requests can each pass. Owner informed Dec 11 2026; a fix would be one more change to the same rule.
- Stripe Tax must be switched on with registrations for pickup tax to answer anything but "not set up" (a paid Stripe service: needs Owner authorization). Confirm with the accountant that an in-person handover is taxed at the pickup address.
- ZIP or city search for Explore Nearby and address-to-map-position for sellers need a geocoding source; today both use the device's location.
- The withdrawal request and the scheduled job call the release step `pickup_settle_debt_from_available` (debts, shipping holds, returns); it is absent live, so nothing happens there.
- `assess_seller_verification_fee` counts every paid, unrefunded, non-pickup row in `orders`; confirm against live data that PB Hub orders are excluded and `orders.amount` is merchandise only.
- Document expiry is only known for checks recorded through `pickup_identity_verified`; members verified earlier have no expiry date on file.
- Owner-confirmed switch-off rule: no new pickups start, but already-paid pickups can complete normally. Handover codes last 15 minutes and the buyer can request a fresh one.
- Not in this candidate: Shipping Reserve reconciliation, timed safety check-in prompts with six answers, unrecoverable processing-cost allocation, appeals, wallet credit at checkout and Live bids, pickup checkout screens.

## Pickup checkout (Dec 11 2026, Test Mode only, not live)
- Steps: `pickup_checkout_open` (ID, suspension, own-item and hold checks; creates the unpaid order) → tax service answers for the seller's exact place → `pickup_lock_place` → `pickup_checkout_price` (item + 2% fee + tax, shipping $0) → payment form for exactly that total → `pickup_checkout_paid` (order paid, tax set apart, fee to the Verification Fund and `pickup_begin`, all together or not at all).
- A payment the rules refuse (wrong amount, closed or expired checkout, ID no longer valid, programme off) is sent back in full by the server and recorded with `pickup_checkout_returned`.
- Sales tax lives only in `pickup_tax_ledger` (permanent): never in seller earnings, never in revenue. Refunds go through `pickup_checkout_refund`, capped per part, recorded only after the card processor confirms.
- `environment` must be `sandbox`; a real pickup payment needs a new approved change to `pickup_checkout_open`.
- `checkout-e2e.sh` runs the whole rehearsal plus `checkout-flow.ts` against Stripe Test Mode for real: tax for a Buffalo NY street address, a payment made in a browser with the 4242 card, the sale filed with the tax service, a partial refund with full tax reversal, and a late payment sent back.
- Not connected yet: Marketplace commission and the card-processing line on pickup orders, Vault ownership on completion, the main Owner tax report, and listing stock for multi-quantity items (one pickup sale per listing here).

## City and ZIP search for Explore Nearby (Dec 11 2026)
`pickup_area_lookup` holds public reference places only (centre of each ZIP code area and each city or town) and
`pickup_area_find(text)` answers up to eight matches for a ZIP code, its first digits, or a city with an optional state.
Source: U.S. Census Bureau Gazetteer Files 2024 (public domain; no fee, no lookups to an outside service, no account).
`load-areas.sh` downloads and prepares the list (33,791 ZIP areas, 32,109 cities and towns, about 3 MB) and loads it into
the database named on its command line; `AREAS_TSV=<file> bash run.sh` loads the complete list into the rehearsal and
looks real places up. Shoppers may search any state; results still show only the public area and whole miles.
Not included: spelling correction (a wrong spelling finds nothing) and addresses outside the United States.

## Completion pass (Dec 11 2026, priority completion directive) — still not applied live
Rehearsal now: `bash checkout-e2e.sh` = 347 checks (database scenarios, simultaneous runs, the app's server code, and a real Stripe Test Mode payment); `bash regression.sh` adds one whole pickup sale on the copy of the live structure with every live order rule on.
- **Found and fixed by the live-rules run:** a pickup order could not have been created on the live orders table (required delivery fields). Pickup orders now carry "Local Pickup" delivery fields with the public city only, never the address.
- **Shared stock and Vault ownership:** the pickup order carries its listing, so the live stock rule, sold-out guard and the Vault ownership step (0178) apply unchanged: the buyer gets a private, restricted Vault item at payment and owns it at the handover code. A listing with several units sells exactly that many.
- **Commission and card processing:** `pickup_checkout_set_charges` (after the tax answer, before the price). Commission comes from the existing weekly tiers; the buyer's card-processing line from the existing Marketplace rule (real test payment: processor charged $6.92, line $6.93). Seller earnings = item minus commission. Test payments write nothing to the revenue ledger; `pickup_sales_summary()` reports them per payment environment.
- **Refunds** take a card-processing part (`pickup_checkout_refund(..., _processing_cents)`), capped like every other part.
- **Safety check-ins:** `pickup_safety_checkins`, `pickup_safety_prompts_due()` (10, 20, 30 minutes after both arrived; Owner-adjustable interval and count), `pickup_safety_pending`, `pickup_safety_answer` (six answers), `pickup_safety_history`. Leaving the area asks for a status check. An unanswered check-in decides nothing. "I feel unsafe" runs the existing emergency pause.
- App: check-in card with the six answers on the pickup, card-processing line at checkout and on receipts, seller receipt with commission and earnings, Owner "Pickup Sales and Tax" view, staff refund form in the Protection Center (Financial Holds).
- Activation note: on-time check-in notices for closed pages need the scheduled run every 2 minutes (the Owner decides); the open pickup page asks the server itself.
Still open: wallet credit at pickup checkout and Live bids; $5 seller verification fee page; liveness provider (Owner approval, paid); live Stripe Tax registration; map; seven languages for pickup pages.

## Second pass (Dec 11 2026) — still not applied live
- **Protection fee apart from commission.** `pickup_checkouts_fee_apart` (commission + seller earnings <= item price) makes it impossible to record the 2% buyer protection fee inside the seller commission or earnings; the fee has its own Verification Fund entry (`pickup_protection_fee`). Commission is worked out on the item price alone.
- **Compensation Wallet credit at checkout.** `pickup_checkout_use_credit` holds the buyer's credit (after the place and tax are fixed, before the charges); `total_cents` is always what the card pays; payment spends the credit exactly once, and cancel, restart, expiry and a returned payment release it. Tax, protection fee, commission and seller earnings do not change. `pickup_checkout_refund` takes `_credit_cents`: the card never gets back more than it paid, credit returns to the wallet and is never turned into cash. At least 50 cents is always paid by card.
- **Seller verification fee.** `pickup_assess_seller_fees_due` (scheduled) records the one-time fee as an amount owed once shipped sales reach the threshold; `pickup_seller_fee_status` is what the seller's Amounts Owed page shows. Pickup sales never count (handoffs, pickup details and pickup checkouts are all excluded).
- Rehearsal credit is created the real way (a collected penalty), because the Owner's finance check requires every cent of wallet credit to come from one.

- Dec 12 2026: PB Hub orders are now marked `orders.company_retail` (migration 0207). Before proposing this candidate, make `assess_seller_verification_fee` and debt recovery skip those orders, and refresh the structure snapshot so the rehearsal has that column and the address column grant (0208).
