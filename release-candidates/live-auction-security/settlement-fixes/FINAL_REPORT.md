# Final candidate report — Dec 3 2026

Status: REVIEW CANDIDATES ONLY. Nothing here is applied to the shared database, published or deployed.
The shared database was only read (SELECT / catalog / schedule list). Seller sales locked, Stripe Test Mode,
retention job OFF, missing-evidence alerts OFF. No file under `src/` or `supabase/migrations/` changed.

## 1. Files changed in this pass

| File | What |
|---|---|
| `../live_stream_guard_v2_rollback_0069b_safe.sql` | NEW. Corrected Guard V2 rollback (use this one). |
| `../live_stream_guard_v2_rollback.sql` | Two comment lines added: SUPERSEDED notice. SQL unchanged. |
| `settlement_fixes_v1_1_seller_deletion.sql` | NEW. Addendum: delete guard for shows with an unsettled winner. |
| `settlement_fixes_v1_1_seller_deletion_rollback.sql` | NEW. Its rollback. |
| `account_deletion.candidate.patch` | NEW. App change for `src/lib/account.functions.ts`, NOT applied (`patch --dry-run` passes). |
| `scripts/tests/live-auction-security/run_final_sequence_rehearsal.sh` | NEW. Full migration + rollback rehearsal. |
| `scripts/tests/live-auction-security/seller_deletion_tests.py` | NEW. 20 addendum checks + 5 defect reproductions. |
| `final_sequence_rehearsal_results.txt`, `test_results.txt`, `../live_stream_guard_v2_test_results.txt` | Fresh run output. |

Unchanged: `live_stream_guard_v2.sql`, `settlement_fixes_v1.sql`, `settlement_fixes_v1_rollback.sql`, 0069A, 0069B.

## 2. Exact SQL changes

### 2a. Corrected Guard V2 rollback
The earlier file always re-created the pre-V2 trigger text, which names `live_streams.cf_whip_url`.
The new file keeps the same pre-V2 text but, when `cf_whip_url` no longer exists, removes exactly the lines
0069B removes (same regular expression, same column-exists rule) before re-creating the trigger; it aborts
without changes if any `cf_whip_url` mention would remain. `place_live_bid`, `finalize_auction_round` and the
`buy_live_auction_now` drop are identical to the earlier file.

Proven on the throwaway database:
- column present  -> trigger md5 `f38b5c254d2ed16cfc50688839c86d6c` = today's live trigger, byte for byte;
- column removed  -> trigger md5 `52ed7248b0c36d382fe22bbab22533b8` = exactly what 0069B left;
- earlier file after 0069B -> md5 `f38b…` with `cf_whip_url` named although the column is gone (hazard confirmed);
  running the new file afterwards repairs it.

### 2b. Addendum v1.1 (new finding, see section 4)
```sql
CREATE FUNCTION public.live_streams_block_unsettled_delete() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $function$
BEGIN
  IF OLD.current_bidder_id IS NOT NULL AND OLD.status IN ('live','paused')
     AND NOT (OLD.winner_id IS NOT DISTINCT FROM OLD.current_bidder_id
              AND OLD.winning_bid IS NOT DISTINCT FROM OLD.current_bid) THEN
    RAISE EXCEPTION 'A show with an unsettled winning bidder cannot be deleted; the round must be settled first'
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END; $function$;
REVOKE ALL ON FUNCTION public.live_streams_block_unsettled_delete() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_live_streams_block_unsettled_delete BEFORE DELETE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_block_unsettled_delete();
```
Pre-flight refuses unless settlement_fixes_v1 is applied and refuses a second run. No table, column, grant,
policy, index or row changes. Rollback drops the trigger and the function only.

## 3. Scheduled jobs

Verified: 21 active jobs (read-only schedule list). **The stored command text of the 18 non-app-hook jobs
could not be retrieved**: the read-only SQL access refuses the scheduler's own tables, and the schedule list
returns no command text for them. This item is NOT complete. What is below is the best available evidence.

