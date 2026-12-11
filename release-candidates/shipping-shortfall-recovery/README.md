# Shipping shortfall recovery — candidate

**Not applied live.** Rehearsed only on a throwaway local Postgres: `bash release-candidates/shipping-shortfall-recovery/run.sh` = 40 checks (Dec 11 2026).
Needs separate Owner approval for production, after `shipping-margin-revenue` and `local-pickup-protection` (both also not live).

What it does: a seller's CONFIRMED share of a shipping shortfall (label cost above what the buyer paid, from the
existing shortfall cases) is added to the seller debt ledger ("Amounts Owed") as `shipping_adjustment`, one itemized
entry per order, and recovered from that seller's own future earnings by the existing `recover_seller_debt` step.
The shipping case records every amount settled, once.

Rules proven in the rehearsal:
- Off as installed; the Owner switches it on (`set_shipping_recovery_settings`, permanent history).
- Nothing is owed during the dispute time (default 72 hours, Owner-adjustable 0-720; the Owner's choice is pending) or while disputed / under review.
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
