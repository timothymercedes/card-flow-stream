# Delivered-order returns — applied Dec 30 2026

Owner rules (Dec 30 2026): a buyer may ask within **3 days** of the first recorded delivery; the seller approves or
declines; the buyer always pays return postage, including when the seller sent a wrong or damaged item; the buyer's
refund is sent automatically only when the carrier confirms delivery back to the seller. Owner/Admin are involved
only after a member asks for help, with their personal access code and never on their own purchase or sale.

`apply.sql` adds `order_returns` and controlled functions only. It does not change orders, cancellation, payout or
refund functions. The app-side completion uses the existing refund routing and partial-share helpers: original
outbound shipping is not returned, return postage is withheld, and the order is recorded as partially refunded.
The signed EasyPost route and the five-minute recovery job use the same return tracking step; the provider's
idempotency keys and the database's one-time refund claim prevent duplicate money movement or notices. Browsers can request, decide their own sale and escalate; only the service role can write the label,
carrier tracking and confirmed refund. Routine requests do not notify staff. `recovery.sql` switches the workflow off
and keeps all records. `rollback.sql` is rehearsal-only and refuses to remove records.

The app code must keep `ORDER_RETURNS_RELEASED` exactly `true` only when this package, the server refund path and the
EasyPost return-label path have all been approved. The release also requires the existing real-payment and real-postage
release gates; this candidate does not open them. Before then the return controls refuse instead of pretending to
work. Rehearsal uses a throwaway database, no live rows, no outside carrier/payment calls and no real notices.

## Authorized release

Owner approved making this workflow live Dec 30. Applied `apply.sql` byte-identically as 0300 and
`escalation.sql` as 0301. The latter retains decision history and makes a seller decline actionable on escalation.
The combined rehearsal passes 40 checks plus switch-off, restoration and protected removal checks.
Live verification found no return records, enabled RLS, no browser insert/update or refund permission, and member
request permission. No customer records were backfilled and no postage or refund was purchased by these checks.

The release correction uses absolute refund totals on repeat delivery, records required accounting before closing
the return, and recovers delivered/refund-pending cases without waiting for another carrier notification.
The full suite passed 4,865 tests with nine existing isolated-provider tests skipped. Preview return writes stay off,
even with the release setting enabled. Existing EasyPost and separate-transfer refund gates remain unchanged.
Use `recovery.sql` to switch off entry points while keeping every return and its decision history.