| Evidence level | Jobs |
|---|---|
| Target shown by the schedule list | `bazaar-cj-scan-every-minute`, `auction-ending-alerts`, `bazaar-shopify-sync-3h` |
| Command in a repository migration AND seen in recorded database statements | `purge_stale_stream_presence`, `purge_stale_cohost_tracks` |
| Command in a repository migration only (live text unverified) | `purge_old_notifications`, `sweep-stuck-auctions`, `platform-reconciliation-5min`, `sweep-inactive-streams` |
| No definition in the repository; target inferred from the name only (unverified) | `daily-ai-hype-post`, `sync-tcgcsv-daily`, `enforce-late-shipments-hourly`, `show-reminders-every-10min`, `financial-reconciliation-nightly`, `stripe-reconciliation-nightly`, `shipping-reminders-hourly`, `fraud-sweep-6h`, `refresh-shipping-analytics-nightly`, `expire-offers-every-5min`, `daily-vault-revalue`, `reevaluate-trusted-sellers-daily` |

What the routines those jobs are believed to call can change (live function bodies / app handlers were read):

| Job (believed target) | Live shows | Settlement / bidder | Orders | Seller payouts | Account deletion |
|---|---|---|---|---|---|
| sweep-stuck-auctions (`sweep_stuck_auctions`) | yes | settles expired rounds, re-arms next round (clears bidder of a settled round) | creates orders | no | no |
| platform-reconciliation-5min (`run_platform_reconciliation`) | ends inactive shows | re-runs settlement | marks unpaid orders failed after 24h | no | no |
| sweep-inactive-streams (`sweep_inactive_streams`) | ends inactive shows | no | no | no | no |
| enforce-late-shipments-hourly (`enforce_late_shipments`) | no | no | late flags, reminders | sets payout holds | no |
| shipping-reminders-hourly (app handler) | no | no | auto-cancels late orders, label refunds | clears payout date | no |
| fraud-sweep-6h (app handler) | no | no | marks packages lost | places account holds | no |
| expire-offers-every-5min (app handler) | no | no | releases offer authorizations | no | no |
| stripe / financial reconciliation (app handlers) | no | no | reconciliation records | no | no |
| reevaluate-trusted-sellers-daily | no | no | no | no (badge only) | no |
| purge / hype / price sync / vault / reminders / analytics / Bazaar | no | no | no | no | no |

Bypass assessment (from the candidate tests, not from live job text):
- Today's `sweep_inactive_streams` and `apply_live_stream_safety` end a show over an unsettled bidder. The
  candidate replaces both; tests I1–I5 and R4–R6 pass (settle first, or defer and audit once per hour).
- `sweep_stuck_auctions` and `reconcile_auction_states` go through `finalize_auction_round`, an approved routine.
- Scheduled jobs run with full database privileges and no signed-in user. Guard V2 does not trust that context
  by itself (T4: a wrapper in the scheduled context is refused), only the named routines.
- Open gap: a job whose stored command differs from the repository (for example raw SQL on `live_streams`)
  cannot be ruled out until the 18 command texts are read. No job named for account deletion exists.

## 4. Account deletion workflow

Verified paths (code search + read-only catalog):
1. Only app path: Settings -> Delete account -> `deleteMyAccount` (`src/lib/account.functions.ts`). It
   (a) clears `live_streams.current_bidder_id` for the user with the service credential, (b) deletes the user's
   rows from 43 tables, (c) deletes the sign-in user, which cascades to the profile.
2. No database function deletes profiles or sign-in users. No other server code calls the account-delete API.
   Triggers on profiles / sign-in users are insert/update helpers only.
3. Removing a user directly from the backend's Users screen takes the same cascade (sign-in user -> profile).
4. Foreign keys (live): `current_bidder_id -> profiles` (no cascade: blocks deletion), `live_streams.seller_id ->
   profiles ON DELETE CASCADE`, `live_bids.stream_id -> live_streams ON DELETE CASCADE`. Orders have no such key.
5. Other code that clears a bidder: `rearm_next_round` (settled rounds) and the seller's show page (five places),
   both covered by Guard V2 + fixes.

Findings:
- **Buyer side (known):** step (a) silently discards an unsettled winning bid. Fixed by settlement_fixes_v1
  (D1–D18) plus the app candidate.
