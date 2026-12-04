# PullBid Live — consolidated production approval package (Dec 4 2026, 23:35 UTC)

Status of everything below: NOT applied to the shared database, NOT published. Seller sales locked
(`LIVE_SELLER_SALES_RELEASED` is not "true"), Stripe Test Mode for all testing, evidence retention OFF,
missing-evidence alerts OFF, old reconciliation jobs 14 and 15 still active.
Each lettered section is a separate approval. Nothing in one section is applied because another was approved.

Fresh evidence for this package was produced on Dec 4 2026 between 23:11 and 23:35 UTC, on throwaway
PostgreSQL 17 databases and in Stripe Test Mode (fake money). Earlier results were not reused.

## Order and dependencies

| Order | Section | Needs first | Unblocks |
|---|---|---|---|
| 1 | A. Live-auction security chain (database) | owner approval; a quiet moment (no genuine show live) | bidding in live shows; the two-user rehearsal |
| 2 | A-app. Publish the app parts that use the chain | A steps 1–8 applied | A step 9 (remove direct delete) |
| 3 | Two-user rehearsal (`docs/live-sale-rehearsal-script.md`) | A + A-app | decision on evidence retention / alerts (separate approval, still OFF) |
| any | B. Scheduled-job run history + scan pause | — | proof that jobs finish; lost-call detection |
| any | C. Daily digest, 9 AM New York all year | publish the held digest code | must be done before Mar 14 2027 |
| any | D. Shipping margin revenue | — | — |
| after cutover decision | E. Refund recovery records + reserve holds (Tax Stage 2) | — | reversal-first refunds for separately-transferred payments |
| after accountant + Stripe | F. Destination tax + seller tax identity (Tax Stage 3) | accountant decisions, Stripe Tax registrations | checkout wiring (Test Mode first) |
| separate | G. Retire old reconciliation jobs 14 and 15 | first successful runs of jobs 35 and 36 (Dec 5, 03:15 and 04:00 UTC) + owner approval | — |

## A. Live-auction security chain

Why: bidding is broken in the shared database today (the show-row trigger names removed fields; confirmed
again by a read-only check at 23:31 UTC), and the gaps listed in
`release-candidates/live-auction-security/APPROVAL_PACKAGE.md`.

Exact files, in apply order (stop at the first error):

| # | File (under `release-candidates/`) | Rollback file |
|---|---|---|
| 1 | `live-whip-security/0069A_private_whip_backfill.sql` | see `docs/live-whip-cutover-review.md` |
| 2 | `live-whip-security/0069B_public_whip_retirement.sql` (needs the operator attestation setting and no genuine show live or paused) | see `docs/live-whip-cutover-review.md` |
| 3 | `live-auction-security/live_stream_guard_v2.sql` | `live_stream_guard_v2_rollback_0069b_safe.sql` (never the older rollback file) |
| 4 | `live-auction-security/settlement-fixes/settlement_fixes_v1.sql` | `settlement_fixes_v1_rollback.sql` |
| 5 | `…/settlement_fixes_v1_1_seller_deletion.sql` | `…_v1_1_seller_deletion_rollback.sql` |
| 6 | `…/settlement_fixes_v1_2_close_guard.sql` | `…_v1_2_close_guard_rollback.sql` |
| 7 | `…/settlement_fixes_v1_3_privileges.sql` | `…_v1_3_privileges_rollback.sql` |
| 8 | `…/settlement_fixes_v1_4_safe_cancel.sql` | `…_v1_4_safe_cancel_rollback.sql` (refuses while step 9 is applied) |
| A-app | publish: `src/lib/liveCancel.ts` + its four call sites (held), and `settlement-fixes/app_candidate_v2.patch` | publish the previous version |
| 9 | `…/settlement_fixes_v1_4b_revoke_seller_delete.sql` — ONLY after A-app is live | `…_v1_4b_revoke_seller_delete_rollback.sql` |

Rollback: strict reverse order 9 → 3. Rollbacks remove only what they added; no order, bid, show or audit
row is deleted. Rolling back step 3 brings back today's broken-bidding trigger.

Steps 1–2 (camera security) may be approved separately; steps 3–9 work with or without them (both orders
tested). If 1–2 are applied, they must come BEFORE step 3: the reverse order stops cleanly at 0069B's own
check (tested).

Before applying (read-only checks on the day): no genuine show live or paused (today: 0 genuine, 4 demo
rows from May 7 marked live — 0069B ignores demo rows); no unsettled winning bid; note row counts of
orders, bids and shows.

Fresh results (`release-candidates/live-auction-security/fresh-run/`, command
`bash scripts/tests/live-auction-security/run_all_fresh.sh`):

| Component | Result |
|---|---|
| Guard V2 (step 3) | today's baseline 9, candidate 217, through-the-API 12 — 0 failed |
| Settlement fixes v1 (step 4) incl. three rollback rehearsals | 166 passed, 0 failed |
| Seller deletion v1.1 (step 5) | 20 passed, 0 failed (and the defect reproduces without it: 5/5) |
| Close guard v1.2 (step 6) incl. rollback and re-apply | 43 passed; 60 lines, 0 failed |
| Privileges v1.3 (step 7) incl. rollback | 15 passed, 0 failed |
| Safe cancel v1.4 + v1.4b (steps 8–9) incl. 40 cancel-versus-go-live races | 42 passed, 0 failed |
| Apply and rollback sequences, three orders, hazard proof | 31 passed, 0 failed |
| Camera security + auction combined | 14 passed, 0 failed |
| NEW: whole chain in production order 1→9, every suite on the finished chain (218 + 128 + 20 + 43 + 128), cancel checks, full reverse rollback back to the exact starting definitions, re-apply | 37 passed, 0 failed |

