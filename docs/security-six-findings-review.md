# Six-finding scan follow-up (Nov 29, 2026)

Scan read: agent_security_v2 v1.94, completed 18:43 UTC, 6 findings (2 Critical, 4 Warnings).
Live database change: `drizzle/migrations/0072_security_0077_six_findings.sql` (reviewed as "0077"), applied with pre/postflight checks. No rows deleted; backfill relabelled 0 moderator grants; all 13 break-slot rows (incl. the 12 historical ones) unchanged.

| # | Finding (scan time) | Production state before | Fix | Evidence |
|---|---|---|---|---|
| 1 | Sold cards reused for rewards (18:43, Critical) | `Users update own vault` allowed any column, incl. `is_sold`/`status` | Invoker trigger `a_security_vault_sale_state`: anon/authenticated cannot insert sold cards, mark cards sold, or change any field of a sold card except showcase order/visibility. Settlement triggers (definer) and service role unaffected. Rewards already idempotent per user/set (`reward_claims` unique, one wheel spin per set). | Isolated Postgres scenarios; `securitySix.test.ts` |
| 2 | Users add credits (18:43, Critical) | `award_credits` EXECUTE already revoked from clients (drizzle 0001), but body trusted any caller | `award_credits` now requires a single-use transaction flag set only inside `claim_reward`/`spin_collection_wheel`, positive bounded amounts, known sources; client write grants on wallet/ledger revoked; ledger UPDATE/DELETE blocked for clients; wheel RPC no longer executable by anon/PUBLIC. | Isolated scenarios (direct RPC, forged flag, direct inserts denied; spin and service claim still grant once) |
| 3 | Users approve own stories (18:43, Warning) | Column default `approved`; client chose status on insert | Default `pending`; trigger forces client inserts to pending and allows moderation changes only by active owner/admin/moderator who is not the poster. Composer now calls `publishStory` (server image check → approve; check failure → pending for review; block → nothing saved). | Isolated scenarios; `storyPublish.test.ts` |
| 4 | Stream access after withdrawal (17:54, Warning) | 0074 already made `is_stream_staff` require an accepted invite/request | Withdrawing/deleting an accepted invite or request now also relabels the derived moderator grant `revoked`; re-acceptance restores it; hosts cannot accept on an invitee's behalf. Chat reads/sends and realtime keep using the RLS-checked `is_stream_staff`. | Isolated scenarios |
| 5 | Extra break slots (17:05, Warning) | 0075 restrictive deny + owner-only trigger already blocked direct inserts | Retired the leftover permissive direct-insert policy; claims only through `claim_break_slots`. | Postflight + scenario |
| 6 | Unpublished products (17:05, Warning) | Handler already returned nothing since `e222e994` | Removed `bazaarComingSoon.functions.ts` and its callers; shopping reads published rows in active stores only. | `finalLockdown.server.test.ts` |

Sibling checks: other definer RPCs callable by members with amount parameters are bids only; `award_xp` is not member-callable; `posts` already block client moderation changes; collection rewards count only unsold, non-demo Vault cards server-side.

Limitations: members can still add self-reported cards to their Vault (collection is self-declared); story images that fail the automated check for infrastructure reasons wait for staff review; the deep scan must be rerun from the Security view.

Re-run isolated checks: `scripts/security/0077/run.sh` (local throwaway Postgres; never connects to the project database).
