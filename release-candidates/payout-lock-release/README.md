# Audited release of settled payout locks

**Status: rehearsed, not applied.** It moves no money, changes no order and releases nothing by itself.

## Why
When an order is refunded the database places a `refund_pending` lock for the seller's share. Nothing ever closed that lock
once the refund was complete, and the seller's screens subtracted it from the withdrawable amount although the refunded
order is already left out of that amount, so the same money was taken away twice. The app now counts a lock only while its
order is still counted (`countedLockCents`, `src/lib/payoutFigures.server.ts`); this change adds the way to close the stale
record itself.

## What `apply.sql` adds
`staff_release_payout_lock(lock, reason)`: owner or administrator, personal code entered, written reason, never on an order
they bought or sold (the Owner included: another authorized person releases it), and only when the lock no longer holds
money (its order is refunded, charged back, not paid, or gone). A lock on a paid, unrefunded order is refused. Each release
is recorded once in `admin_action_log` with the lock as it was. Nobody is notified.

## Evidence
`bash run.sh` (throwaway database): preflight, 27 checks, switch-off (`recovery.sql`, keeps every record), switch back on,
and rehearsal-only removal.

## Apply
1. `preflight.sql` on live: every row `ok`.
2. `apply.sql` unchanged.
3. Undo on production: `recovery.sql` only. `rollback.sql` is rehearsal-only and refuses once a release is recorded.
