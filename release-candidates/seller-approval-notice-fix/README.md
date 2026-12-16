# Seller approval notice repair

Status: APPLIED IN THE LAUNCH READINESS DRAFT ONLY (migration 0200). NOT applied to the live app.
It reaches the live app only if the draft is accepted, or if the Owner approves applying `schema.sql` live.

## Fault (confirmed live by function hash, Dec 12 2026)
`admin_set_verification_status` sent a notice of kind `verification_<status>`; the notice rules accept only
`verification`. The refusal cancelled the whole decision, so no seller could be approved, denied or sent for
re-verification. Nine other steps sent refused kinds too (see schema.sql header).

## Repair
Only the notice kind changes (to an already accepted kind) and each notice sits in a block that cannot fail the
action. The accepted-kinds list is NOT widened, so members still cannot forge new notice kinds.

| Step | Was | Now | Effect of the fault |
| --- | --- | --- | --- |
| admin_set_verification_status | verification_<status> | verification | every decision failed |
| support_message_notify | support_reply | support | staff replies to tickets failed |
| admin_waive_buyer_restriction | account_restored | system | restriction could not be lifted |
| record_unpaid_auction_win | account_restricted | warning | restriction at the strike limit rolled back |
| live_evidence_sweep_missing | evidence_missing | admin_note | sweep failed whenever evidence was missing |
| notify_payout_reviewers | payout_review | admin_note | caller failed |
| match_wishlist_on_trade | wishlist_trade | listing | marking a Vault card for trade could fail |
| send_welcome_notification | welcome | system | notice silently never delivered |
| trade_notify_change, trade_issue_notify | trade_* | system | notices silently never delivered |

## Evidence
- `baseline-output.txt`: 7 checks, fault reproduced before the repair with real signed-in test accounts.
- `rehearsal-output.txt`: 40 checks after the repair (approval, denial, re-verification, re-approval, pending,
  permissions, suspension, reinstatement, Owner and staff protection, 64 decisions in an hour, welcome, support
  reply, lifting a buyer restriction).
- `live-hashes.txt` equals the hashes read from the live database (read-only) on Dec 12 2026.
- Run: `python3 regress.py baseline|after` (refuses any backend other than a draft's local one).

## Not tested
The evidence sweep, payout review alert, unpaid-win restriction, trade notices, trade issue notices and wishlist
trade match were changed by the same mechanical edit but have no scenario yet.

## Undo
`rollback.sql` restores the previous ten steps (and the fault). No record is removed either way.
