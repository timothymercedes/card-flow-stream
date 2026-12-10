# Local Pickup Protection, Compensation Wallet, Seller Debt, Verification Fund — candidate

**Not applied live.** Rehearsed only on a throwaway local Postgres: `APP_TEST=1 bash release-candidates/local-pickup-protection/run.sh` (184 checks, Dec 10 2026: 148 database checks + 36 run by the app's own server code through a private data service). Impact review: IMPACT.md.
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

Still to do before this can be proposed for the live database:
- Checkout, payout and refund code do not call these steps yet (nothing writes `pickup_begin`, `recover_seller_debt`, `pickup_buyer_refund_recorded`).
- `assess_seller_verification_fee` counts every paid, unrefunded, non-pickup row in `orders`; confirm against live data that PB Hub orders are excluded and `orders.amount` is merchandise only.
- Identity validity reads `profiles.id_status = 'approved'`; expiry and revocation dates do not exist yet.
- Owner-confirmed switch-off rule: no new pickups start, but already-paid pickups can complete normally. Handover codes last 15 minutes and the buyer can request a fresh one.
- Owner-confirmed Dec 10 2026: check-in opens 15 minutes early; codes last 15 minutes; a renewed code always differs from the one it replaces (checked). NOT built yet: staff-approved extra reschedules, ID reverification triggers, pickup tax place, Marketplace checkout / Live settlement regression, simultaneous-request and duplicate-event runs.
- Not in this candidate: Shipping Reserve reconciliation, safety check-in prompts at 10/20/30 minutes, appointment reminders, unrecoverable processing-cost allocation,
  listing pickup options, tax by pickup location, expiry sweep for missed deadlines, appeals, rehearsal under simultaneous requests.
