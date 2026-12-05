# Direct access to five internal database actions (APPLIED Dec 5 2026 03:03 UTC as migration 0128, owner-approved)

Found Dec 5 2026 by reading live grants and function bodies (read-only).

`release_order_funds`, `notify_user`, `log_account_event`, `record_buyer_risk_signal` and
`refresh_seller_shipping_analytics` run with owner rights, contain no caller check, and can be
called by anyone holding the public key, signed in or not. That allows releasing an order's payout
hold, sending any member a notification with any link, writing false account-history entries and
adding risk marks against a buyer.

Why the change is safe for the app: the only callers are server code using the server credential
(accountSecurity, bazaarCheckout, trustAppeals, moderation, stripeWebhook, fraud-sweep) and 22
in-database functions that all run with owner rights, so none depends on the visitor/member grant.

- `apply.sql` — removes the visitor/member grant, keeps the server credential. Safe to run twice.
- `rollback.sql` — restores the grants exactly as they were read on Dec 5 2026.
- `run.sh` — throwaway local Postgres: 13 checks pass, then rollback and re-apply are verified.

Not included: `sweep_stuck_auctions` has the same shape but is called from the staff Recovery page
as the signed-in member, so it needs a staff check inside the function instead of a grant change.
Needs the owner's separate approval because it changes shared database permissions.