- **Seller side (NEW):** deleting a seller's account while a buyer holds an unsettled win deletes the show and
  its entire bid history; the buyer never gets an order. Reproduced on Guard V2 + fixes v1 (R1, R2). Closed by
  the v1.1 addendum (X1–X10), including the Users-screen path and a deletion racing an in-flight bid.
- **Not fixed, needs your decision:** step (b) deletes payout requests, payout locks, account holds, fraud
  flags, buyer restrictions and suspensions for the departing user, and a seller's deletion removes ended
  shows with their bid history. Unpaid won orders remain after a buyer leaves.

App candidate (`account_deletion.candidate.patch`, unapplied): refuse while the user hosts a live/paused show;
call `account_deletion_release_bidder` and stop with a clear message when refused; nothing is purged first.
It has not been compiled or run, because it depends on the unapplied database candidate.

## 5. Tests (throwaway PostgreSQL 17.12 in a temp folder, all connection variables unset)

| Command | Exit | Result |
|---|---|---|
| `bash scripts/tests/live-auction-security/run_final_sequence_rehearsal.sh` | 0 | 31 step checks pass; suites below |
| `bash scripts/tests/live-auction-security/run_settlement_fix_tests.sh` | 0 | reproduce 15/15, fixes 128/128, V2 regression 218/218, after rollback 217/217 |
| `bash scripts/tests/live-auction-security/run_guard_tests.sh` | 0 | baseline 9/9, candidate 217/217, HTTP 12/12 |

Final sequence suites: settlement fixes 128/128 (x3 on sequence 1, x1 on sequence 2); seller deletion 20/20
(both sequences); defect reproduction 5/5 (twice); Guard V2 regression 218/218 with the column present.

Failures seen and how they were handled (nothing excluded silently):
- **L17** (Guard V2 suite, after 0069B): 217 pass, 1 fails. The check writes `cf_whip_url`, which 0069B removed.
  Still printed as FAIL in the results file; not counted as a defect.
- **I5** failed once (127/128) on the third run of the suite in the same database. Cause: the sweep writes its
  staff-review note at most once per show per hour, and a note from the previous run was still there. The
  harness now clears the audit table before that repeat, as the older scripts already did; 128/128 after.
- First run stopped because the Python database driver was missing in the sandbox; installed, re-run.

Covered: negative (X1–X5, D1–D7, P1–P8), concurrency (X9, D18, O3), retry / idempotency (X1 repeat, O2, O4,
I5, addendum and rollback run twice), regression (Guard V2 suite + HTTP checks), partial failure (O10).
Not run: the app test suite (no app file changed), browser checks, anything against the shared database.

## 6. Which sequences are safe

| Sequence | Result |
|---|---|
| 0069A -> 0069B -> Guard V2 -> fixes v1 -> addendum v1.1 | SAFE on the throwaway database. Recommended order. |
| Rollback: addendum rollback -> fixes rollback -> Guard V2 rollback **(0069b_safe file)** | SAFE. Returns every routine to the exact post-0069B definitions; repeatable; re-apply works. |
| Guard V2 -> fixes -> addendum, no camera change; same rollback | SAFE. Returns to today's definitions byte for byte. |
| Guard V2 (± fixes) first, then 0069B | NOT POSSIBLE as written: 0069B stops at its pinned-trigger check and changes nothing. |
| Earlier `live_stream_guard_v2_rollback.sql` after 0069B | UNSAFE. Do not use. |

Rolling back never restores `cf_whip_url`; undoing 0069B itself is outside these files.

## 7. Remaining risks

1. Stored command text of 18 scheduled jobs unread (section 3).
2. The throwaway fixture has the live foreign keys added for these tests but still omits most live order triggers.
3. Rollback returns to today's behaviour, in which bidding is broken by the old trigger.
4. A server-side emergency end of a show can still skip settlement through other code.
5. Records removed by account deletion (section 4, last finding).
6. The app candidate is uncompiled; the pause/end messages in the show page are still a design note.
7. The 0069B candidate requires exactly 61 historical rows and a quiet period with no genuine live show.
