# Live auction security chain — separate approval package (Dec 5 2026)

Status: NOT APPLIED, NOT PUBLISHED. Every file named here is a review candidate. The shared database was
only read. Seller sales locked, Stripe Test Mode, evidence retention OFF, missing-evidence alerts OFF.
This package stands alone: approving it approves nothing else in `docs/production-approval-package.md`.

## 1. Why it is needed
1. Live bidding is broken in the shared database today: the show-row guard names fields that no longer
   exist, so every live bid fails (found in the two-user rehearsal). The rehearsal cannot run until this is fixed.
2. A seller can change who holds a round; a show can be paused, ended or deleted over an unsettled winning
   bid; one round can produce two orders.
3. Signed-out and signed-in roles hold the right to empty the shows and bids tables (confirmed again today).
4. Removing a half-created show from the browser silently does nothing and leaves it behind.

## 2. Shared database today (read-only checks, Dec 5 2026 00:45 UTC)
| Check | Result |
|---|---|
| Any chain routine present (`buy_live_auction_now`, `cancel_unstarted_stream`, `live_streams_settle_before_close`, `live_streams_block_unsettled_delete`, `account_deletion_release_bidder`) | none — chain not applied |
| `orders.auction_round` | absent (step 3 pre-flight expects this) |
| `live_streams.cf_whip_url` (public camera key) | still present — step 1 not applied |
| Triggers on shows | `live_streams_apply_saved_shipping`, `security_break_reveal`, `trg_audit_live_stream_change`, `trg_live_streams_restrict_bidder`, `trg_notify_followers_on_live`, `trg_spawn_next_recurrence` |
| Signed-out role may empty the shows table / the bids table | yes / yes |
| Signed-in role may empty the shows table / delete show rows | yes / yes |
| Shows marked live or paused | 4, all created May 7 2026, none with an unsettled bidder |

The four May rows are old records still marked live, not broadcasts. Before the window, confirm no genuine
show is running; the chain changes no existing row, so these four stay exactly as they are.

## 3. The nine steps, in order (stop at the first error)

| # | What | File (under `release-candidates/`) | Depends on | Kind |
|---|---|---|---|---|
| 1 | Move camera keys off the public show row: backfill, app cutover, then retire the public column | `live-whip-security/0069A_private_whip_backfill.sql`, app cutover, `live-whip-security/0069B_public_whip_retirement.sql` | its own review `docs/live-whip-cutover-review.md`; no genuine show live or paused for 0069B | database + app, SEPARATE approval |
| 2 | New show-row guard (all 103 columns allow-listed), `place_live_bid`, `finalize_auction_round`, atomic `buy_live_auction_now` | `live-auction-security/live_stream_guard_v2.sql` | none (works with or without step 1) | database |
| 3 | Settle before pause/end; account deletion waits for settlement; one order per round (`orders.auction_round` + unique index) | `live-auction-security/settlement-fixes/settlement_fixes_v1.sql` | 2 (pre-flight compares step 2's routines byte for byte) | database |
| 4 | A show with an unsettled winner cannot be deleted | `…/settlement_fixes_v1_1_seller_deletion.sql` | 3 | database |
| 5 | Close guard for every caller including the server credential; guard against emptying the table | `…/settlement_fixes_v1_2_close_guard.sql` | 3 and 4 | database |
| 6 | Remove the right to empty shows/bids from signed-out and signed-in roles; remove signed-out write rights | `…/settlement_fixes_v1_3_privileges.sql` | none | database (privileges) |
| 7 | Add `cancel_unstarted_stream(show)` so a half-created show is removed safely | `…/settlement_fixes_v1_4_safe_cancel.sql` | none | database |
| 8 | Publish the app parts that use the chain (section 5) | app | 3–7 applied | app release |
| 9 | Remove the signed-in role's right to delete show rows directly | `…/settlement_fixes_v1_4b_revoke_seller_delete.sql` | 7 applied AND 8 live | database (privileges) |

Steps 2–7 can be applied in one quiet window. Step 9 must wait for step 8, otherwise the published app could
no longer remove a half-created show. Step 1 is independent: steps 2–9 may go ahead without it.

File fingerprints (first 16 characters of SHA-256), so the reviewed files are the applied files:
`live_stream_guard_v2.sql` 39533849bbd013cf · `settlement_fixes_v1.sql` eb227f2cd63fe8a6 ·
`v1_1_seller_deletion` d8a88d1068b76890 · `v1_2_close_guard` 79d1c82b49006628 · `v1_3_privileges`
ab31186606671ebd · `v1_4_safe_cancel` 8a17bed10ba3d231 · `v1_4b_revoke_seller_delete` 167bc3fba0faff19.

## 4. Rollback (strict reverse order; each file removes only what its step added)

| Undo step | File | Note |
|---|---|---|
| 9 | `…/settlement_fixes_v1_4b_revoke_seller_delete_rollback.sql` | restores the direct delete right |
| 8 | publish the previous app version | only needed if the app release itself misbehaves; the new app works with steps 2–7 in place |
| 7 | `…/settlement_fixes_v1_4_safe_cancel_rollback.sql` | refuses while step 9 is still applied |
| 6 | `…/settlement_fixes_v1_3_privileges_rollback.sql` | restores the old rights |
| 5 | `…/settlement_fixes_v1_2_close_guard_rollback.sql` | |
| 4 | `…/settlement_fixes_v1_1_seller_deletion_rollback.sql` | |
| 3 | `…/settlement_fixes_v1_rollback.sql` | |
| 2 | `live-auction-security/live_stream_guard_v2_rollback_0069b_safe.sql` | NEVER the older `live_stream_guard_v2_rollback.sql`: it names a column step 1 removes |
| 1 | no automatic rollback of 0069B | putting camera keys back on the public row would reopen the exposure; see `docs/live-whip-cutover-review.md` |

No order, bid, show or audit row is deleted by any step or rollback. Rolling back step 2 restores today's
guard, which means live bidding is broken again. If step 8's app version must be withdrawn while step 9 is
applied, undo step 9 first.

Tested: full apply in this order, full rollback in reverse, and re-apply (`run_full_chain_in_order.sh`, 37 checks).

## 5. App release sequence (step 8)

Two app parts use the chain:

| Part | Where | State today |
|---|---|---|
| Safe removal of a half-created show (`cancelUnstartedStreamSafe`) | `src/lib/liveCancel.ts`, used by `src/routes/sell.tsx`, `showoff.tsx`, `obs-hub.tsx` | in held work, tested (6 tests). Without step 7 it leaves the show in place and says so. |
| Account deletion waits for settlement; ending a show settles a held round first | `src/lib/account.functions.ts`, `accountDeletion.server.ts`, `liveTermination.ts`, `liveTermination.functions.ts` | Added to the code Dec 5 2026 01:10 UTC; 21 tests pass. |

Sequence:
1. Apply database steps 2–7 in a quiet window. Run the read-only checks of section 2 again; expected: five
   routines present, `orders.auction_round` present, the emptying rights gone.
2. In the preview (which shares the database): place a bid in a test show and confirm it is accepted.
   This is the first moment the two-user rehearsal can run.
3. Add the account-deletion and show-ending change to held work; run its tests and the full suite.
4. Publish step 8. Publishing releases the whole project, so choose one:
   - a) an isolated release containing only these app parts on top of the live version (same method as the
     cron and shipping-reminder releases), or
   - b) release all held work together (approval item 9 of the main package).
