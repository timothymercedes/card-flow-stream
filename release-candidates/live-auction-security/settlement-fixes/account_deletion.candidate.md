# Application-side candidate for FIX 2 and FIX 1 — UNAPPLIED (not in `src/`)

These changes only make sense after `settlement_fixes_v1.sql` is applied; until then the app is unchanged.

## 1. `src/lib/account.functions.ts` — `deleteMyAccount`, step 1

Replace the direct "clear current_bidder_id" statement with the database release routine and stop when it refuses:

```ts
// 1) Release bidder references. Refused while this account holds the high bid of an unsettled round.
const { data: release, error: releaseError } = await (supabaseAdmin.rpc as any)(
  "account_deletion_release_bidder", { _user_id: userId });
if (releaseError) {
  console.error("[deleteMyAccount] bidder release failed", releaseError.code);
  return { success: false as const, error: "We couldn't check your open auctions. Please try again in a minute." };
}
if (!release?.ok) {
  return { success: false as const, error:
    "You're the high bidder in a live auction that hasn't finished yet. Your account can be deleted as soon as that round is settled." };
}
```
Step 3 keeps its existing failure message; if a bid lands between the release and the deletion, the database refuses the
deletion (foreign key) and nothing is lost.

## 2. `src/routes/live.$id.tsx` — pause / end

The database now answers a pause or end attempt over an unsettled bidder with one of two messages
("Wait for the timer to finish (N seconds left) …" / "This round has a winning bidder that is not settled yet …").
Show that message to the host instead of the generic failure toast, and for the second one offer a "Settle round" action that
calls the existing `finalize_auction_round` and then repeats the pause/end. `endLiveSession` already settles before ending.

## Update Dec 3 2026

Section 1 is superseded by `account_deletion.candidate.patch` (unapplied; also refuses while the user hosts a live or paused show). See `FINAL_REPORT.md`.

## Update Dec 3 2026 (second pass)

`account_deletion.candidate.patch` is replaced by `app_candidate_v2.patch` (unapplied; compiled and tested in a separate copy). It also covers the show-ending handler. See `REMAINING_ISSUES_REPORT.md`.
