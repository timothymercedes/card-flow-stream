# Seller rolling tiers with selling rate protection — APPLIED LIVE (Dec 22 2026, migration 0281, Owner-approved)

Owner directive, Dec 17 2026. Replaces `seller-monthly-tiers`, which was never applied and has been removed.

- `apply.sql` adds six tables, the functions, one index on `orders (seller_id, delivered_at)` and changes the default
  rate of FUTURE new-seller promotion enrollments from 3% to 5%. It replaces no live function and changes no row.
- `run.sh` rehearses it on a throwaway local Postgres: `ALL PASS: 35 checks` (`rehearsal-output.txt`).
- `live-promo-functions.sql` holds the four live promotion steps the package relies on; `run.sh` compares each with
  `live-hashes.txt`, read from the live database on Dec 17 2026.
- `recovery.sql` is the production switch-off (keeps every record, closes the entry points, new enrollments back to
  3%); `recovery-undo.sql` reverses it. `rollback.sql` is rehearsal-only and refuses once any record exists.

## Activation record (Owner approval Dec 22 2026, "Option B")
- Rehearsal re-run the same day against the live hashes: `ALL PASS: 35 checks`.
- `apply.sql` applied byte for byte as `drizzle/migrations/0281_seller_rolling_tiers.sql` (`cmp` identical).
- Live after applying: orders and weekly fee fingerprints unchanged, the four promotion steps and the weekly allocator
  unchanged, tier boundaries correct at every threshold, browsers refused on every fee step, new enrollments default 5%.
- Live fee step asked once for a real approved seller inside a check that cancels itself (nothing saved): $100.00 sale
  -> Standard, 8%, $8.00; a repeat returned the same; an unpaid re-price to $123.45 kept 8% -> $9.88.
- `SELLER_TIERS_ACTIVE = true`; hourly upkeep scheduled as `seller-tier-review-hourly` (minute 27, 24 runs a day).
- Not proven: no real payment has been charged under the tiers yet.
- Switch off: `recovery.sql` AND `SELLER_TIERS_ACTIVE = false` together, then release. Never `rollback.sql`.

## Activation steps (done)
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
