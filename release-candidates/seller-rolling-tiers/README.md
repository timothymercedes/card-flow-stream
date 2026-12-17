# Seller rolling tiers with selling rate protection — PREPARED, NOT APPLIED

Owner directive, Dec 17 2026. Replaces `seller-monthly-tiers`, which was never applied and has been removed.

- `apply.sql` adds six tables, the functions, one index on `orders (seller_id, delivered_at)` and changes the default
  rate of FUTURE new-seller promotion enrollments from 3% to 5%. It replaces no live function and changes no row.
- `run.sh` rehearses it on a throwaway local Postgres: `ALL PASS: 35 checks` (`rehearsal-output.txt`).
- `live-promo-functions.sql` holds the four live promotion steps the package relies on; `run.sh` compares each with
  `live-hashes.txt`, read from the live database on Dec 17 2026.
- `recovery.sql` is the production switch-off (keeps every record, closes the entry points, new enrollments back to
  3%); `recovery-undo.sql` reverses it. `rollback.sql` is rehearsal-only and refuses once any record exists.

## Activation (each needs the Owner's approval; do all together)
1. Apply `apply.sql` as a migration, byte for byte.
2. Set `SELLER_TIERS_ACTIVE = true` in `src/lib/sellerTiers.ts`.
3. Schedule `/api/public/hooks/seller-tier-review` hourly (24 runs a day) and add it to `EXPECTED_INTERVAL_MINUTES`.
4. Release.

## What the rehearsal does not prove
- The live `orders`, `listings`, `disputes` and promotion tables are recreated by hand with the columns used here, not
  taken from a live structure snapshot.
- Nothing ran against a real payment. The promotion's allowance for an abandoned checkout is given back by the
  promotion's own 30-minute check; the weekly hold that also released it is not used under the tiers.
- `seller_fee_allocations.fee_cents` is the fee under the tier rule. On a promotional sale the amount actually charged
  is in `promotion_order_usage` and on the order; nothing reads the allocation table as "what was charged" yet.
- No screen yet lets the Owner set a personal agreement or run the fraud review; the database steps exist and are tested.
