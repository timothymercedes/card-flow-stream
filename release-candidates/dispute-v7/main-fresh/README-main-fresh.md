# 0068 fresh-schema adaptation of V7 (NOT applied anywhere)

Isolated preparation only. Never run against the managed project database.
Kept outside `drizzle/migrations` on purpose: a file there is applied by the next
migration of any kind, and the journal must be written by the migration tool.

## Files and hashes
| File | SHA-256 |
| --- | --- |
| `../0066_dispute_v7_upgrade_and_security.sql` (tested V7, unchanged) | `cefa079c7ac69b84985e929cdcea6fffa8f351bd41991136de9821c7aad0a855` |
| `../v5_actual.sql` (unchanged) | `7ccae96203ac049ff815ad3e6bb5cab5786b9352cbfa286d36c309a655b27949` |
| `0068_dispute_v7_upgrade_and_security.sql` (new, NOT byte-identical; rebuilt by `build_0068.sh`) | `fc793c18a12f45a6b22c55244a6031e3b264f29e200460fe62fc88eb29409aad` |
| previous 0068 before the final staff-note privacy correction (superseded) | `b17bf0da030694fe75065eb37c450c492ac3808d86b9263419835ff5b2c4b703` |
| previous 0068 without Part C (superseded) | `cab5df0b79bef372abaaa0a0668bc51fb1a04bdaa5254985870f641094b94ae8` |

## Why a change was needed
Actual Main has only `public.disputes` (27 columns, 0 rows). The unmodified V7
fails on it: `ERROR: column "initial_decision" does not exist` (line 165), since V7
assumes the V5 child tables and columns.

## Exact adaptation
`0068` = header comment + `v5_actual.sql` verbatim + V7 verbatim with only its
top-level `BEGIN;` (line 7) and `COMMIT;` (last line) removed, because the runner
owns the transaction, + `part_c_app_compat.sql` (new). Nothing else in V7 changed (checked by substring comparison).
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
orders SELECT policy; other orders triggers are not modelled. Migration and
fixture setup run with explicit privileged resets; caller cases use the API
session model described below.

## Run
`bash run_main.sh` (needs PostgreSQL 17; disposable DB on port 55480, deleted on exit).

## Part C (new SQL, appended after V7; nothing in V7 is weakened)
- C1 `track_dispute_audit`: explicit enum casts. **Pre-existing Main defect**, confirmed
  read-only on Main: `EXPLAIN SELECT log_account_event(..., CASE ... END, ...)` fails with
  `function ... (uuid, text, unknown, text, ...) does not exist`; Main has only the enum
  signature, so every lifecycle_status change on Main fails today (0 lifecycle audit rows).
- C2 `stripe_status`, `stripe_last_event_id`, `stripe_last_event_at` (nullable, additive).
- C3 BEFORE INSERT trigger derives buyer/seller/reported user from the order; filer keeps
  read access to own filing (`p_disputes_select_reporter`, reporter_id = auth.uid()).
- C4 messages and evidence lists append-only for every caller, server key included.
- C5 `append_dispute_message(uuid,text,text)` rewritten: auth.uid() participant/admin/owner,
  username from profiles and role from user_roles (argument ignored), 1–2000 chars,
  closed cases refused; authenticated only.
- C6 `attach_dispute_evidence(uuid,text)`: path must be `<auth.uid()>/<dispute>/<safe name>`
  and exist in private `dispute-evidence` owned by the caller; append + audit; authenticated only.
- C7 `set_dispute_review_stage(uuid,text,text,uuid)`: staff labels only (no status/appeal/
  closure/payout change); resolution labels admin-only and must match the recorded initial
  decision; staff-only internal note per change; closed cases must be reopened.
  `p_note` is inserted only into `dispute_internal_notes`; it never changes
  `reconciliation_notes` or any other participant-readable `disputes` column.
- C8 `sync_stripe_dispute(...)`: service_role only; inserts new chargebacks (participants from
  order) and syncs Stripe metadata only, ignoring replays and older events.

## Auth model in tests
`authenticator` LOGIN NOINHERIT role granted anon/authenticated/service_role. Every one
of the 14 scenarios and 49 compatibility cases begins with
`SET SESSION AUTHORIZATION authenticator; SET LOCAL ROLE ...` and asserts both
`session_user = 'authenticator'` and the expected current role. Every caller switch
repeats that assertion; `auth.uid()` and `auth.role()` read the request JWT claims.
Only explicitly marked fixture/catalog setup resets to the privileged migration user.

## Remaining simplifications
`profiles` (id, username), stubbed `log_account_event` (same signature/defaults, records
calls), `lock_order_funds`/`release_order_funds`/`recalc_seller_trust` stubs, a simplified
orders SELECT policy, and 18 unrelated orders triggers not modelled. Storage is a table
model of `storage.objects` (no storage API). `auth.uid()` reads only `request.jwt.claim.sub`.

## Final privacy verification
- C7 preserves `reconciliation_notes` byte-for-byte and inserts `p_note` only into
  `dispute_internal_notes`; the pre-V7 moderation fallback also never copies staff
  notes into participant-readable dispute columns.
- A unique sentinel staff note was checked against every column of the participant-readable
  dispute row. Buyer and seller each read their own dispute, saw no sentinel in any column,
  and received zero rows from `dispute_internal_notes`; staff retained the internal note.
- `DisputeThread` and `/disputes` use explicit field projections, not `select("*")`.
  Three application regressions lock those projections and exclude staff/reconciliation data.
- Fresh disposable PostgreSQL 17.12 result: 14/14 V7 scenarios and 49/49 compatibility
  cases passed, including the three new staff-note privacy cases. Full application result:
  528 passed, 9 pre-existing isolated Stripe tests skipped. Fixture transactions rolled back;
  the disposable database was destroyed.

## App rollout order
The app code falls back to the old direct writes only when a workflow function is missing
(PGRST202), so it is safe before 0068 is applied; after 0068 the fallbacks never run.
