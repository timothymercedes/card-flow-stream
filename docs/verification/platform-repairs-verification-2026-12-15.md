# Platform repairs — consolidated verification (Dec 15 2026, Team Testing only)

Environment: PullBid Live — Team Testing (isolated backend, Stripe sandbox). Nothing was published to pullbidlive.com and no production payment setting was touched. Testers kept: `stage1_test_seller`, `stage1-buyer-7ea5ac1b`. Temporary listing kept for further testing: "TEMP verification listing (test only)" (`c6037847-…9001`) — remove when testing ends.

Verification levels: **Browser** = real pages driven with two signed-in test accounts and a signed-out visitor; **Data** = read or call against the Team Testing database as a real account; **Code** = read in source; **Not verified** = stated plainly.

## 1. Publication
Published commit `3858b98` equals the saved version at 13:33 UTC (publish settings report: no unpublished changes). Work after that time (security fixes, Trending decision, appearance fixes, Trending/Saved seller identity) is recorded under "Release" at the end.

## 2. Colours, backgrounds, gradients, Light/Dark/Auto — whole platform
Method: 40 pages (Home, Marketplace, a listing, Live, PB Hub, Bazaar, Community, Vault, Messages, Notifications, Cart, Orders, Saved, Settings, Profile, Appearance, Reels, Discover, Trending, Sell, Seller Hub, My listings, a storefront, a personal profile, Support, Rewards, Arena, Trades, Collection, Wishlist, Offers, Disputes, Pickup, Stories, Upcoming, Communities, Activity, Terms, Tutorials, Quests) × 9 looks × desktop 1280 and phone 390. Every visible text was measured against its background after colour changes finished; page width overflow was checked.

| Look | Desktop | Phone |
|---|---|---|
| Aurora gradient + pink | 0 unreadable texts, no overflow | 0, none |
| Burgundy + red, soft glow | 0 | 0 |
| Charcoal + ice, glow off | 0 | 0 |
| Custom HEX background + custom HEX accent | 0 | 0 |
| Midnight blue + blue, strong glow | 0 | 0 |
| Forest + orange | 0 | 0 |
| Royal gradient + purple | 0 | 0 |
| Light: white + gold | 26 found → corrected (below) | 26 → corrected |
| Light: cream + emerald | 26 found → corrected | 26 → corrected |

- One page per run failed to load during the platform's backend maintenance (desktop: Arena; phone: PB Hub); 39 of 40 measured per viewport.
- Light-theme defects found and corrected: the Marketplace hero (a black stage) inherited dark text; pale amber/emerald status tints were too faint on white. **The corrections were not re-measured** because the backend became unreachable (maintenance, HTTP 522) at 14:45 UTC — re-run pending.
- Auto mode: follows the device setting (unit test) and was seen applied from a real account's saved "Auto" choice on a second device.
- A first measurement run produced false readings because it sampled while colours were still fading; it was discarded and re-run (recorded in the credit audit as avoidable).

## 3. Personal appearance does not override Store and Profile designs
A published storefront and a published personal profile were opened under four viewer looks (default, light cream + emerald, aurora + pink + strong glow, custom HEX + glow off), desktop and phone: 16 comparisons of the design's own background, text, card, accent, border, gold, shadows and glow values. **All unchanged.** (One desktop reading differed only because the store's background photo finished loading between two samples.) A rule now stops a visitor's colours at the edge of any published Store or Profile design.

## 4. Seller identity on listing displays (temporary approved listing)
| Display | Member, desktop | Signed-out, phone |
|---|---|---|
| Marketplace browse grid | seller shown, @username → profile, store name → store | same |
| Homepage Marketplace row | shown | row is not part of the signed-out homepage |
| Department page | shown | shown |
| Listing page | shown | shown |
| Click @username / store name | opens personal profile / storefront | — |
| Trending | header now uses the same seller badge (was: @username opened the store). **Not seen with data** — no running promotion in Team Testing |
| Saved | seller badge added to saved listing cards. **Not seen with data** — backend unreachable before the re-check |
| Discover / Recommended | use the same shared card (Code); listing not featured there in Team Testing |
The tester has no profile picture or store logo, so cards showed the initial; picture display on cards is covered by the shared picture component, not separately seen.

## 5. Profile picture synchronization
- **Structure (Data):** the database holds a member's picture in `profiles` plus exactly six copies (stories, live presence, co-host tiles, collaboration participants, pending live "KO" requests, pending join requests). All six are now updated automatically when the picture changes (the last two added today, migration 0088). Every other screen reads the single current picture.
- **Browser (earlier today):** top bar updates without reload; another member sees the new picture in Messages.
- **Not verified in a browser:** Stories, Reels, Community posts, comments, reactions, live chat and notifications — Team Testing has no stories, reels, community posts or live shows by the testers, and the follow-up run was stopped by the backend outage.

## 6. Group messages between accounts (Browser, two accounts)
G1 live delivery raises the other member's unread counter · G2 quoted reply arrives live · G3 photo attachment loads for the other member · G4 sign out · G5 after signing back in: group unread 1, all messages, the reply and the photo still present. Earlier today: 10 checks on tabs, bubble, per-member unread, read clearing, search.

