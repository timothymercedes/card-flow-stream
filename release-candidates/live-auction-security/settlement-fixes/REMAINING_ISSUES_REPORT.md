# Remaining issues report — Dec 3 2026 (second pass)

Status: REVIEW CANDIDATES ONLY. Nothing applied to the shared database, no file under `src/` or
`supabase/migrations/` changed, nothing published or deployed. Shared database: SELECT / catalog / log reads only.
Seller sales locked, Stripe Test Mode, retention job OFF, missing-evidence alerts OFF.

## 1. A buyer's winning bid can no longer be lost — every path

Inventory (live catalog read + code search): ten database routines write `live_streams`
(`place_live_bid`, `finalize_auction_round`, `rearm_next_round`, `admin_replay_finalize`, `apply_live_stream_safety`,
`sweep_inactive_streams`, `confirm_live_stream_active`, `extend_flex_live_session`, `touch_live_stream_activity`,
`record_stream_minutes`); four more only call those (`sweep_stuck_auctions`, `reconcile_auction_states`,
`run_platform_reconciliation`, `admin_force_rearm`). No routine deletes shows, bids, profiles or sign-in users.
Server code that writes shows: `endLiveSession` (seller + staff emergency end), `deleteMyAccount`, OBS activation
(paused -> live only), saved shipping settings (seller session), promotion counters (service credential, unrelated columns).

| Path | Before this pass (Guard V2 + fixes v1 + v1.1) | Now (candidate) |
|---|---|---|
| Seller / signed-in staff pause or end | refused | refused (unchanged) |
| **Staff emergency end (`endLiveSession`, service credential)** | **NOT protected: show ended, bid stranded, later erased by the buyer's account deletion (R1–R3)** | refused by v1.2 until settled (C1–C6, C11, C16); app candidate settles first |
| Service credential pause / remove timer / change shipping of a held round | NOT protected (R4–R6) | refused (C2, C5, C7) |
| Scheduled job running raw SQL | refused | refused (C8) |
| Inactivity sweep, 5-minute reconciliation, stuck-auction sweep | settle first or leave open | unchanged, re-proved with v1.2 (C21–C23) |
| Delete of the show row / seller account cascade | refused (v1.1) | unchanged (20/20) |
| TRUNCATE of the shows table | not covered | refused while any round is unsettled (C26, C27) |
| Bid arriving while the end is issued | — | end waits, then is refused (C24) |

New file `settlement_fixes_v1_2_close_guard.sql`: one BEFORE UPDATE row trigger for every caller and one BEFORE TRUNCATE
trigger. No table, column, grant, policy, index or row changes. Rollback drops the two triggers and two functions.

## 2. Account deletion

- Database addendum v1.1 re-validated together with v1.2: 20/20.
- App candidate `app_candidate_v2.patch` (replaces `account_deletion.candidate.patch`), NOT applied. Compiled and tested in a
  separate copy of the project (`/tmp`), never in the project itself:
  - `src/lib/accountDeletion.server.ts` (new): refuse while the user hosts a live/paused show; refuse while the user is the high
    bidder of an unsettled round; delete the sign-in user; only then purge the remaining records. A refused deletion removes nothing
    (today the purge runs first, so a refused deletion would already have removed roles, holds, restrictions).
  - `src/lib/account.functions.ts`: calls it. The purge list is byte-identical to today's (43 tables) — no retention change.
  - `src/lib/liveTermination.ts` / `.functions.ts`: decide what must be settled before a show closes. Seller with a running held
    round: refused before the video is cut ("wait N seconds"). Expired round: settle, then end. Staff emergency end of another
    member's show: video cut, running round closed early to the current high bidder, then end. Held round without a timer: show left
    open for staff review. Database refusal is reported as "retry in a moment".
- Not tested: the two handlers against a real database or in a browser (the database candidate is unapplied).

### What account deletion removes today (verified from code + live foreign keys)
1. Sets `live_streams.current_bidder_id` to empty for the user (the defect).
2. Deletes the user's rows from 43 tables: account_holds, balance_audit_log, beta_feedback, buyer_restrictions, buyer_risk_signals,
   cart_items, fraud_flags, giveaway_entries, hold_recoveries, legal_acceptances, live_bid_blocks, live_stream_presence,
   notifications, obs_profiles, offer_abuse_events, payout_locks, payout_requests, perf_metrics, policy_acceptances, post_comments,
   post_edits, post_reactions, push_subscriptions, scan_history, seller_offer_risk, seller_trust, shipping_adjustments,
   shop_name_history, show_bookmarks, stories, story_reactions, stream_cohost_tracks, stream_collab_participants,
   stream_mod_messages, support_tickets, tutorial_progress, user_combo_streaks, user_roles, user_suspensions, user_ui_prefs,
   username_history, vault_settings, webauthn_credentials. (Delete triggers exist on balance_audit_log and user_roles; whether they
   refuse these deletes was not tested. Errors are only logged.)
3. Deletes the sign-in user, which cascades to: profiles, stripe_accounts, buyer_payment_methods, credit_wallets,
   credit_transactions, reward_claims, card_scans, graded_cards, notification_preferences, personal_social_* (5 tables),
   arena_* (6 tables), stream_reactions, user_achievements, user_crate_state, user_progression, user_quest_progress, user_rewards,
   xp_events; then through the profile: listings (with listing_bids, listing_favorites, listing_boosts, listing_moderation_checks,
   offers), live_streams (with live_bids, chat_messages, auction_queue + prebids + queue_offers, live_stage_layouts,
   live_stream_credentials, stream_cohost_tracks, stream_promotions, stream_reactions), posts (+ post_reactions), vault_cards
   (+ graded_cards, price_reports), live_shipping_settings, social_content_reactions, stripe_test_accounts.
