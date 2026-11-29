# Live auction server-guard addendum

Date: 2026-11-29. This extends `live-obs-security-review.md`. Production functions were inspected read-only. No production database/function changes, bids, orders, payments, deployment or publication occurred.

## Unapplied candidates

1. `release-candidates/live-whip-security/0069_live_stream_whip_privacy.sql`  
   SHA-256: `8354ce1e538876a07dd1b33c689221d2f13a7342d1239ac45c9a7c5731f1f97c`
2. `release-candidates/live-auction-security/0070_live_auction_server_guards.sql`  
   SHA-256: `41f65bdddc6686476faf2d509c120f5a42ecf3621cae026aa7dadf83cd51c920`

Neither is registered in a migration journal. Reconcile manual V7/0068 production history with the Drizzle journal ending at 0067 first. Apply the WHIP cutover before the auction candidate, coordinate generated-type refresh, and migrate the database before publishing the new instant-win client. Until then, current production RPCs retain the reported gaps and the new client correctly returns an unavailable-RPC error instead of falling back to unsafe writes.

## Proposed server changes

- `place_live_bid`: explicit rejection when either `mode='show_off'` or `stream_type='show_off'`; all existing restriction, unpaid-order, bid-block, increment, anti-snipe and sudden-death behavior retained.
- `finalize_auction_round`: explicit Flex rejection, `status='live'` requirement, and `ends_at <= now()` requirement before existing seller/winning-bidder/admin/owner authorization and settlement. No early admin override was added.
- New `buy_live_auction_now(uuid)`: authenticated-only atomic instant-win. Locks the stream, rejects Flex/self-purchase/closed or already-won rounds, verifies stored positive snipe price, minimum increment, existing bid restrictions, unpaid orders and stream blocks, writes one bid, closes the timer, audits the action, and calls the existing finalization/settlement engine in the same transaction. Serialized retries return the existing order without duplicate bids/orders. PUBLIC execute is revoked; authenticated and service roles receive explicit grants.
- `rearm_next_round`: explicit Flex rejection.
- `sweep_stuck_auctions` and `reconcile_auction_states`: exclude Flex by both mode and stream type, including malformed rows with timers.
- Restrictive bidder trigger: transaction-local `app.auction_rpc` marker allows only the fixed-statement guarded RPCs to persist their own timer/winner changes. Direct API updates cannot forge that marker through public PostgREST RPCs.

### Trigger discrepancy found

The production definition returned by `pg_get_functiondef` did **not** contain the reported `NEW.ends_at := OLD.ends_at` or `NEW.snipe_price := OLD.snipe_price` assignments. A direct-write fixture confirmed both fields could otherwise be changed. The coordinated candidate now resets both explicitly, in addition to removing the obsolete WHIP reference before its column drop. This is intentionally stronger than the extracted production trigger and matches the requested safety boundary.

## Client correction

`buyNowSnipe()` no longer updates `current_bid`, `current_bidder_id`, `ends_at`, or `snipe_price`. It calls only `buy_live_auction_now`, requires the existing card gate, prevents concurrent double submission, validates the returned winner and exact stored price, and displays success only after confirmed settlement. Failure never assumes a purchase.

## Disposable verification

`bash scripts/tests/live-auction-security/verify_auction_guards.sh` executes the exact two candidates against throwaway PostgreSQL 17.12 and PostgREST 14.12 with fixture-only JWTs.

Passed cases:

- Buyer normal bid, minimum increment denial, seller self-bid denial, restricted user, stream-blocked user, unpaid-order user, and duplicate bid idempotency.
- Concurrent identical normal bids: one success and exactly one bid record.
- Three final-window anti-snipe extensions, sudden-death arming, and sudden-death winning bid; RPC timer changes survive the restrictive trigger.
- Atomic instant-win at the stored price, one order and one bid, retry idempotency, current-bid-at-snipe denial, and concurrent buyers producing exactly one winner/order/bid.
- Early winning-bidder and admin finalization denied; nonparticipant denied; expired winning-bidder finalization succeeds; paused finalization denied.
- Both Flex `mode='show_off'` and `stream_type='show_off'`: bid, instant-win, finalize and rearm denied, including a duplicate-bid attempt with malformed existing Flex bid history. Sweep/reconcile return zero actions and create no bids/orders despite malformed expired timers.
- Direct authenticated table update cannot close the timer or clear snipe price. Direct order insert is permission-denied.
- Actual local PostgREST HTTP: anonymous bid 401, authenticated normal bid 200, early finalize 400, direct order POST 403, atomic instant-win 200.

`bash scripts/tests/live-security/verify_whip_privacy.sh` also passes after the coordinated trigger update: active cutover refusal, 61 preserved private values, public column removal, anon/viewer/cohost denial, host/service access and public playback reads.

Application regression: **84 test files passed, 1 skipped; 631 tests passed, 9 pre-existing skips**. Typecheck, patch check and latest automatic build passed.

No real customer order, production RPC call, Stripe/payment flow, payout or settlement was executed. These are isolated authorization and transaction proofs, not production-cutover evidence.