## 7. Security
- Quick scan: no issues. Full scan of `3858b98` (13:46 UTC): 2 critical, 2 warnings.

| Finding | Decision | Retest |
|---|---|---|
| A recipient could edit a message request (sender, name, wording) and accept it, creating a message "from" someone else; a sender could accept their own request | **Fixed** — migration 0088 | 9 refused attempts + 1 genuine acceptance, single first message, real username (two real accounts) |
| Staff could approve evidence they uploaded | **Fixed** — refused on the server | unit test |
| Trending revealed who is suspended | **Fixed per Owner decision** — Trending counts all public bids and reads no suspension record | unit test |
| Signed-out visitors can open public pages without a beta invite | **Open — Owner decision.** By design the public pages are open and member data is protected in the database; closing it would put the whole site behind the invite screen | — |
A fresh full scan of the corrected revision has not been run (Owner's standing instruction: no repeated agent-triggered full scans).

## 8. The 14-section request
| § | Requirement | Team Testing | Needs production database |
|---|---|---|---|
| 1 | Platform-wide repair standard | followed | — |
| 2 | Store/Profile customization saved, Draft/Preview/Publish | done, browser-verified | confirm existing production designs after port |
| 3 | Backgrounds and live preview | done, browser-verified | previously uploaded production backgrounds |
| 4 | Profile picture sync | done; partly browser-verified (§5) | one-time backfill of existing rows |
| 5 | Message request acceptance + missing conversations | acceptance done and hardened | **recover @MeekM ↔ @TheOnePieceShop and others** |
| 6 | Unified inbox | done, browser-verified | existing groups/memberships untouched |
| 7 | Group messaging | done, browser-verified with 2 accounts (blocking/moderation not re-run) | — |
| 8 | Chats/Requests counters | done, browser-verified | — |
| 9 | Floating bubble | done, browser-verified | — |
| 10 | Marketplace seller identity | done (§4) | — |
| 11 | Notification management | done, browser-verified | — |
| 12 | Acceptance testing | this document; native app builds not tested | — |
| 13 | Production hotfix | **not done — cannot be done from this project** | yes |
| 14 | Credit audit | updated | — |

## Release
Record of the commit published after this document, and the outstanding re-checks, is appended to the credit audit.

## Addendum — 15:26–15:50 UTC: backend recovery, tester isolation, open access

**Backend.** Reachable again at 15:26 UTC after the Owner raised the instance size; no restart was performed. Health: database up, 0 restarts since boot, memory 29%, disk 19%, 18/90 connections. Counts read after recovery: 89 applied migrations, 3 accounts, 3 profiles, 8 orders, 5 listings, 2 direct messages, 324 notifications, 21 stored files. No full export was made by the agent (only the Owner can start one: More → Database → Manage → Settings → Export data).

**Shipping test PB-001002.** Read-only check: paid Dec 13 17:02, label present (bought Dec 14 02:42, no label refund), shipped Dec 14 14:15, status `shipped` / `in_transit`, tracking 9300120845500133283573, no refund, not delivered, payout eligibility not set, payout not held. Seven timeline events, newest "DEPART POST OFFICE, Buffalo, NY" Dec 14 23:35; five carrier notices all processed once, none waiting; one buyer and one seller notice per scan. The five-minute tracking job is active and its endpoint refuses callers without the secret. No event newer than Dec 14 23:35 exists yet; whether the carrier has newer scans was not checked independently. **Not complete.**

**Tester isolation (migration 0089).** Checked over the data API: signed-out visitor — test listing, seller's listings, Marketplace search, profile by username (both forms), seller cards, profiles by id, people search, trending sellers, seller statistics, store design, posts, shows: all empty; tester list unreadable (401). Tester (seller, buyer): all visible. Regular signed-in member (test buyer taken off the list for the check, then restored): all empty; follow and message request refused ("This account is not available."); own existing order still readable. Browser (desktop + phone): visitor Marketplace without the test listing, direct listing link shows "Listing unavailable", `/@stage1_test_seller` shows "This profile isn't available to you."; tester opens the listing and sees tester status in Settings. Not checked: the storefront page after it finished loading, staff view, bids/orders/offers/trades refusals (same guard, not exercised), statistics-by-id functions `get_follow_counts`, `get_profile_badges`, `get_seller_badges`, `get_buyer_public_badges`, `get_seller_response_badges`, `store_layout_rating`, `vault_heart_summary` (still answer for a known account id; they return counts/badges only).

**Open access.** Admission setting switched off at 15:42 UTC; `/api/public/beta-status` answers yes to a signed-out caller; no "Private Beta" screen or checking cover for visitor or tester. Sign-up is enabled with email confirmation required; Google is enabled; Apple cannot be enabled here (no managed Apple credentials for this project). Not performed: a real registration with inbox verification and a password recovery, because that needs a real inbox.

**Light theme.** Re-measured both light looks on 40 pages, desktop and phone: 26 → 1 unreadable text each (the "Active" badge on My Listings); that colour was then corrected and is not re-measured.
