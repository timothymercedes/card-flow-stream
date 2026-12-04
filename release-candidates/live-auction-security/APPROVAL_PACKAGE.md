# Live auction settlement + security — shared-database approval package (Dec 4 2026)

Status: NOTHING here is applied to the shared database or published. Every file is a review candidate.
Seller sales locked, Stripe Test Mode, evidence retention OFF, missing-evidence alerts OFF.

## Why it is needed
1. Bidding is broken in the shared database today: the show-row trigger names removed fields, so every
   live bid errors (found in the two-user rehearsal).
2. A seller could change who holds a round; a show could be paused, ended or deleted over an unsettled
   winning bid; signed-out/signed-in roles hold table TRUNCATE on shows and bids.
3. Removing a half-created show from the browser silently does nothing (no delete rule), leaving it behind.

## Apply order (each step is its own file; stop on the first error)

| # | File | What it changes | Depends on |
|---|---|---|---|
| 1 | `../live-whip-security/0069A_private_whip_backfill.sql` then app cutover, then `0069B_public_whip_retirement.sql` | private stream keys moved off the public show row | owner-approved WHIP cutover (separate review: `docs/live-whip-cutover-review.md`) |
| 2 | `live_stream_guard_v2.sql` | new show-row guard (103 columns allow-listed), `place_live_bid`, `finalize_auction_round`, atomic `buy_live_auction_now` | — (works with or without step 1) |
| 3 | `settlement-fixes/settlement_fixes_v1.sql` | settle-before-pause/end, account deletion waits for settlement, one order per round (`orders.auction_round` + unique index) | 2 |
| 4 | `settlement-fixes/settlement_fixes_v1_1_seller_deletion.sql` | refuses deleting a show with an unsettled winner | 3 |
| 5 | `settlement-fixes/settlement_fixes_v1_2_close_guard.sql` | close guard for every caller incl. the server credential; TRUNCATE guard | 3, 4 |
| 6 | `settlement-fixes/settlement_fixes_v1_3_privileges.sql` | removes TRUNCATE (anon, authenticated) and anon write privileges on shows/bids | none |
| 7 | `settlement-fixes/settlement_fixes_v1_4_safe_cancel.sql` | adds `cancel_unstarted_stream(show)` | none |
| 8 | publish the app version that uses the routine (`src/lib/liveCancel.ts`, already in held work) and the app patch `settlement-fixes/app_candidate_v2.patch` (account deletion + show ending) | app | 3–7 |
| 9 | `settlement-fixes/settlement_fixes_v1_4b_revoke_seller_delete.sql` | removes the signed-in role's table DELETE on shows | 7 AND 8 published |

If step 1 (WHIP) is not approved yet, steps 2–9 can go ahead without it; when 0069B is applied later, use
`live_stream_guard_v2_rollback_0069b_safe.sql` (never the older rollback) if Guard V2 must be rolled back.

## Rollback (strict reverse order)
9 → `settlement_fixes_v1_4b_revoke_seller_delete_rollback.sql`
7 → `settlement_fixes_v1_4_safe_cancel_rollback.sql` (refuses while 9 is still applied)
6 → `settlement_fixes_v1_3_privileges_rollback.sql`
5 → `settlement_fixes_v1_2_close_guard_rollback.sql`
4 → `settlement_fixes_v1_1_seller_deletion_rollback.sql`
3 → `settlement_fixes_v1_rollback.sql`
2 → `live_stream_guard_v2_rollback_0069b_safe.sql`
Rollbacks remove only the objects they added; no order, bid, show or audit row is deleted. Rolling back
step 2 restores today's (broken-bidding) trigger text.

## Objects added to the shared database
- Functions: guard trigger function (replaced), `place_live_bid` (replaced), `finalize_auction_round`
  (replaced), `buy_live_auction_now`, `sweep_inactive_streams`/`apply_live_stream_safety` (replaced),
  `account_deletion_release_bidder`, `live_streams_block_unsettled_delete`, `live_streams_settle_before_close`,
  `live_streams_block_unsettled_truncate`, `cancel_unstarted_stream`.
- Triggers on `live_streams`: restrict-bidder (replaced), block-unsettled-delete, settle-before-close,
  block-unsettled-truncate; on `orders`: auction-round guard.
- Column + index: `orders.auction_round`, `uq_orders_stream_auction_round`.
- Privileges: steps 6 and 9 only.
- Rows changed by applying: none (verified by fingerprints in the rehearsals).

## Test evidence (throwaway PostgreSQL 17, never the shared database)

Fresh rerun Dec 4 2026 23:25 UTC, all suites plus the whole chain in production order: `fresh-run/SUMMARY.txt`
(overall PASS; consolidated in `docs/production-approval-package.md`). The table below is the earlier run.

| Suite | Command | Result |
|---|---|---|
| Guard V2 | `scripts/tests/live-auction-security/run_guard_tests.sh` | 229 passed, 0 failed |
| Settlement fixes v1 (+ regression) | `run_settlement_fix_tests.sh` | 166 passed, 0 failed |
| Close guard v1.2 (+ regression, rollback) | `run_close_guard_tests.sh` | 43/43, aggregate 0 failed |
| Full apply + full rollback sequence | `run_final_sequence_rehearsal.sh` | 31 passed, 0 failed |
| Camera-security + auction combined | `run_whip_combined_rehearsal.sh` | 14 passed, 0 failed |
| Privileges v1.3 | `run_privileges_v1_3_tests.sh` | 13 passed + rollback |
| Safe cancel v1.4 / v1.4b on the full chain | `run_safe_cancel_v1_4_tests.sh` | 42 passed, 0 failed (incl. 40 cancel-vs-go-live races, chain regression 43 + 128 + 20) |
| App helper | `bunx vitest run src/lib/liveCancel.test.ts` | 6 passed |

Result files sit next to the SQL (`*_test_results.txt`).

## Known open points (owner decisions, not defects in the files)
- The stored command text of the older non-app scheduled jobs could not be read; a job that writes show
  rows with raw SQL cannot be ruled out (FINAL_REPORT.md §3).
- Account deletion still removes payout/hold/fraud records of the departing user (FINAL_REPORT.md §4).
- Until step 7 is applied, a failed show setup in the held app version leaves the half-created show in
  place and says so (it no longer pretends to delete it). Today's published app does the same silently.

## Approvals needed, one per line
1. Apply steps 2–7 to the shared database (one maintenance window, no live show running).
2. Publish the app version for step 8.
3. Apply step 9 after step 8 is live.
4. (Separate) WHIP cutover, step 1.
