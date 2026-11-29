# 0068 fresh-schema adaptation of V7 (NOT applied anywhere)

Isolated preparation only. Never run against the managed project database.
Kept outside `drizzle/migrations` on purpose: a file there is applied by the next
migration of any kind, and the journal must be written by the migration tool.

## Files and hashes
| File | SHA-256 |
| --- | --- |
| `../0066_dispute_v7_upgrade_and_security.sql` (tested V7, unchanged) | `cefa079c7ac69b84985e929cdcea6fffa8f351bd41991136de9821c7aad0a855` |
| `../v5_actual.sql` (unchanged) | `7ccae96203ac049ff815ad3e6bb5cab5786b9352cbfa286d36c309a655b27949` |
| `0068_dispute_v7_upgrade_and_security.sql` (new, NOT byte-identical) | `cab5df0b79bef372abaaa0a0668bc51fb1a04bdaa5254985870f641094b94ae8` |

## Why a change was needed
Actual Main has only `public.disputes` (27 columns, 0 rows). The unmodified V7
fails on it: `ERROR: column "initial_decision" does not exist` (line 165), since V7
assumes the V5 child tables and columns.

## Exact adaptation
`0068` = header comment + `v5_actual.sql` verbatim + V7 verbatim with only its
top-level `BEGIN;` (line 7) and `COMMIT;` (last line) removed, because the runner
owns the transaction. Nothing else in V7 changed (checked by substring comparison).
Both parts run in one transaction, so V5 objects never exist on their own.

## Test model (`main_baseline.sql`)
Generated from read-only catalog queries of Main: exact `disputes` columns,
defaults, FK, indexes, RLS policies, privileges (anon/authenticated hold ALL),
`trg_disputes_audit`, `track_dispute_audit`, `append_dispute_message`, `has_role`,
real `app_role` (admin, moderator, user, owner, support), full 96-column `orders`
with `orders_restrict_client_update` and `orders_protect_payouts`, storage
dispute-evidence bucket and its two policies.
Stubs/simplifications: `profiles` (id, username only), `log_account_event`,
`lock_order_funds`, `release_order_funds`, `recalc_seller_trust`, a simplified
orders SELECT policy; other orders triggers are not modelled. The test session
user is `postgres`, not the API's `authenticator`, so the `session_user`
bypass in `orders_restrict_client_update` always applies in tests.

## Run
`bash run_main.sh` (needs PostgreSQL 17; disposable DB on port 55480, deleted on exit).
