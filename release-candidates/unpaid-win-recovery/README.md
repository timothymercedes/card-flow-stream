# Unpaid live win recovery (30 minutes after the show ends)

Status: APPLIED LIVE Dec 19 2026 as migration 0266 (Owner approval Dec 19 2026 03:54 UTC; 41 checks re-run and the
three replaced functions confirmed identical to the live ones before applying). The expiry stays OFF
(`UNPAID_WIN_EXPIRY_RELEASED` is not set). The card-processor check now exists (src/lib/unpaidWinProviderCheck*.ts)
and passed 18 checks in payment test mode (scripts/unpaid-win-provider-check/run.ts). Still open before activation:
one whole order followed through the database step and the processor check together in an isolated environment, and
the Owner's separate authorization.

Why it exists: the independent review of the Smart Shipping work found that closing an unpaid win with separate
writes could not return the queued item (finding 1), did not count toward the nonpayment restriction (finding 2)
and told the buyer twice (finding 5). This package does the whole closing in one database transaction instead.

What `schema.sql` adds or changes
- `orders.cancel_reason` and `orders.payment_attempt_at`: two new optional columns. No existing value changes.
- `expire_unpaid_live_win(order, processor_all_clear)`: service-only. Refuses unless the card processor's
  all-clear was passed in, the order is a live win that is still unpaid, its show ended at least 30 minutes ago
  and no payment was started in the last 35 minutes. Then, together: closes the order with the reason
  `unpaid_win_expired`, puts the queued item back (a won round returns to "queued" with no winner; a Buy Now
  reservation is released), records one nonpayment strike, tells the buyer once and the seller once.
- `claim_live_win_payment(order, buyer)`: service-only. A charge claims its order before it reaches the card
  processor; a closed win answers "no", so it can never be charged. The saved-card charge and Checkout both call it and carry on
  unchanged while it is not installed.
- `record_unpaid_auction_win`: its count of shows now also includes wins closed with `unpaid_win_expired`.
- `notify_order_status` and `auto_unblock_on_order_cancel`: unchanged for every other cancellation; for an
  expired win they skip their own buyer notice (one of them says "cancelled by the host", which would be wrong).

What it does not do
- It never marks anything sold, moves no money, cancels no card payment and contacts no outside service.
- It does not switch the expiry on. Two more things are needed first: the Owner's setting
  `UNPAID_WIN_EXPIRY_RELEASED`, and a card-processor check for the scheduled job, tested in the payment test
  environment. Until both exist the job reports each expired win and leaves it exactly as it is.

Checked against the shared database (read only, Dec 19 2026): the sale guard `a_security_queue_sale_guard` is on
`auction_queue` there. The private copy used by `run.sh` does not carry queue triggers, so the rehearsal checks
instead that the recovery never sets a sold state.

Undo: `rollback.sql` removes the two new functions and puts the three existing functions back as they are today.
Both columns and every record stay.

Before activation: Checkout sessions opened for live wins must be set to end after 30 minutes (the shortest the
card processor allows), so a session can never outlive the 35-minute claim. That setting is not made yet.

Apply order when approved: `schema.sql` (safe to run twice), then the card-processor check, then the setting.
