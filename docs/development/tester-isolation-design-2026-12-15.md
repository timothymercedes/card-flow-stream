# Tester isolation and regular website access — design and inventory (Dec 15 2026, 15:20 UTC)

Status: **design only. Nothing here is built or applied.** The backend's database has been unreachable since about 14:45 UTC, so no database change could be made or tested.

## Owner's order of work
1. Tester isolation. 2. Remove the mandatory Private Beta screen in Team Testing. 3. Carry both into Live Bid Connect at the merge.

## What exists today
- Private Beta admission: `BetaGate` screen, `/api/public/beta-status`, `/api/public/beta-verify`, `beta_runtime_config.enabled`, `beta_account_grants`, `security_beta_actor_allowed()` (restrictive rules on the ten messaging tables, `accept_message_request`, signed-in server actions in `securityAccount.server.ts`, `/api/message-media`).
- One server-side setting (`beta_runtime_config.enabled = false`) already admits every active signed-in member in all of those places at once. Removing the screen therefore needs no rewrite of the rules; invitations and grants stay available for the testing program.
- No tester designation exists. `TEAM_TEST_ACCOUNTS` (two pinned ids) and `live_test_accounts` serve other purposes (password reset, controlled real-money tests).
- Sign-in is PullBid Live's own (email/password, passkey, Google, Apple). The app has no "Sign in with Lovable" button and the published address is public (checked: 200 without any sign-in). The Lovable sign-in and project permission screen appear on the **preview** address (`id-preview--…`, answers 401 to a signed-out request), which is a development link for project collaborators and cannot be made public; visitors use the published address.

## Inventory (from migration files and source)
- 181 privileged database functions read listings, profiles, posts, stories, shows, store designs, reviews, Vault cards or Bazaar products. Most are actions or staff tools; the visitor-facing projections that must apply the tester rule include `search_marketplace`, `search_public_profiles`, `public_seller_cards`, `public_profile_by_username`, `public_profiles_by_ids`, `public_listing_boosts`, `public_listing_presentation`, `get_public_recently_sold_v2`, `list_public_upcoming_queue`, `following_stores_cards/feed/list`, `community_activity_current`, `community_listing_public`, `pickup_listing_public`, `store_appearance_public`, `get_seller_stats`, `get_seller_recent_reviews`, `get_buyer_public_badges`, `social_post_visible`, `story_highlight_has_visible_item`, `pb_hub_post_visible`.
- 154 source files read those tables through the member's own session (covered by table rules below).
- About 20 server files read them with the service credential (Trending, discovery, personal-profile projection, Bazaar projections, media authorization) and need the shared server check.

## Proposed design
1. `tester_accounts(user_id, added_by, added_at, note)` — service-only; managed by Owner/Admin from the administration portal. All current Team Testing accounts are entered as testers when it is created.
2. `is_tester(uuid)` and `viewer_sees_testers()` (viewer is a tester or staff) — privileged, read-only, answer yes/no only.
3. Restrictive read rules on content tables (listings, profiles' public projections, posts, stories, reels, shows, reviews, store designs, Vault cards, follows): a row owned by a tester is readable only when `viewer_sees_testers()`. Restrictive rules stack on top of every existing rule, so nothing existing is loosened.
4. The visitor-facing projections listed above gain the same condition; one shared server helper applies it to service-credential reads.
5. Interactions: a regular member cannot message, follow, bid on or buy from a tester (same condition in the request/order entry functions), so simulated transactions never involve genuine members.
6. Testing tools (test shipping, seller preview, sandbox checkout pages) require tester or staff.
7. Emails: sign-up verification and password recovery go to any registrant through the sign-in email service; app-generated order/test notices keep the existing Owner-inbox allow-list.
8. Then set the admission setting off, replace the Private Beta screen with an optional "Join the testing program" entry that takes an invitation code and adds the account to `tester_accounts`.

## Verification plan
Signed-out, regular member, tester, staff — desktop and phone: Marketplace, search, Trending, Discover, storefront, profile, feed, stories, shows, reviews, direct links to a tester's listing/profile (must answer "not found"), messaging attempt, registration, email verification, sign-in, password recovery, Google and Apple, dashboards. Payments stay sandbox; payouts and supplier ordering stay off.

## Risks
- A missed projection leaks test content; the list above must be re-derived from the live database (effective definitions), not only from migration files.
- Extra condition on hot reads (Marketplace search): `tester_accounts` is tiny and indexed by primary key.
