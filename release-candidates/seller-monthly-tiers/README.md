# Seller monthly selling fee tiers — prepared, not applied

Owner directive Dec 17 2026. Six universal tiers (Standard 8% from $0, Bronze 7% from $10,000, Silver 6% from $20,000,
Gold 5% from $35,000, Platinum 4% from $50,000, Diamond 3% from $75,000). A seller's eligible delivered merchandise
sales in one Eastern-Time calendar month set the selling fee for the whole following month.

- `apply.sql` adds three tables and their functions. It replaces no live function and changes no existing row; the weekly
  allocator and every fee already charged stay as they are.
- `run.sh` rehearses on a throwaway local Postgres: 21 checks (`rehearsal-output.txt`).
- `recovery.sql` is the production switch-off (keeps every record); `recovery-undo.sql` reverses it.
- `rollback.sql` is rehearsal-only and refuses to run once any record exists.

Activation is three things done together, each needing the Owner's approval: apply `apply.sql` to the live database,
set `SELLER_TIERS_ACTIVE = true` in `src/lib/sellerTiers.ts`, and release. With the switch on and the database step
missing, checkout stops rather than charge under the wrong rule.

Not covered by the rehearsal: the live `orders`, `listings` and `disputes` tables are recreated by hand with the columns
the package reads (names taken from the generated database types), not from the structure snapshot.

Open decisions for the Owner are listed in `.lovable/reviews/seller-monthly-tiers.md`.
