# PullBid Live — consolidated production approval package (updated Dec 5 2026, 00:35 UTC)

Status of everything below: NOT applied to the shared database, NOT published. Seller sales locked
(`LIVE_SELLER_SALES_RELEASED` is not "true"), Stripe Test Mode for all testing, evidence retention OFF,
missing-evidence alerts OFF, old reconciliation jobs 14 and 15 still active.
Each lettered section is a separate approval. Nothing in one section is applied because another was approved.
The grouped list of every approval still needed is at the end ("Approvals needed, grouped").
Sections B, E, F and H changed in the final pre-release cycle (Dec 5); C and D are unchanged.
Ownership cycle, Dec 5 00:12–00:35 UTC (commit after `84c9491d`): A re-run in full; B gained the "no answer
is not a failure" rule and the withdrawn-product rule; E gained step 4 (repaying a buyer another way);
F item 1 (ZIP code into the closed tax engine) is done; G re-checked. See "Ownership cycle results" below.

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
| after cutover decision | E. Refund recovery records + reserve holds + late-failure recovery (Tax Stage 2) | — | reversal-first refunds for separately-transferred payments |
| after accountant + Stripe | F. Destination tax + seller tax identity (Tax Stage 3) | accountant decisions, Stripe Tax registrations | checkout wiring (Test Mode first) |
| any | H. Move the three daily jobs off busy minutes (schedule-only) | — | removes the "lost daily call" risk |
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

## Ownership cycle results (Dec 5 2026, 00:12–00:35 UTC)

