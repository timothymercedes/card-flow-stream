# Shipping shortfall recovery — candidate

**Not applied live.** Rehearsed only on a throwaway local Postgres: `bash release-candidates/shipping-shortfall-recovery/run.sh` = 40 checks (Dec 11 2026).
Needs separate Owner approval for production, after `shipping-margin-revenue` and `local-pickup-protection` (both also not live).

What it does: a seller's CONFIRMED share of a shipping shortfall (label cost above what the buyer paid, from the
existing shortfall cases) is added to the seller debt ledger ("Amounts Owed") as `shipping_adjustment`, one itemized
entry per order, and recovered from that seller's own future earnings by the existing `recover_seller_debt` step.
The shipping case records every amount settled, once.

Rules proven in the rehearsal:
- Off as installed; the Owner switches it on (`set_shipping_recovery_settings`, permanent history).
- Nothing is owed during the dispute time (72 hours, confirmed by the Owner Dec 11 2026; Owner-adjustable 0-720) or while disputed / under review.
- A dispute before recovery removes the amount at once; a reviewer's decision posts only the seller's share, at once.
- Label refund before recovery removes it; after recovery it is recorded once as due back to the seller and staff are alerted (no automatic return yet).
- Duplicates, replays, four simultaneous scheduled runs and a recovery racing a dispute never double-charge.
- Only the responsible seller; no entry in PullBid Live revenue, tax or reserve records; no buyer amount changes.
- Test labels never become a debt where recovery is set for real labels (`environment`; the team test copy sets `test`).
- Switch-off (`recovery.sql`) keeps every record and amounts already owed; `rollback.sql` is rehearsal-only.

One added line in `local-pickup-protection/schema.sql` (`recover_seller_debt`) calls this package only when it is installed;
the pickup rehearsal still passes (276 checks) with it.

App side: Seller Hub → Amounts Owed lists the seller's own shipping cost differences (buyer paid, label, difference,
settled, still owed, status) with the Dispute action (`src/lib/shippingShortfall.*`); hidden until the shortfall
records exist. The scheduled step is called from `local-pickup-protection/activation/pickup-reminders.route.ts`.

Not done: automatic return of an over-recovered amount; Owner screen for the switch and dispute time; the page
has not been seen with real rows (needs the team test copy).

## Automatic return (added Dec 11 2026, Owner's rule)
When the seller's confirmed share falls below what was already recovered (a carrier refund, a later decision), the
difference is returned without review: it first reduces anything else the seller owes (oldest first), and the rest
becomes a credit (`seller_earnings_credits`) that the next earnings release adds to what is paid out, once per release
reference. The shipping record stops counting the returned part as settled, the seller is told, and the Owner's
figures show offsets and credits apart. Rehearsal: 49 checks (B17, B30-B39 cover it); Local Pickup re-run: 241.
Superseded by the fifth pass below (the release step now does this). Earlier note: the app's earnings-release code does not call `recover_seller_debt`, so a credit is recorded and shown
but paid only once that call is connected and tested on the team test project.

## Fourth pass (Dec 11 2026, Owner's clarifications) — 66 checks
- **Held, not deducted, during the dispute time.** At each earnings release, after amounts already owed are taken, only the seller's possible share of an undisputed difference still inside its dispute time is kept back (`seller_shipping_holds`). When the time ends or a reviewer decides, the held amount settles what is confirmed, once; anything above it goes back to the seller's next earnings. A disputed amount keeps its existing hold but nothing new is held. Switching the package off releases every open hold.
- **Returns offset shipping amounts only.** An over-recovered amount may reduce only the same seller's other confirmed, undisputed shipping amounts; penalties, fees and other kinds are never touched. The rest is added to their next earnings.
- `recover_seller_debt` in the pickup package gained the hold hook and answers `held_cents`; the pickup rehearsal was re-run (241 checks).

## Fifth pass (Dec 11 2026, Owner approved both decisions) — 82 checks
The earnings release is now connected end to end. `pickup_settle_debt_from_available` (in the pickup package; the step
`requestPayout` and the scheduled job already call) does, in one transaction under the seller's payout lock:
1. applies available earnings to amounts owed (`seller_debt_recovered` on the payout record);
2. keeps back, without deducting, what the seller may still dispute for shipping (`shipping_amount_held`) — so it
   leaves the withdrawable balance; an amount already disputed gets no additional hold and the existing hold stays;
3. gives back what was held but not owed, or recovered above what is owed (`shipping_amount_returned`), on the orders
   it was kept from, never more than was kept; what cannot be placed right now is carried to the next release.
Earnings promised to a withdrawal in progress are never used. The same reference changes no order twice.
`pickup_recover_debts_due` also visits sellers with an amount to hold or to return, after `shipping_shortfall_debts_due`.
Proof: `release.sql` (E1–E16) on `release-base.sql` (the live balance view and payout-record rules, word for word).
Not yet seen with real orders: that happens in the team test project.