Two test-harness repairs were needed for the fresh run and are part of this cycle: one outdated expectation
in `run_settlement_fix_tests.sh` (it expected one check to fail that now passes), and the runner now starts
each throwaway database as an unprivileged user. No candidate SQL file was changed.

## B. Scheduled-job run history and catalog-scan pause

Findings: `docs/scheduled-job-timeouts-review.md`.
Database: `release-candidates/scheduled-job-monitoring/migration.sql` (one table, one summary view, one
30-day cleanup routine; additive). Rollback: `rollback.sql` (drops only those three).
App (held): `src/lib/scheduledJobMonitor.server.ts`, `src/lib/scheduledJobHealth.ts`,
`src/lib/suppliers/cjQuotaPause.ts`, one wrapped line in each of the ten scheduled endpoints.
Order: table first or app first — the app works without the table (it only logs).
Evidence: 19 throwaway-database checks incl. rollback and re-apply; 14 app tests; the 49 scheduled-endpoint
sign-in tests still pass with the wrapper.

## C. Daily buyer digest at 9 AM New York all year

Plan and rollback: `docs/daily-digest-dst-schedule.md` (unchanged). Order: publish held handler → confirm →
create two schedules (13:00 and 14:00 UTC, same body) → watch one day → delete job 38.
Fresh evidence: `src/test/dailyDigestDstSchedule.test.ts` — for every day of 2027 and 2028 exactly one of the
two calls runs and it is 9 AM in New York, both changeover days included; the off-hour call reads and sends
nothing; today's job 38 (empty body) keeps working after the release; unauthorised calls are refused first.
No database change.

## D. Shipping margin revenue

Files: `release-candidates/shipping-margin-revenue/migration.sql`, `rollback.sql`.
Fresh evidence: `release-candidates/fresh-evidence-2026-12-04/shipping-margin-isolated.txt` — 162 PASS
lines, 0 FAIL, "ALL CHECKS PASSED" (includes the 23 edge cases and rollback to today's balance maths).
Dependencies: Tax Stage 1 (already applied). Existing shipping rules unchanged.

## E. Refund recovery (Tax safeguards Stage 2)

Files, in order: `release-candidates/refund-reversal-first/migration.sql` →
`stage2_reserve_holds.sql`. Rollback in reverse: `stage2_reserve_holds_rollback.sql` → `rollback.sql`
(both refuse while money is owed or a refund is unfinished).
App (held, already fails closed without the tables): `src/lib/refundRouting.ts`,
`refundDispatch.server.ts`, `refundCaseStore.server.ts`, `refundOrder.server.ts`.
Real-money use additionally needs `SCT_LIVE_REFUNDS_RELEASED=true` (not set).

Fresh Stripe Test Mode run with controlled fake payments
(`release-candidates/refund-reversal-first/stripe_test_mode_refund_results.txt`): 16 passed, 0 failed,
1 not reproduced.

| Asked for | Result |
|---|---|
| Refund | Partial ($40, then $30) and full refunds confirmed by Stripe |
| Seller-share recovery | Share taken back first every time (1140, 1995, 2850 of 2850), confirmed with Stripe before the buyer refund |
| Separate transfers | Two releases ($9.50, $19.00); refunds never created a transfer; 5% reserve never sent |
| Failed refunds | Stripe refused a refund on a disputed charge: buyer NOT marked refunded, staff flagged, seller share recovered once, retry sent nothing twice. Seller with an empty balance: Stripe accepted the take-back, seller balance −$54.15, recorded as owed and flagged |
| Duplicate requests | Same refund retried, retried with the saved record lost, and two at the same moment: one reversal, one refund each time; Refund pressed twice through the app's router: one refund |
| Ledger balances | Order A on the platform ledger: +10000 charge, −320 card fee, −10000 refunds, −2850 transfers, +2850 taken back = −320 (only the card fee). Seller balance equals transfers kept minus withdrawals (−5415) |
| Router | Separate-transfer payment → reversal-first; destination-charge and platform-only payments → today's refund call untouched; no records table → refused, nothing sent |

Not reproduced: Stripe's "refund fails later" test card kept its refund at "succeeded" for 60 seconds, so a
refund that fails AFTER Stripe first accepted it was not exercised at Stripe. The handling exists (the case
returns to "waiting, staff flagged" when re-read) but nothing re-reads it automatically. Open development
item: act on Stripe's signed "refund failed" notification — a payment-notification change that needs its
own approval.

Database evidence: case table 18 checks, reserve holds 35 checks, 0 failed
(`release-candidates/fresh-evidence-2026-12-04/`). App tests: 33.

## F. Destination tax and seller tax identity (Tax Stage 3)

Files: `release-candidates/tax-stage3/migration.sql`, `rollback.sql`; rules in the same folder (not
imported by the app). Evidence: 53 storage checks, 34 rule tests (10 new this cycle), 0 failed.
Cannot be activated on development work alone — see "Tax: what is still missing" in
`release-candidates/tax-stage3/README.md`.

## G. Old reconciliation jobs 14 and 15

No change. The replacements (jobs 35 and 36) run for the first time on Dec 5 at 03:15 and 04:00 UTC.
Their results can only be read between about 04:00 and 09:00 UTC that day (the scheduler keeps ~6 hours).
Retirement of 14 and 15 stays a separate approval after a confirmed success.

## App regression

Full app suite and build result for the held work: see the cycle report (run after all changes above).
