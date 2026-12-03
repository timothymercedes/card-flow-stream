# Settlement fixes v1 — UNAPPLIED candidate (Dec 3 2026)

Layered on `../live_stream_guard_v2.sql` (also unapplied). Nothing here is in `supabase/migrations` or imported by the app.
Shared database: read-only checks only (`SHARED_DB_READONLY_CHECKS.md`); zero writes.

| File | Purpose |
|---|---|
| `settlement_fixes_v1.sql` | candidate (complete SQL; pre-flight pins the exact reviewed definitions) |
| `settlement_fixes_v1_rollback.sql` | back to the Guard V2 state, never touching order rows |
| `account_deletion.candidate.md` | app-side changes to make after approval (not in `src/`) |
| `live_snapshot_2026-12-03/` | live routine definitions (catalog reads) used by the throwaway fixture |
| `test_results.txt` | verbatim output of the last isolated run |
| `scripts/tests/live-auction-security/run_settlement_fix_tests.sh` (+ `settlement_fix_tests.py`, `settlement_overlay.sql`) | reproducible harness |

## What changes
1. **Pause / end / inactivity.** Seller and admin/owner writes that pause, end, deactivate or end-stamp a show are refused while a bidder
   holds an unsettled round ("wait for the timer" while it runs, "settle first" once expired). `sweep_inactive_streams()` settles an expired
   round through `finalize_auction_round` before ending; a running round or a failed settlement keeps the show open, audited, retried next sweep.
   `apply_live_stream_safety()` skips shows with an unsettled bidder.
2. **Account deletion.** Even service-role code cannot remove/replace the high bidder or alter the held bid of an unsettled round on a
   live/paused show. New service-only `account_deletion_release_bidder(uuid)`: refuses (changing nothing) while such a round exists,
   otherwise releases settled/dead references and writes an audit snapshot. The existing foreign key is the last line of defence.
3. **One order per round.** New nullable `orders.auction_round`, stamped only by `finalize_auction_round`, unique per (show, round).
   The old (show, buyer, amount) rule now applies only to orders without a round (legacy + break slots/giveaways/queue buy-now: unchanged).
   A stamped round is immutable and cannot be set by clients, service code or look-alike routines. Any other uniqueness failure is re-raised.
4. **Guard V2 gap:** `record_stream_minutes(uuid)` added to the approved routines (V2 alone refuses the seller's minutes credit — reproduced).

Not changed: fees, commission, payouts, tax, shipping cap, receipts, notifications, grants, policies, roles. No existing row is modified.

## Isolated results (throwaway PostgreSQL 17, 103-column live_streams, live Dec 3 routine bodies)
- Reproduction on Guard V2 alone: 15/15 (all three issues + the minutes gap exist before the fixes).
- Fix suite: 128/128 (positive, negative, look-alike routines, 4-way concurrent settle, in-flight-bid vs deletion, retries).
- Guard V2 suite with fixes: 218/218 (one V2 check intentionally inverted: admin can no longer end a show over an unsettled bidder).
- Rollback: byte-for-byte return to Guard V2 + live inactivity routines; unmodified V2 suite 217/217 afterwards; re-apply clean;
  partial rollback with same-price orders present leaves every order untouched; fixes rollback + V2 rollback returns to today's definitions.
- App suite: 1,333 passed, 9 skipped.

## Limits of the evidence
- The fixture models `orders` with the columns settlement uses plus the live auction-number trigger; the other 28 live order triggers
  (shipping cap, order number, snapshot, payout guards) are not reproduced.
- PostgREST HTTP checks were not re-run for this candidate (role/claim simulation in SQL only).
- Live cron job command text could not be read; see check 3.

## Residual risks / decisions for the owner
- Staff "end show" through the server (service role) is not blocked from ending over an unsettled bidder; `endLiveSession` settles first,
  but any other service-role code could still end such a show. Deliberate emergency path — say if you want it closed too.
- A host cannot end a show during a running round that has a bid; they wait for the timer (or an admin uses the existing early-close tool).
- A show whose settlement keeps failing stays live until staff act (audited as `inactivity_settle_failed`).
- Deleting an account with an unpaid won order is still allowed (existing behaviour; the order remains).
- `reconcile_auction_states()` matches orders by bid amount only, so with shipping > 0 it re-calls finalize every 5 minutes (harmless no-op, existing).
- `anon`/`authenticated` hold table-level SELECT (all columns, incl. `cf_whip_url`), DELETE and TRUNCATE on live_streams; RLS stops
  deletes and the API has no truncate, but the publish URL column stays readable until 0069B runs.

## Guard V2 / fixes vs camera-security 0069B
- 0069B as written aborts after Guard V2 (with or without the fixes): it pins today's trigger text and the new text differs
  (exact text comparison; 0069B was not executed). It fails closed — nothing changes.
- Its other dependency check passes: no Guard V2 or fix routine mentions `cf_whip_url`.
- Executed probe: with Guard V2 + fixes applied, `DROP COLUMN cf_whip_url RESTRICT` succeeds and both suites pass (128/128; 217 + the one
  check that writes the dropped column). The guard needs no change for the column removal. 0069B itself issues no row UPDATE on
  live_streams, so it never enters the guard's call paths, and it changes no owner or grant the guard relies on.
- Needed before 0069B can run after Guard V2: re-pin its definition check to the Guard V2 (+fixes) body and drop its line-rewrite step;
  and regenerate `live_stream_guard_v2_rollback.sql` after 0069B (the current rollback restores a body that references the removed column).
- Order "0069B first, then Guard V2" works without edits to either candidate (V2 does not pin the trigger body), with the same rollback caveat.

## Dec 3 2026 re-validation (throwaway PostgreSQL 17.12 only; shared database read-only)

- `bash scripts/tests/live-auction-security/run_settlement_fix_tests.sh` -> exit 0: reproduce 15/15, fixes 128/128,
  Guard V2 suite with fixes 218/218, after fixes rollback 217/217, three rollback rehearsals pass (`test_results.txt`).
  Candidate SQL unchanged by this run.
- `bash scripts/tests/live-auction-security/run_whip_combined_rehearsal.sh` -> exit 0 (`whip_combined_rehearsal_results.txt`):
  - 0069A -> 0069B -> Guard V2 -> fixes applies cleanly; fixes 128/128; V2 suite 217 + 1 not applicable (L17 writes the removed column).
  - Guard V2 (with or without fixes) -> 0069A applies; 0069B then aborts at its pinned-trigger check and changes nothing.
  - Hazard: after 0069B, `live_stream_guard_v2_rollback.sql` restores a trigger body that still names `cf_whip_url`.
    Regenerate the V2 rollback from the post-0069B trigger before applying V2 in that order.
- Read-only: live trigger `prosrc` md5 f38b5c254d2ed16cfc50688839c86d6c (3027 chars) equals 0069B's pinned body exactly.
- Unverified: command text of SQL-only scheduled jobs (not readable); fixture omits most live `orders` triggers; no PostgREST HTTP run.
