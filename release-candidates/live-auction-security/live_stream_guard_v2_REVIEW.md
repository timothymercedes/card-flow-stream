# Live show auction guard — revision 2 (UNAPPLIED, for owner review)

Files (all outside app imports and supabase/migrations):
- `live_stream_guard_v2.sql` — candidate migration
- `live_stream_guard_v2_rollback.sql` — rollback
- `live_stream_guard_v2_test_results.txt` — verbatim output of the last isolated run
- `scripts/tests/live-auction-security/run_guard_tests.sh` (+ `gen_guard_fixture.py`, `guard_tests.py`) — reproducible harness

Nothing has been applied to the shared database. No fee, payout, Stripe, retention or alert setting changed.

## 1. Seller-authorization defect (fixed)
Revision 1 copied `current_bidder_id`, `current_bid`, `winner_id`, `winning_bid`, `winner_username`
from NEW whenever bidding looked inactive. Revision 2 has no such copy. Seller rules, all states:

| Field | Seller may | Never |
|---|---|---|
| current_bidder_id | clear it, only after the round is settled (or it is empty) | assign any user |
| winner_id / winning_bid / winner_username | clear all three together with the bidder when a new round starts | set any value |
| current_bid | set an opening price while nobody holds the bid | change it while a bidder holds it (incl. after settlement, which would re-open settlement) |
| ends_at | start/stop between rounds; extend a running round | shorten, clear or revive a round a bidder holds; start a round that carries a bidder/winner |
| snipe_extends / sudden_death_active | reset to 0 / false between rounds | any other change |
| snipe_price | set/clear; with a bidder only ≥ current bid + increment | — |
| round_number and 25 other protected fields | — | any change |

"Settled" uses the same definition as the settlement engine's own idempotency check
(winner = bidder and winning bid = current bid). Auction terms (16 fields) are locked while a bidder holds the round.

## 2. Fail-closed for all 103 columns
Every caller class has an explicit column list (seller: 52 presentation + 16 terms + 9 round fields; staff: 11).
Any other column that differs between OLD and NEW raises an error naming it, so columns added later are protected automatically.
Revision 1's seller list also silently dropped fields the app writes (KO, collab, break price, listing type) — now included.

## 3. Trusted database routines
Trusted only when the immediate PG_CONTEXT frame is an approved routine, every outer frame is an approved orchestrator,
the routine is SECURITY DEFINER, and `current_user` equals its owner. The trigger is SECURITY INVOKER, so a direct client
write runs as `authenticated` and can never match. Each routine gets its own column list and checks:
place_live_bid (recorded bid row required, increment, anti-snipe/sudden-death bounds), buy_live_auction_now,
finalize_auction_round (winner = recorded high bidder, round +1), admin_replay_finalize (admin only, timer into the past),
rearm_next_round (refused while unsettled), activity/inactivity routines (their own fields only).
Revision 1 would have broken scheduled settlement (sweep/reconcile frames were rejected) and silently dropped host activity pings.

## 4. Investigations
- **No-winner round_number:** confirmed it did not advance (baseline B4). The candidate advances it, so every closed round has a
  unique number and later bids cannot collide with its bid keys. Visible effect: the default item label after an unsold round skips
  a number (unsold "Bid #3" → next "Bid #4"). Alternative if you prefer: keep numbering and only fix the audit entry.
- **place_live_bid duplicate:** confirmed defect (baseline B3): the show update stayed committed while the caller was told
  "duplicate" — an EXCEPTION block only rolls back its own statements. Candidate writes the bid row first; a collision now aborts the
  whole call with "You already placed a $X bid in this round" and nothing changes (P1).

## 5. Findings not changed (need your decision)
- A seller (or inactivity auto-end) can end/pause a show while a bidder holds an unexpired round; settlement then never runs.
- `orders` is unique on (show, buyer, amount): a buyer winning two items in one show at the same price gets no second order.
- After rollback/apply, `release-candidates/live-whip-security/0069B` must be re-reviewed (it pins the old trigger body).

## 6. Before applying (read-only checks, with your approval)
1. Confirm live definitions of place_live_bid/finalize_auction_round still match the rollback file (pg_get_functiondef).
2. Confirm all routines in the preflight list exist, are SECURITY DEFINER and share one owner (the migration also aborts otherwise).
3. List UPDATE policies on live_streams and scheduled jobs that write live_streams directly with plain SQL (those would be refused).
4. Count shows stuck with an unsettled bidder and no timer (legacy state needing staff resolution).

## 7. Rollback
`live_stream_guard_v2_rollback.sql` restores the prior trigger, place_live_bid and finalize_auction_round bodies and drops
buy_live_auction_now. Rehearsed: after rollback the original bidding defect returns exactly, and the candidate re-applies cleanly.

## 8. Follow-up candidate (Dec 3 2026)
The three findings in section 5 are addressed by the unapplied candidate in `settlement-fixes/` (see its REVIEW.md).
