# Seller-owed postage collection

Owner approval Dec 19 2026 13:49 UTC: collect postage a seller owes (seller-funded free shipping, the seller's own
shipping promotion, postage that cost more because of the seller's packaging information) from that seller's
earnings. Transparent, itemized, auditable, never duplicated; never a card or bank account; never retroactive.

- `schema.sql` — five tables and the functions that write them. Replaces no live function. Browsers only read: a
  seller their own lines, the Owner and Admins all lines; the one browser action is a seller's own dispute.
- What it never does: charge an order paid before it was installed (`effective_from`); use earnings of orders paid
  before the charge existed, other than the charged order itself; use refunded orders, orders on hold, another
  seller's earnings, or earnings promised to a withdrawal in progress; collect test postage where real postage is
  collected; charge more than the postage the buyer did not pay; raise an amount in a review.
- Inside the dispute time (72 hours, Owner-adjustable 0-720) an amount is only kept back. A dispute stops anything
  more being kept; the Owner or an Admin decides (never the seller concerned), and anything kept above the decided
  amount goes back to the orders it came from. A confirmed carrier refund of the postage clears the charge.
- The amount kept is marked on the order's payout record (`payout_ledger_events`, reasons `seller_postage_kept` and
  `seller_postage_returned`) the same way the live withdrawal steps mark a payout, so it cannot also be withdrawn.
- `run.sh` — rehearsal on a throwaway local Postgres built from the structure-only copy of the live database, with
  the live order rules switched on (97 checks, `rehearsal-output.txt`). The shared database is never contacted.
- `recovery.sql` / `recovery-undo.sql` — production switch-off: no new charge, nothing more kept, every record
  stays, and a review can still give money back. `rollback.sql` is rehearsal-only and refuses once a charge exists.

App side: `src/lib/sellerPostage*.ts` (the split rule, recording, collection before a balance or withdrawal, the
seller's Amounts Owed panel, the Owner's card in Admin → Shipping). Until the database part is installed every call
answers "not installed" and nothing is charged.

This package replaces the seller-charging part of the older `shipping-shortfall-recovery` candidate (never applied). The two must never both be installed: the same postage would be charged twice.