4. Kept but de-identified (reference emptied): platform_revenue buyer/seller, chat_messages author, beta_feedback.
5. Kept (no link to the account row): orders, receipts, disputes, payout ledger, audit logs.
6. A PB Bazaar order blocks deletion outright (bazaar_orders.buyer_id).

### Proposed retention approach (NOT implemented — needs approval)
- Never purge: payout_requests, payout_locks, account_holds, hold_recoveries, fraud_flags, buyer_restrictions, buyer_risk_signals,
  user_suspensions, offer_abuse_events, seller_offer_risk, live_bid_blocks, balance_audit_log, shipping_adjustments,
  legal_acceptances, policy_acceptances, username_history, shop_name_history, support_tickets, seller_trust.
- Keep purging personal / convenience data only (cart, notifications, push subscriptions, UI preferences, tutorial progress,
  passkeys, presence, bookmarks, stories and reactions, scan history, OBS profiles, roles).
- Replace hard deletion of sellers with closing the account: sign-in disabled and personal details removed, while shows, bid
  history, listings tied to orders, the payout account link and the credit ledger are kept for the legal retention period.
- Refuse deletion while the account has unpaid or undelivered orders, an open dispute, a pending payout or an active hold.

## 3. Scheduled jobs

The scheduler's own tables are still refused to read-only access. The executed statements were recovered from the database's
statement statistics (since Nov 11) and the published app's request log (last hour) instead.

| Job | Evidence | Stored command / target |
|---|---|---|
| sweep-stuck-auctions | 31,870 runs recorded (one per minute) | `SELECT public.sweep_stuck_auctions()` — VERIFIED |
| platform-reconciliation-5min | 6,374 runs; audit entry at 17:55 UTC today | `SELECT public.run_platform_reconciliation()` — VERIFIED |
| enforce-late-shipments-hourly | 531 runs | `SELECT public.enforce_late_shipments()` — VERIFIED (payout holds, late flags) |
| purge_stale_stream_presence / purge_stale_cohost_tracks | 31,870 / 15,935 runs | raw DELETEs on presence / co-host tracks only — VERIFIED |
| purge_old_notifications, refresh-shipping-analytics-nightly, reevaluate-trusted-sellers-daily | 22 / 22 / 4 runs | one routine call each — VERIFIED, no effect on shows, orders or payouts |
| expire-offers-every-5min | request log | POST `/api/public/hooks/expire-offers` — target VERIFIED; **8 of 9 calls answered 401 (rejected)** |
| shipping-reminders-hourly | request log | POST `/api/public/hooks/shipping-reminders` — target VERIFIED; **answered 401** |
| auction-ending-alerts, bazaar-cj-scan | schedule list + request log | VERIFIED |
| **sweep-inactive-streams** | **no successful run recorded since Nov 11; 0 of 90 shows carry an auto-end reason** | **UNVERIFIED** — expected `SELECT public.sweep_inactive_streams()` (repository migration) |
| fraud-sweep-6h, financial-reconciliation-nightly, stripe-reconciliation-nightly | outside the one-hour log window | target UNVERIFIED (handlers with those names exist; none writes live shows) |
| Remaining jobs (hype post, price sync, vault revalue, show reminders, Shopify sync) | — | not investigated (unrelated to shows, settlement, orders, payouts) |

No verified job command writes `live_streams` directly; they reach shows only through the routines in section 1.

## 4. Tests run this pass (throwaway PostgreSQL 17.12 in a temp folder; connection variables unset; unix socket)

`bash scripts/tests/live-auction-security/run_close_guard_tests.sh` -> exit 0, TOTAL FAILURES 0 (`close_guard_test_results.txt`)
- reproduce without v1.2: 9/9 (defect shown); with v1.2: 43/43, repeated 43/43, after rollback + re-apply 43/43
- regression with v1.2: settlement fixes 128/128, seller deletion 20/20, Guard V2 218/218
- rollback: gap returns 9/9, settlement fixes 128/128
- first run had 7 failures caused by the new test file's own setup (it did not restore the show after the defect run, and assumed
  staff can write another seller's show from a browser); the test file was corrected, the SQL was not changed.

App candidate, in a separate copy with the patch applied: typecheck exit 0; new tests 12/12; whole app suite 1,345 passed,
9 skipped (five files needed the review folder linked into the copy and were re-run: 113/113).

## 5. Unresolved
1. `sweep-inactive-streams` stored command and why it records no successful run.
2. Why `expire-offers` and `shipping-reminders` are rejected (401); both currently do nothing.
3. Targets of fraud-sweep and the two nightly reconciliations.
4. The app candidate has not been exercised end to end.
5. `anon` and `authenticated` hold TRUNCATE and DELETE privileges on live_streams and live_bids (not reachable through the app's
   data interface; v1.2 guards TRUNCATE of shows only).
6. The fixture still omits most live order triggers.

## 6. Decisions needed
1. Apply the database candidates (Guard V2 -> fixes v1 -> v1.1 -> v1.2) to the shared database?
2. Apply `app_candidate_v2.patch` afterwards?
3. Staff emergency end with a running auction: award to the current high bidder (candidate) or void the round with an audit record?
4. Retention approach in section 2.
5. Refuse account deletion for sellers with unpaid/undelivered orders, disputes or pending payouts?
6. Repair the rejected scheduled calls (a settings change) and allow one more attempt to read the scheduler's job table?
7. Remove TRUNCATE (and review DELETE) privileges of browser roles on shows and bids (a permission change)?
