# Delivered-order returns — release candidate, not applied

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