| Area | Result |
|---|---|
| Auction chain, complete fresh re-run (`run_all_fresh.sh`, 00:15–00:17 UTC) | overall PASS: 241 + 166 + 60 + 15 + 42 + 31 + 14 + 37 PASS lines, 0 FAIL. No candidate SQL changed. |
| Refund recovery, new step 4 | 45 throwaway-database checks, 0 failed; step 3 re-run after its rollback gained an order check: 45, 0 failed; 8 new app tests |
| Catalog scan | 10 slice tests + 3 rule tests (4 new) |
| Tax | 59 tests in the tax and schedule group (1 new) |
| Digest, 9 AM New York | every day of 2027 and 2028 re-checked: pass |
| Full app suite | 1,532 passed, 9 skipped, 0 failed (172 files) |
| Production build | passes (first attempt ran out of memory in the test machine; passed with more memory, and the platform's own build check reports OK) |
| Failed tests | none |

Not re-run this cycle because their files did not change: shipping margin (162), run-history table (28),
tax storage (53), reserve holds (35), Stripe Test Mode refund runs (16 and 7).

## B. Scheduled-job run history and catalog-scan pause (revised Dec 5)

Findings: `docs/scheduled-job-timeouts-review.md` (with the Dec 5 addendum).

Database: `release-candidates/scheduled-job-monitoring/migration.sql` — one table, one guard, one summary
view, one 30-day clean-up routine; additive. Rollback: `rollback.sql` (drops only those four).
New in this revision: a run's record is opened when it STARTS and closed when it finishes, so the history
shows runs that were cut off (never closed), overlapping runs (marked by the database itself), repeated
calls in the same scheduled minute, failures, and the longest run of the day. Only a caller holding the
scheduler's credential can open a record; refused callers still leave nothing.

App (held): `src/lib/scheduledJobMonitor.server.ts`, `src/lib/scheduledJobHealth.ts`, one wrapped line in
each of the ten scheduled endpoints, and the completed catalog-scan pause
(`src/lib/suppliers/cjQuotaPause.ts`, `cjHostedWorker.server.ts`).
Order: table first or app first — the app works without the table (it only logs).

Catalog-scan pause, completed: at CJ's first "daily allowance used up" answer the scan stops the whole
slice (before: it kept trying for up to 50 seconds), saves the reason, returns its lease, and then answers
at once for 15 minutes; one probe every 15 minutes (96 a day instead of 1,440 slices); the first probe
that succeeds clears the pause and the next minute runs normally. A refused request is never recorded as
a product failure: an option is not rejected, a published product is not hidden, a product is not skipped
in the catalog walk and a backfill attempt is not used up because CJ refused the call. (That last group is
a real defect in the code that is live today; it is fixed only in the held work.)

Evidence (Dec 5): 28 throwaway-database checks incl. rollback and re-apply
(`release-candidates/fresh-evidence-2026-12-05/scheduled-job-monitoring.txt`); 19 app tests for the
recorder; 9 tests for the pause incl. six end-to-end slices against a CJ stand-in; the 49
scheduled-endpoint sign-in tests still pass.

Added Dec 5 00:20 UTC (held, `cjQuotaPause.ts`, `cjHostedWorker.server.ts`):
- "No answer is not a failure" now covers every unanswered CJ call, not only the daily allowance: a rate
  limit, a network fault or a CJ outage on a shipping quote no longer rejects the option or hides the
  product, on a catalog product no longer records "error" and moves past it, and on a backfill no longer
  uses up an attempt. Unlike the allowance, these do not start the 15-minute pause.
- CJ's definite answer "removed from shelves" is the opposite case and was being ignored: the product was
  asked about again every minute and, if published, stayed on sale. It now retires that product's options
  once and takes a published product off sale. Seen live at 00:21 UTC Dec 5.
- Resume after the allowance returns, observed live: CJ's allowance reset at 00:00 UTC and the scan that
  is live today is working again (803 option checks and 37 catalog outcomes between 23:52 and 00:22 UTC).
  The held pause resumes the same way in its tests (first successful probe clears it).

The scheduler's 5-second limit itself cannot be changed from the app, and "answer first, work afterwards"
was NOT built: it cannot be proven in the test environment (it depends on the hosting), and it would cap a
productive slice at about 30 s while CJ's daily allowance — not time — is already what limits the scan.
The safe fix is therefore the three prepared parts: the pause (most calls answer at once on exhausted
days), the run history (proof that a run finished) and section H (daily jobs off busy minutes).

Not verifiable until this is released: per-run completion times for jobs other than the catalog scan.
What the live records show today is in the addendum (Shopify sync: the 21:23 UTC run finished and
updated all 7,211 options; the 18:23 run cannot be proven either way).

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

## E. Refund recovery (Tax safeguards Stage 2) — extended Dec 5 with late-failure recovery and manual repayment

Files, in order: `release-candidates/refund-reversal-first/migration.sql` → `stage2_reserve_holds.sql` →
`stage2c_late_refund_failure.sql` → `stage2d_manual_repayment.sql` (new, optional: only the repayment
record needs it). Rollback in reverse: `stage2d_manual_repayment_rollback.sql` (refuses while a repayment
is on record) → `stage2c_late_refund_failure_rollback.sql` → `stage2_reserve_holds_rollback.sql` → `rollback.sql`. Each refuses while money is owed, a buyer refund is
unfinished or failed, or a staff alert is unacknowledged; each refuses out of order.
The first three are needed together: the held app code writes the new columns and is refused (nothing sent)
on a database that lacks them.
App (held, fails closed without the tables): `src/lib/refundRouting.ts`, `refundDispatch.server.ts`,
`refundCaseStore.server.ts`, `refundOrder.server.ts`, and new `refundRecovery.ts`, `refundRecovery.server.ts`.
Real-money use additionally needs `SCT_LIVE_REFUNDS_RELEASED=true` (not set).

### New: refunds that Stripe accepts and later fails
What was built: a re-read of every refund Stripe holds for a case. A refund Stripe failed is never left as
"refunded" (new state "refund failed", always flagged); staff get one permanent alert per event (a repeat
check can never alert twice); a confirmed refund is re-read at 1 h, 6 h, 1, 3, 7, 14 and 30 days; a re-send
is possible only when no refund for the case is succeeded or in progress, has its own duplicate-proof key
per attempt, and stops at three attempts; the seller's share stays recovered throughout.

Stripe Test Mode, fake money (`stripe_test_mode_late_failure_results.txt`, run Dec 4 23:55 UTC): 7 passed,
0 failed. The late failure WAS reproduced this time (Stripe fails the refund about two minutes after
accepting it):

| Asked for | Result at Stripe |
|---|---|
| Detection | Refund accepted as succeeded; ~128 s later Stripe failed it (`expired_or_canceled_card`); the case moved to "refund failed" |
| Staff alerts | Two alerts (failed later; must be refunded another way); three more checks and a sweep raised none |
| Duplicate prevention | Refund pressed again, sweep, and a staff re-send pressed twice at once plus once more: still 1 refund and 1 seller take-back at Stripe |
| Retry handling | Stripe REFUSES any second refund to a card whose refund failed ("a previous attempt to refund this charge to the card failed"). The process recognises this, sends nothing, tells staff once, and schedules no further automatic tries |
| Buyer balance | Buyer received $0.00 and is owed $50.00; the order was reopened once (through the stand-in order book) |
| Seller balance | Share $14.25 taken back once and kept by the platform; nothing returned to the seller, nothing owed by the seller |
| Platform ledger | charge +5000, card fee −175, transfer −1425 and take-back +1425, refund −5000 and returned +5000 = 4825 held for the buyer |
| Reconciliation | Stripe's own signed "refund failed" notification names the case; a healthy refund on a normal card stayed confirmed and undisturbed |

### New Dec 5 00:20 UTC: repaying a buyer whose card can no longer be refunded
Staff procedure: `docs/refund-manual-repayment-procedure.md`. Built (held, connected to no screen):
one repayment per case for exactly the amount still owed, recorded by one staff member and confirmed by a
different one; Stripe is re-read first and the entry is refused while any card refund is succeeded or in
progress; after a repayment no card refund can be sent or counted for the case; a staff re-send now marks
the case on the record before any money moves, and the database lets only one of "re-send" and
"repayment" happen for a case. Evidence: 8 app tests, 45 database checks incl. two entries at the same
moment, rollback and re-apply (`release-candidates/fresh-evidence-2026-12-05/refund-stage2d-manual-repayment.txt`).
Not built: the staff screen, and the business choices listed at the end of the procedure.

Honest limits: (1) because Stripe blocks a second card refund after a failure, a SUCCESSFUL re-send could
only be proven with a Stripe stand-in (18 app tests), not at Stripe; in practice a late-failed card refund
ends with staff refunding another way. (2) The process is not connected to anything: no schedule and no
Stripe notification calls it. (3) Reopening the real order and correcting the "tax refunded" ledger entry
when a refund fails later is defined as an interface and proven with a stand-in only; writing it against
the real orders needs its own approval. (4) How the buyer is paid when the card cannot be refunded (bank
transfer, store credit, cheque) is a business decision, not built.

Database evidence for the new step: 45 PASS lines, 0 failed, incl. rollback, exact restoration of the
earlier guard, and re-apply (`release-candidates/fresh-evidence-2026-12-05/refund-stage2c-late-failure.txt`).

### Earlier evidence (Dec 4, unchanged)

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

## F. Destination tax and seller tax identity (Tax Stage 3) — development prepared Dec 5

Database (unchanged, unapplied): `release-candidates/tax-stage3/migration.sql`, `rollback.sql`; 53 storage
checks.

Prepared in development (held; all closed behind the server switch `TAX_STAGE3_RELEASED`, which is not set):
- Rules moved from the candidate folder into the app's own code: `src/lib/tax/stage3/` (34 rule tests).
- Checkout integration: `src/lib/tax/taxProvider.server.ts` now has a destination-tax engine next to the
  flat state table. It is used only when the switch is exactly "true" AND the checkout is a Test Mode one;
  real payments keep the state table until a separate live release. It charges the provider's exact
  amount, records $0 when none is due, or stops checkout — never an estimate (6 tests).
- Seller tax form: `/seller/tax-form`. Checks the details and shows what would be kept (last 4 digits
  only). It saves NOTHING today, and will not until the switch is on, the records exist and the hand-off of
  the full number to Stripe is built.
- Owner tax screen: `/admin/tax` (owner only, read-only): tax held per ship-to state, split into "flat
  estimate" and "Stripe Tax"; the yearly 1099-K worksheet with download; what is still needed.
- Browser check as the owner (Dec 5): form refuses an invalid number and a missing certification, passes
  valid details, shows only the last 4, clears the number, saves nothing; owner screen loads and the
  worksheet downloads. Neither screen is linked from any menu.

Still to build after decisions (each touches checkout or the shared database):
1. DONE Dec 5 (held): the Marketplace checkout passes the ship-to ZIP code, the Test Mode marker and the
   order reference to the tax engine. With the switch closed the tax is identical to today's (tested).
   Still open: the cart preview showing the same figure once the switch is on.
2. Save each order's tax breakdown (`record_order_tax_breakdown`).
3. The hand-off of the seller's full tax ID to Stripe and saving the form.
4. State thresholds in the 1099-K worksheet (today: federal line only).

Accountant decisions still needed: (1) states where PullBid Live must collect, and from when; (2) whether
shipping is taxable in each; (3) product tax code per Marketplace department; (4) state 1099-K thresholds
and the federal threshold year; (5) record retention and treatment of tax already collected under the flat
estimate.

Stripe setup still needed (owner actions in Stripe): (1) tax registrations for the confirmed states, in
Test Mode first — until then Stripe Tax answers $0 "not collecting" everywhere, and adding them also
changes PB Bazaar's Test Mode totals; (2) decision on Stripe's 1099 tax-form product for Connect;
(3) tax-ID matching results come from Stripe only.

## G. Old reconciliation jobs 14 and 15

No change. Re-checked Dec 5 00:22 UTC: still before the first runs. Checked Dec 5 00:05 UTC: the replacements (jobs 35 and 36) have NOT run yet — their first runs
are Dec 5 at 03:15 and 04:00 UTC. Their results can only be read between about 04:05 and 09:00 UTC that
day (the scheduler keeps ~6 hours). Jobs 14 and 15 are active and untouched. Retirement stays a separate
approval after a confirmed success of each replacement.

## H. Move the three daily jobs off busy minutes (new, schedule-only)

`docs/daily-job-schedule-shift.md`. Proposed: financial reconciliation 03:15 → 03:13, Stripe reconciliation
04:00 → 04:03, daily digest 14:00 → 14:03 UTC (and 13:03 / 14:03 for the daylight-saving pair). One job at a
time, digest first, same endpoint and body, rollback = set the old minute back. No code or database change.
Evidence: measured calls per minute; the digest hour gate checked at :03 for every day of 2027 and 2028.

## Two-user live sale rehearsal — still not performed

Script `docs/live-sale-rehearsal-script.md` and the read-only readiness check `scripts/rehearsal/preflight.sql`
are kept ready. Readiness on Dec 5 00:03 UTC: bidding trigger BLOCKED, settlement fixes BLOCKED, safe
cancel BLOCKED (section A not applied); evidence storage private; evidence settings show retention sweep
not started; 4 old demo rows still marked live. The rehearsal has not been run and nothing about it is
claimed as passed. It can start only after A + A-app.

## Approvals needed, grouped

Database changes to the shared database (each with the rollback named in its section):
1. A — live-auction security chain, steps 1–8, then step 9 after the app release.
2. B — scheduled-job run history.
3. D — shipping margin revenue.
4. E — refund recovery: three files together, plus the optional fourth (manual repayment record).
5. F — tax breakdown and seller tax identity storage (after accountant and Stripe decisions).

Releases of held app work (publishing):
6. A-app — safe cancellation and the auction app patch.
7. B-app — run recorder, the completed catalog-scan pause, and withdrawn-product handling in the scan and
   at checkout (the scan and checkout parts need no database change and can be released on their own).
8. C — digest hour gate (then the two schedules, then remove job 38).
9. Everything else held (evidence tools, staff access, encoder warning, saved shipping settings, tax
   screens, refund recovery code) — all inactive without their tables or switches.

Schedule changes:
10. H — three daily jobs, one at a time.
11. G — retire old jobs 14 and 15, after each replacement's first success is confirmed.

Payment behaviour (each separate):
12. Connect refund recovery to Stripe's signed "refund failed" notification and/or an hourly sweep.
13. Reopen the real order and correct the tax ledger when a refund fails later.
14. Decide how a buyer is paid when their card can no longer be refunded (the five owner decisions in
    `docs/refund-manual-repayment-procedure.md`). The staff screen is prepared and closed; switching it on
    needs E applied (all four files) and `MANUAL_REFUND_REPAYMENT_RELEASED` set to `true`.
15. `SCT_LIVE_REFUNDS_RELEASED` and the charge-model cutover.
16. `TAX_STAGE3_RELEASED` for Test Mode checkouts, later a separate live release.

Activation still OFF and not requested here: evidence retention, missing-evidence alerts,
`LIVE_SELLER_SALES_RELEASED`.

Decisions only you, your accountant or Stripe can make: the five accountant items and three Stripe items
in section F; the Bazaar throughput question in the timeouts review.

## Verification and safety pass (Dec 5 2026, 00:30–01:00 UTC)

Nothing published, applied or scheduled. Shared database read only.

| Item | Result | Where |
|---|---|---|
| Jobs 35 and 36 first runs | NOT YET RUN: scheduled 03:15 and 04:00 UTC. Old jobs 14 and 15 active and untouched. | section G |
| CJ withdrawn products | Not buyable today (two live safeguards, re-proven); held fix extended to checkout; whole workflow tested: 21 stand-in tests + 10 throwaway-database checks | `release-candidates/bazaar-cj-withdrawn/README.md` |
| Staff screen for manual repayment | Built, closed, owner/administrators only, not in any menu; 13 new tests + 8 existing; browser-checked signed out and as owner (12 checks) | `src/routes/admin.refund-repayments.tsx`, `docs/refund-manual-repayment-procedure.md` |
| Auction chain | Separate package written; shared-database state re-read; app patch still fits held code | `docs/auction-security-approval-package.md` |

## Unresolved risks

- Live today: the catalog scan burns CJ requests every minute when the allowance is used up and can record
  CJ's refusal as a product failure; fixed only in held work (B-app).
- Live today: bidding in live shows is broken until A is applied.
- Live today (corrected Dec 5 00:50 UTC): a product CJ has withdrawn stays LISTED and is re-asked every
  minute, but it cannot be bought: shoppers are only offered options checked with CJ in the last 24 hours,
  and checkout asks CJ again before any payment. A CJ rate limit or outage can still reject good options
  for good. Both fixed only in held work (B-app). Detail: `release-candidates/bazaar-cj-withdrawn/README.md`.
- New: only 265 of 4,974 published CJ products can be bought at any moment, because CJ's daily request
  allowance covers about 2,100–3,700 option checks a day against 34,549 approved options (owner decision).
- A once-a-day scheduled call can be lost with no retry and no durable record (B and H).
- Job 38 runs at 10 AM New York from Mar 14 2027 unless C is released first.
- A refund that Stripe fails later is, today, invisible to the app for separate-transfer payments; no such
  real payment exists yet (the cutover is not released).
- The scheduler's log lasts ~6 hours, so the Dec 5 reconciliation results must be read before ~09:00 UTC.

## App regression

Dec 5 00:25 UTC, after all changes above: 1,532 passed, 9 skipped, 0 failed; production build passes.