5. On the live site: create and abandon a show setup; confirm the half-created show is removed.
6. Apply step 9. Confirm a signed-in member can no longer delete a show row directly and that step 5 still works.

## 6. Test evidence (throwaway PostgreSQL 17, never the shared database)
Fresh run Dec 5 2026 00:15–00:17 UTC, overall PASS, 606 pass lines, 0 failures
(`release-candidates/live-auction-security/fresh-run/SUMMARY.txt`):

| Suite | Result |
|---|---|
| Guard: tampering, seller manipulation, timers, anti-sniping, sudden death, finalization, reset | 241 pass lines (baseline 9, candidate 217, through the API 12) |
| Settlement fixes v1, plus regression after rollback | 166 |
| Close guard v1.2, plus regression, rollback, re-apply | 60 |
| Privileges v1.3, plus rollback | 15 |
| Safe cancel v1.4 / v1.4b on the full chain, incl. 40 cancel-versus-go-live races | 42 |
| Full apply and full rollback rehearsal | 31 |
| Camera-key step combined with the auction chain, in each order | 14 |
| Whole chain in production order, reverse rollback, re-apply | 37 |

Not tested, and cannot be before the chain is applied: a real two-person bid in the shared preview.

## 7. Points to confirm before approving
1. Server credential rule — RESOLVED Dec 5 2026 01:05 UTC. The `current_user` test is removed from steps 2 and 3
   (and from the step 3 rollback): the guard accepts the server credential only when the VERIFIED token role
   says so. A database session that merely runs as the server role, with no verified token, is refused
   (new tests SR2–SR4). Browsers cannot set the token role: the API verifies the signature, `set_config` is
   not callable through the API (test H9), and no public routine sets the role claim to the server role
   (read-only check of all 17 routines that call `set_config`). Trusted background work keeps working:
   scheduled jobs 8, 11 and 13 call `sweep_stuck_auctions()`, `run_platform_reconciliation()` and
   `sweep_inactive_streams()` (read from the database log), all approved routines; app server code reaches
   the database through the API with a verified server token. Every suite re-run afterwards: overall PASS.
   New fingerprints: `live_stream_guard_v2.sql` 2b6a6375b07fbd3d · `settlement_fixes_v1.sql`
   3a464b0c8b885042 · `settlement_fixes_v1_rollback.sql` f88c4dac3caa6af3.
2. Older scheduled jobs — CHECKED Dec 5 2026. The database log shows jobs 8, 11 and 13 call approved routines;
   jobs 4 and 5 only clean presence and co-host rows. Still watch their first runs after step 2.
3. Account deletion still removes the departing user's payout, hold and fraud records (not changed here).
4. Step 1 (camera keys) has no automatic way back once 0069B is applied.

## 8. Approvals, one per line
1. Apply steps 2–7 to the shared database in one quiet window.
2. Publish step 8 — isolated (a) or with all held work (b).
3. Apply step 9 after step 8 is live.
4. Separately: step 1, the camera-key cutover.
5. Decision on point 7.1.
