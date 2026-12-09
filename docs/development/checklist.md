# PullBid Live — authoritative development checklist

The original [Phase 2 work order](phase-2-master.md) and [clarifications](phase-2-clarifications.md) control scope; this checklist does not replace them. Owner confirmed Dec 8, 20:12 UTC: proceed without routine confirmations; request approved branding artwork at requirement 20, without delaying other work.

## Owner corrections — Dec 8, 20:48 UTC
A progress summary misstated requirements 3, 7, 12, 16, 18 and 19. The rows below were reconciled line by line against the master document and clarifications, which stay authoritative. Summaries to the owner must quote the documents' own lists, never a shortened interpretation.
Do not stop between requirements to ask which approved one is next: security package preserved for separate approval, then all remaining Phase 1 (starting with counteroffer workflows and Vault offer checkout), then all 20 Phase 2 automatically, freeze, audit, QA, documentation. Pause only for assets, unresolved material business decisions, significant technical blockers or separate production approvals.

## Status definitions
Not Started; In Progress; Partially Implemented; Implemented but Untested; Tested in Isolation; Ready for Production Approval; Deployed and Verified.
“Tested in Isolation” is not full end-to-end completion. No live release is authorised.
Owner wording (Dec 8 23:16 UTC) used in every row from now on: **Visually implemented** = the page and its layout can be seen in Preview; **Functionally implemented** = its actions really work in Preview; **Partially implemented** = some approved parts are still missing; **Fully verified** = every approved part works and was tested signed in, in isolation where records change, and on the native apps. Nothing in Phase 2 is Fully verified yet.

## Approved order and gates
1. Emergency security (11 parts) — In Progress. Eleven-part rehearsal 400/400; application suite 2,141 passed, 9 skipped. Break Wheel frontend connected; signed-in end-to-end verification needs a private isolated app/backend. Secure feature-disable proven; separate production approval required.
2. Finish Phase 1 (17 requirements) without restarting completed work.
3. Finish Phase 2 (20 requirements).
4. Major feature freeze after all 37 requirements are implemented.
5. Comprehensive security/fraud audit — Not Started; after development, with security built into every feature meanwhile.
6. Full functional/financial/performance/cross-device QA — Not Started. Nine payment tests require a private isolated payment backend; no customer transactions.
7. Documentation, native readiness, production approval packages — Not Started; separate approvals before publication, live migrations, payment activation or store releases.

## Phase 1 — carried forward, not reset
| # | Requirement | Current status / remaining evidence |
|---|---|---|
|1|Buyer-selected shipping|Partially Implemented — address validation and carrier verification remain|
|2|Combined selling methods and holds|Tested in Isolation — live approval and end-to-end proof remain|
|3|Clickable cart products|Partially Implemented — existing work preserved; final end-to-end QA remains|
|4|Public Vault discovery|Partially Implemented — existing work preserved; Phase 2 placement changes|
|5|Vault financial privacy|Tested in Isolation — privacy candidates unapplied; all-merchandise trade parity remains|
|6|Individual/whole-Vault offers|Implemented but Untested — offer, answer, counter, withdraw screens; payment built Dec 8 21:08 UTC (one server-created order at exactly the agreed amount, rule-based shipping, cart entry, checkout check, buyer cancel, timed release); unit-tested with stand-ins and database rules rehearsed, but no real signed-in offer → payment → sold run yet (isolated environment requested Dec 8)|
|7|Profile Vault tab|Partially Implemented — existing work preserved; final privacy/QA proof remains|
|8|Vault hearts/notices|Tested in Isolation — UI and release verification remain|
|9|Seller-paid processing|Partially Implemented — actual provider-fee reconciliation/legal review remain|
|10|Live Smart Checkout|Partially Implemented — payment integration and provider eligibility proof remain|
|11|Protection Reserve|Tested in Isolation — activation requires separate approval|
|12|Owner reserve dashboard|Implemented but Untested — owner-authenticated workflow remains|
|13|Bulk Vault offer controls|Implemented but Untested — saving and privacy tests remain|
|14|Seller Hub Offers & Sales|Implemented but Untested — seller Counter, buyer accept/decline at the shown price, countdowns, offer history and item-page notice built (Dec 8, 21:00 UTC); pages verified loading signed-in; the counter step itself is unapplied, so a real counter round-trip needs the private backend|
|15|Cancel then separately repost|Partially Implemented — atomic rules/workflows remain|
|16|Recently Sold|Tested in Isolation — release/UI end-to-end verification remain|
|17|Trending|Partially Implemented — existing work preserved; complete filtering/manipulation testing remains|

## Phase 2 — all original requirements retained
|#|Requirement|Status|
|---|---|---|
|1|Entire existing homepage display to Marketplace|Implemented but Untested — whole hero (wordmark, headline, text, both merchandise graphics, search, five shortcuts, Watch Live / Browse Market / Sign Up, six divisions, Explore PullBid Live, ten tiles, slogan, Live Now / collector / listing figures, streak) now replaces the Marketplace introduction, search bar and category strips in Preview; filters, department choice, saved searches, saved items, How It Works, selling and listings kept below it. Opened signed in on desktop and phone widths. Remaining: Smart Search and Autocomplete in the hero search (requirement 5), native iOS/Android check, owner review|
|2|Navigation / grouped More menu|Partially Implemented — phone bottom bar is Home, Live, Market, Community, Chat, More with unread chat count; Vault and Profile moved into More; More grouped (Personal Access, Collect & Trade, Shopping, Selling & Activity, Community, Account & Support); floating chat button removed on phones; floating help button moved into More on phones; profile picture stays in the top header. Dedicated Bids & Offers page: open Marketplace auction bids with status (highest bid, outbid, ended below the reserve, won, not sold, did not win, sold another way, no longer listed), countdown and item link, plus offers sent and received with countdowns — status rules tested, page opened signed in on desktop and phone widths (Dec 8 21:55); NOT yet shown with real bids (the test account has none). Live Auction bids added Dec 8 22:05 in their own "Live Auctions" list with a Live Auction label (Marketplace rows carry a Marketplace auction label): the round running now in each live show the member bid in, own highest bid, current bid, highest/outbid, countdown and a link to the show — rules tested, page opened signed in; NOT yet shown with real live bids. Buyer & Seller Protection page now states the approved protections that are in force (Important Notice, payments and refunds, fair results, seller payment steps and release timing, full appeal policy); approved protections not yet switched on are tracked in protection-policy-register.md and are added when each goes live. Pinned Favorites page (pin up to 8 More destinations; pins show at the top of More) added and tried signed in on a phone-sized screen — saved on the device only. Every More entry has its own destination (tested). Remaining: Your Activity (requirement 16), Universal Saved Center (requirement 12), centralized Settings & Privacy (requirement 14), Bids & Offers with real Marketplace and live bids in the isolated draft, account sync of pins, native iOS/Android verification|
|3|Default homepage — SUPERSEDED Dec 8 22:32 UTC (phase-2-clarifications-4.md): NINE sections in this exact default order, each with a visible title: Stories, Community, Trending Marketplace, Live Now, Marketplace (Recently Added), PB Hub, Recently Sold, Recommended For You, Public Vault. Reels has no Home section of its own (the Reels feature stays). Empty sections stay on Home with a compact empty state; nothing fabricated. Compact previews, sideways scrolling, View All on each; members reorder/hide; Restore Default Layout gives the nine|Partially Implemented — see "Owner instructions — Dec 8, 22:32 UTC" below|
|4|Account-synced Appearance & Layout|Fully developed and tested in isolation, awaiting deployment (Dec 8 23:40 UTC, candidate `member-account-sync` replaces the one named below; see the Dec 8 23:26 section) — earlier notes: Appearance & Layout page has Home section order, visibility and Restore Default Layout; phone bottom bar chooser (Home and More fixed; four shortcuts from Live, Market, Community, Chat, Vault, Profile, PB Trade, PB Hub, PB Bazaar; choosing one already on the bar swaps; Restore) and Pinned Favorites — tried signed in on a phone-sized screen Dec 8 21:54, all saved on the device only (temporary). Account synchronization: table candidate `release-candidates/account-layout-preferences` Tested in Isolation (25/25 checks, rollback and re-apply proven on a throwaway database, Dec 8) and listed in `release-candidates/phase-2-platform/APPROVAL_PACKAGE.md`; the app code that reads/saves the account copy is written but switched off and Untested until the table is approved. Computer top bar chooser (Home and More fixed; up to 6 of Live, Market, PB Hub, PB Bazaar, Community, Vault, Chat, in the member's order; a link switched off moves into More; Restore) and More menu group ordering (no group can be removed; Restore) added Dec 8 22:05 — rules tested and tried signed in at computer and phone widths, saved on the device only. Remaining: two-device sync check in the isolated draft, owner approval to apply the table, native verification|
|5|Distinct global/Marketplace smart search|Partially Implemented — one shared suggestion system with two scopes (Dec 8 22:05). Global Search (top bar): products with thumbnails and prices, stores and members, live shows, categories, brands; results on the search page. Marketplace Search (Marketplace hero): listings with thumbnails and prices, categories, brands, sellers; runs the Marketplace's own search. Both: real-time autocomplete, recent searches with individual deletion and Clear All (per scope, on the device), typo tolerance and spelling correction toward words on current listings and department names, relevance ranking (whole match, prefix, word prefix, contains, near miss). Suggestions come only from reads that already apply visibility rules. Rules tested; tried signed in: product suggestion with price, category suggestion, a misspelling corrected, recent search shown and removed, Marketplace category link. Remaining: genuine trending searches (needs a record of searches — database approval); typo tolerance inside the full-catalogue database search (needs a database change; today's correction only knows words on the newest listings); public Vault content and community content in Global Search; brand suggestions need listings that carry a brand (none in live data to show); confirming filters, sorting and position survive Back; signed-out check; account sync of recent searches; native verification|
|6|Privacy-revocable automatic Community activity|Not Started|
|7|Notification Center: All, Unread, Social, Orders, Live, Offers, Trades, Account; Vault activity notices; real-time unread counts, direct links, grouping, mark one/all read, clear eligible, push/email/in-app preferences, Quiet hours and Do Not Disturb, Requirement 11 alerts; essential notices always delivered|Partially Implemented (Dec 8 23:10 UTC) — dedicated `/notifications` page and bell link; All, Unread, Social, Orders, Live, Offers, Trades, Vault and Account tabs; exact real-time unread count, direct privacy-aware links, repetitive-reaction grouping with expandable entries, individual/group/all read controls, and clearing limited by the interface to read nonessential Social/Live notices. Existing push/email/in-app preferences and Quiet hours are embedded. Eight category/filter/group/clearing rule tests pass. Signed-in desktop/phone checks loaded real notices in Social, Orders, Offers and Vault with no page errors or document overflow. NOT yet exercised: mark-read, clear/delete, grouping with real duplicates or real-time arrival (existing records were not changed; the new test account was stopped by the beta invite screen). A separate Do Not Disturb switch, full Requirement 11 personalized-alert integration, native verification and delivery-side duplicate/alert audit remain. Essential notices were not made deletable by this UI|
|8|Existing chat upgrades, groups, licensed GIFs, multimedia|Not Started|
|9|Group Flex Live / three enforced audiences / consent|Not Started|
|10|Eight permission-checked universal Create options|Partially Implemented (Dec 8 23:25 UTC) — Visually implemented and, for seven options, Functionally implemented in Preview: gold **+ Create** in the computer top bar (dropdown) and a compact gold plus in the phone top bar (bottom sheet); no bottom tab, no floating button. Options, in the approved order: Create Post, Create Reel, Sell an Item, Add to Vault, Start Flex Live, Start Live Auction, Schedule a Show, Create Group Chat — each opens the existing creation flow (nothing duplicated); Sell an Item, Start Live Auction and Schedule a Show appear only for approved sellers and the pages keep their own checks; Flex Live and Live Auction stay separate; no trade option. Hidden on cart, checkout, live rooms, Reels, Stories, Flex Live and the live studio. Six rule tests pass; opened signed in as an approved seller on computer and phone widths (all eight listed, Create Post opened the Community composer, button absent on the cart). NOT complete: Create Group Chat is shown switched off until Group Messaging (requirement 8) exists; not checked as a non-seller in the browser (rule test only); signed-out visitors keep the older Sell button; Spanish wording; native iOS/Android verification|
|11|Platform-wide personalization and explicit exclusions|Not Started|
|12|Universal Saved Center under More: Marketplace, PB Hub (formerly PB Store), PB Bazaar, eligible Vault items, eligible PB Trade items, Community posts, Reels, upcoming live shows, saved searches, private custom collections; optional alerts (price reductions, restocks, trade availability, auction activity); Sold status; privacy controls; bookmarks separate from reactions; cross-device sync|Partially Implemented (Dec 8 23:10 UTC) — existing `/favorites` destination is now Saved Center under More, with All plus every required source tab. Existing account-synced Marketplace hearts, upcoming-show bookmarks/reminders and saved searches/new-listing alerts are reused rather than duplicated; unavailable and eligible sold/closed states use the shared availability rules and restricted content stays hidden. Private custom collections can be created, assigned and removed for those three sources, with account-specific device storage, validation, limits and reload persistence; five rule tests pass. Signed-in desktop/phone checks opened all supported sections with no page errors or document overflow; a temporary browser-local collection survived reload. PB Hub, PB Bazaar, Vault, PB Trade, Community and Reel saves are visibly labelled unavailable, never fake successes. NOT complete: those six save types, price/restock/trade/auction alerts, account sync for custom collections, populated saved-card visual verification, save/alert/delete actions in the isolated environment, and native verification. Existing show/search management pages and links remain available|
|13|Profile organization and privacy-preserving media|Not Started|
|14|Searchable Settings & Privacy center|Partially Implemented (Dec 8 23:25 UTC) — Visually implemented in Preview: `/settings` is now the Settings & Privacy Center with a search box and the five approved groups in order (Account; Experience; Shopping and Selling; Safety and Support; Account and Data Management) listing every approved entry. Existing settings were reorganised, not duplicated, and saved preferences are untouched; old links to a specific section still open it. Functionally implemented (reusing what existed): Personal information, Password and authentication (passkey), Account security (limits and appeals), Privacy, Appearance and Layout, Content and Interests, Notifications, Messaging preferences (read receipts/status), Language, Accessibility (larger text, high contrast, reduced motion, captions), Tutorials, Payment methods, Shipping addresses, Shopping preferences, Seller settings (sellers only), Buyer & Seller Protection, Policies and agreements (new list of all eight documents), Help and Support, Account deletion, and a new Blocked accounts list with Unblock. Shown as "Not available yet", never as working: Devices and active sessions, Remote sign-out, Unfamiliar login alerts, Flex Live preferences, Muted accounts, Privacy dashboard, Personal data requests, Account deactivation. Six rule tests pass; opened signed in on computer and phone widths (five groups, search narrowing, no-match note, Blocked accounts, Policies, an old section link). NOT complete: the eight unavailable entries (most need database or sign-in-service work and approval), GIF autoplay preference, Spanish wording for the new headings, Unblock not exercised (no record was changed), native verification. Staff and Owner controls are not listed here|
|15|Premium design, performance, mobile/accessibility|Not Started|
|16|Your Activity under More: Post, Reel, Listing and Vault entry drafts (no trade-offer drafts); recently viewed products/stores/eligible Vault items; recent searches; active carts; video continuation; saved and scheduled shows; autosave, interrupted-upload and after-close recovery, private storage, cross-device sync, individual/complete history deletion, tracking preferences; revalidate before resuming transactions|Not Started|
|17|Optional onboarding / permanently dismissed banner|Not Started|
|18|Rewards functional audit AND repair (not display only): Daily Crate, daily login recognition, XP, levels, lifetime XP, streaks, daily/weekly quests, achievements, badges, titles, frames, themes, leaderboards, seasonal events, reward wheels, distribution, redemption and equipping; document rules first; no changes to probabilities/thresholds/resets; digital non-cash; separate from staff time tracking|Not Started|
|19|PB Arena retirement after dependency review: navigation, More, public routes, direct links, APIs, backend entry points, search, homepage discovery, recommendations, notifications, automatic activity, active quests, challenges, scheduled jobs, sync tasks, background processes, promotional materials; archive history; keep earned XP/achievements/badges/cosmetics and shared functionality used by Vault, PB Trade and Rewards; no replacement game|Not Started|
|20|Official branding / native icons and configurations|Not Started — request owner artwork when this stage begins|

## Final acceptance checklist
- [ ] All role-based real workflows and direct unauthorized attempts tested
- [ ] Financial, shipping, race, retry and interrupted-network checks
- [ ] Nine skipped isolated payment tests resolved
- [ ] Desktop/mobile web, supported browsers, iOS/Android evidence
- [ ] Agreements/version acceptance, staff handbook, confidential Owner handbook
- [ ] Navigation/workflow/security/native-build documentation
- [ ] Secure record-preserving feature-disable and recovery evidence
- [ ] Native branding/build verification (approved artwork required at #20)
- [ ] Launch readiness and separate production approval packages

## Owner adjustment — Dec 8, 21:14 UTC

Independent Phase 2 features and visual upgrades are now built alongside the remaining Phase 1 work and isolated testing, prerequisites first where a real dependency exists. Priority: hero relocation, Marketplace reorganization, new navigation, Community-first homepage, overall experience. Pending payment tests and isolated database testing do not block unrelated improvements. The 37 requirements, business rules and security protections are unchanged. Feature freeze, security audit, final QA and launch preparation follow when both phases are complete. The official logo is requested at requirement 20. No publication or live database migration without separate approval.

Isolated verification draft: waiting on the owner's approval card for the Break Wheel server-draw step on its own test data (Dec 8, 21:20 UTC).

## Owner clarifications — Dec 8, 21:33 UTC (verbatim in phase-2-clarifications-2.md)

- Stories row above Community; default order Stories, Community, Trending, Live Now, Reels, Recently Sold, Recommended For You; Stories in Appearance & Layout. Still 37 requirements.
- Reel previews: real video thumbnails, clickable to the Reel viewer, profile picture, caption, engagement.
- Device-only layout storage is temporary. Outstanding for requirement 4: account-synchronized preferences, desktop navigation customization, mobile bottom navigation customization, More menu organization, Pinned Favorites, cross-device synchronization.
- Temporary destinations must not become permanent: Pinned Favorites, Your Activity, Buyer & Seller Protection, Bids & Offers, Universal Saved Center, Rewards & Achievements, centralized Settings & Privacy.
- Smart Search: keep Global Search and Marketplace Search distinct; no duplicate search bars, banners or category sections.
- Break Wheel testing approved only inside the isolated draft (test database, test accounts, test transactions, test-mode payments); never accept the draft. The draft's own approval card must still be answered by the owner.
- Native iOS and Android verification is required for every improvement; mobile browser checks do not count. Status so far for all Phase 2 work: NOT verified on native apps.
- Status words used in this checklist: Implemented, Partially Implemented, Untested, Tested in Isolation, Fully Verified.

## Owner instructions — Dec 8, 21:43 UTC

- Preserve the updated homepage layout, including the compact Stories row above Community. (Unchanged.)
- Verify actual Reel thumbnail rendering across supported browsers and native applications; provide a proper thumbnail fallback when video formats are unsupported. — Fallback built and seen in the test browser; real-frame rendering in Chrome/Safari/Firefox/native: NOT verified.
- Complete the Bids & Offers page with open auction bids, applicable bid statuses, offers sent and received, countdowns and relevant item links. — Implemented but Untested with real bids; live-show bids not listed.
- Buyer & Seller Protection page must eventually reflect the complete approved protection policies rather than duplicating the Important Notice. — Partially Implemented: in-force policies stated; register tracks the rest.
- Prepare and test the account-synchronized layout preferences table in isolation; include the migration in the appropriate production approval package. — Tested in Isolation; in the Phase 2 platform approval package; not applied.
- Verify homepage sections using eligible isolated test activity rather than fabricated live activity. — NOT done yet; belongs to the isolated verification draft, which is still waiting on the owner's Break Wheel approval card.
- Continue with Smart Search, navigation customization, Pinned Favorites, Your Activity, Saved Center, Settings & Privacy and all remaining requirements. — Navigation customization (phone bar) and Pinned Favorites built this round; Smart Search, Your Activity, Saved Center, Settings & Privacy, desktop navigation and More menu organization remain.
- Pending production approvals must not block unrelated development. No live database migrations, production publication or native application releases without separate approval.

## Owner instructions — Dec 8, 21:58 UTC (outstanding items that stay on this checklist until done)

- [ ] Include applicable Live Auction bids in the Bids & Offers page, clearly distinguishing them from Marketplace auctions. (Requirement 2) — Implemented but Untested with real live bids (Dec 8 22:05).
- [ ] Generate and store actual Reel video thumbnails so displaying thumbnails does not depend on the device's ability to play the original video format. Keep the stand-in picture as a fallback only. (Requirement 3) — Not Started; next step is to find whether a stored picture fits the existing media storage and permission check without a database change, otherwise it joins the approval package.
- [ ] Complete account synchronization for homepage layouts, navigation preferences and Pinned Favorites. (Requirement 4) — table Tested in Isolation and in the approval package; app code written, switched off and Untested; needs owner approval to apply.
- [ ] Complete desktop navigation customization and More menu ordering. (Requirement 4) — Implemented on the device (Dec 8 22:05), tried in the test browser; account sync and native verification remain.
- [ ] Preserve the compact Stories row above Community. (Standing rule)
- [ ] Keep the Buyer & Seller Protection page accurate to currently active policies and update it as approved protections are activated. (Standing rule; register: protection-policy-register.md)
- [ ] Proceed with Smart Search & Autocomplete (5), Your Activity (16), Universal Saved Center (12), Settings & Privacy (14), and all remaining Phase 1 and Phase 2 requirements. — Smart Search Partially Implemented (Dec 8 22:05); the others Not Started.
- Continue implementing independent features while isolated testing and production approval packages are pending. Request the official logo at Requirement #20. No routine progress confirmations.
- No production publication, live database migrations, real customer charges or native application releases without separate approval.

## Owner instructions — Dec 8, 22:10 UTC (verbatim in phase-2-clarifications-3.md)

Status words: Implemented but Untested / Partially Implemented / Tested in isolation / Fully Verified. Nothing below is Fully Verified.

**1. Marketplace listing availability (platform-wide, not Dark Dugtrio alone)**
- Cause found: a listing closed by an accepted offer, trade or auction keeps its status "active"; closing is recorded separately, and the public search did not look at it. Every such listing was affected, in Marketplace, Global Search, Marketplace Search, Discover, department pages and the rows built on the same search. Seller's My Listings also counted such listings as active.
- Buying was never possible: existing database rules refuse orders, offers and bids on a closed listing (re-proven in the rehearsal).
- [x] One shared availability rule (available / sale pending / sold / cancelled / expired / unavailable) — `src/lib/listingAvailability.ts`, tested.
- Surface by surface:
  - Marketplace, Global Search, Marketplace Search, Discover, recommendation rows — every result rechecked against fresh availability. Partially Implemented: checked signed in at computer width in Preview (closed listing gone from suggestions and results); permanent database correction Tested in isolation (37/37), awaiting approval.
  - Department pages — same recheck. Implemented but Untested on screen.
  - Homepage recommendations, Trending, Marketplace stats, More from this seller, storefront, PB Store — already left closed listings out (confirmed by reading each query); unchanged.
  - Saved Items — sold items stay as history with a SOLD badge (existing behaviour). Not changed; "sale pending" wording not yet shown there.
  - Shopping Cart and Checkout — existing sold check and server refusal confirmed by reading; not re-tested on screen this round.
  - Direct links — item page shows "Sale pending" (held for an accepted offer) or "Sold …", and no Buy Now / offer buttons. Checked in Preview on the real listing, read-only.
  - Seller Hub (My Listings) — closed listings now under a "Sold" filter with their status, no Edit/Delete/Repost on them. Implemented but Untested on screen.
  - Vault listings / Collection Books availability — closed listings no longer counted as available. Implemented but Untested on screen.
- [ ] Not done: "reserved" status on Saved Items; cached-page proof on a second device; native apps.
- Dark Dugtrio, its order history and financial records: not modified.
- Also corrected: the personal profile "has a store" check used a field that does not exist, so it never counted listings.

**3. Reel thumbnails**
- [x] New Reels: the preview picture (already made on the member's device and passed through the content check) is now stored beside the video and served under the same permission check as the video; the homepage shows it first, then tries the video's first frame, then the stand-in picture. Implemented but Untested end to end (publishing a real Reel was not done this round); engine tests pass.
- [ ] Reels published before today have no stored picture: they still depend on the first frame or the stand-in. A backfill is not built.
- [ ] Not verified on Safari, Firefox or the native apps.

**4. Account synchronization** — approval package entry 1 now names Home layout, phone bar, computer top bar, More menu order and Pinned Favorites. Device-only storage remains temporary. Not applied.

**Requirement 16 Your Activity — Partially Implemented**
- [x] Your Activity page under More (Selling & Activity): cart waiting for payment, Reel drafts on this device, recently viewed products (each rechecked for current availability), recently viewed stores, recent searches (Everywhere and Marketplace) with individual removal and Clear, complete history deletion, switch to stop keeping viewing history (also erases it). Private to the member, device only.
- [ ] Not built: recently viewed eligible Vault items; Post, Listing and Vault entry drafts; video continuation; saved and scheduled shows; cross-device sync (needs a database change); after-close recovery for drafts other than Reels.

**2. Smart Search** — all listed items stay open: genuine trending searches, catalogue-wide typo tolerance, brand suggestions, public Vault discovery, eligible Community content, privacy enforcement; accurate availability is now in place as above.

## Owner instructions — Dec 8, 22:32 UTC (verbatim in phase-2-clarifications-4.md) — supersede earlier homepage layout and PB Store naming

Priority change, not a reduction in scope: PB Hub rename, homepage, then all approved page layouts and navigation visible in Preview, then remaining backend integrations, remaining Phase 1 and Phase 2, feature freeze, security audit, QA, launch. All 37 requirements stay.

**A. PB Store is now PB Hub — Partially Implemented**
- [x] Every wording members and staff see in the website code: navigation (computer top bar, phone bar choices, More menu), Marketplace hero shortcut, signed-out introduction and Explore tiles, PB Hub page heading, page title and search-engine description, tours, Recently Sold filter, Trending labels, Protection page, Important Notice, Bazaar page, help assistant wording, checkout and delivery messages, staff product dialogs, admin revenue labels, launch campaign wording, all seven languages. Checked in Preview signed in at computer and phone widths: Home, Marketplace, PB Hub page, Appearance & Layout, More menu show no "PB Store".
- [x] Products, inventory, orders, permissions and history untouched. Internal names (the `pb_store` channel, file and function names) deliberately kept, as instructed, to avoid compatibility or data-loss risk.
- [x] Public address unchanged (`/shop`), so no bookmark, shared link or app deep link breaks and no redirect is needed.
- [ ] Not done: messages produced by the live database itself (for example the refusal text when a non-staff account tries to post a product) still say "PB Store"; changing them is a live database change and goes in the Phase 2 approval package. Already-sent notifications and emails keep their original wording (historical records).
- [ ] Not done: native app store listing text and artwork (waits for store release approval and Requirement #20 artwork); the saved master documents keep the owner's original wording on purpose.
- PB Hub stays fixed-price trading-card retail: Add to Cart and Buy Now only; the database rule refusing auctions, offers and trades there is unchanged.

**B. Nine-section homepage — Partially Implemented (tried signed in at computer and phone widths, Dec 8 22:42 UTC)**
- [x] Default order Stories, Community, Trending Marketplace, Live Now, Marketplace, PB Hub, Recently Sold, Recommended For You, Public Vault; every section has a visible title (Stories included) and View All; order rule tested.
- [x] Reels no longer a Home section; Reels appear inside Community and open in the Reels viewer; Reels page, creator and navigation unchanged.
- [x] Empty sections stay with the owner's wording (tested); nothing is fabricated. Exception kept on purpose: Recently Sold says "Verified completed sales are currently unavailable" while its database step is unapplied, because unavailable must never be shown as "no sales".
- [x] Compact rows: one line of cards, sideways swipe on phones with no visible scrollbar; no sideways page overflow at 390 or 1280 wide.
- [x] Trending Marketplace: Marketplace listings only; genuine engagement ranking plus the EXISTING listing-boost system; boosted items labelled "Promoted", at most two places, one per seller, rotating; no seller more than two cards; every card rechecked so sold, closed and expired drop out. Rules tested. No new fee, price or duration introduced.
- [x] Marketplace (Recently Added): newest by original publication date; an edit never moves a listing (tested); selling methods shown; all categories.
- [x] PB Hub row: published in-stock fixed-price products, View All to PB Hub.
- [x] Public Vault row: members with public items, profile picture, username, item previews, "Open to offers"/"Open to trades" markers, link to the member; new Public Vault Discovery page (`/vault/discover`) behind View All. Reads public items only; no values or costs.
- [x] Older saved layouts keep the member's order, lose Reels and gain the new sections in place (tested); Restore Default Layout gives the nine.
- [ ] Untested with real content: Trending Marketplace, Marketplace, PB Hub, Recommended and Public Vault rows had nothing eligible in Preview (the only unexpired listing is closed; no PB Hub product is published; no member has public Vault items), so their cards have not been seen on screen. Needs eligible test activity in the isolated environment.
- [ ] Not done: anti-manipulation beyond existing rules (cancel-and-repost to reappear as new is not yet blocked); Recently Sold database step unapplied; Recommended For You covers Marketplace listings only, not every division; Live Now large featured card not yet reduced to a compact row; account sync of the layout (approval package entry 1); native apps.
- [ ] Owner decision needed before any change to paid promotion: the existing boost prices and durations are used as they are; any new Trending-specific price, duration or placement rule needs separate approval.

**C. Page implementation pass (section 4) — Not Started beyond the above**
Pages that exist: Home, Marketplace, Community, Stories, Reels, Live, Flex Live, Chat, My Vault, Public Vault Discovery (new), PB Trade, PB Hub, PB Bazaar, Bids & Offers, Buyer & Seller Protection, Rewards, Appearance & Layout, Your Activity, Pinned Favorites, Member Profiles.
Pages with their first dedicated approved layout but incomplete functionality/testing: Notification Center and Universal Saved Center (see requirements 7 and 12). Pages still without their dedicated approved version: Settings & Privacy Center, Universal Create menu, Group Messaging, Rewards & Achievements repair view. Visual consistency review of every page (titles, empty states, spacing, phone layout) not yet done.

## Owner instructions — Dec 8, 22:47 UTC (verbatim in phase-2-clarifications-5.md)

Nothing below is Fully Verified.

1. **Homepage visual completion — Partially Implemented.** All nine sections viewed with representative SAMPLE content at computer (1280) and phone (390) widths on Dec 8 22:56 UTC: pictures, prices, usernames, live thumbnails with viewer counts, "Promoted" labels (two, among organic cards), View All on all nine, sideways swipe with no visible scrollbar, no page overflow. The sample content is development-only (`/?sample=home` in Preview; a published build never loads it), labelled on the page, saved nowhere and visible to no one else. [ ] Still owed: the same check with eligible activity in the isolated test environment (real cards, real links), Safari/Firefox, native apps. The homepage is NOT complete until then.
2. **Recommended For You — Partially Implemented.** Now draws from Marketplace, PB Hub, PB Bazaar, Public Vault, Live Auctions, Flex Live and Reels; interests first, divisions take turns, at most two per owner, items already in Trending left out; each source read under its own public and availability rules (ordering rules tested; real PB Bazaar products seen in Preview). [ ] Not done: excluded topics (the rule supports them and is tested, but no member setting exists yet — requirement 11); Community posts other than Reels; Reel pictures in this row; personalization from activity.
3. **Live Now — Implemented but Untested with real streams.** Large featured card replaced by compact previews in one sideways row (Live Auction / Flex Live label, title, host, viewers, current bid); Live pages unchanged. Seen with sample streams only; no show was live.
4. **Recently Added cancel-and-repost — Partially Implemented.** Investigation in `recently-added-repost-investigation.md`. Built and tested: identical listings from one seller on sale together show once at the earliest date; rule for keeping the first publication date after an unsold cancellation (restock after a sale, different product, other seller, old cancellation all count as new). [ ] The rule cannot act on cancelled history yet: shoppers cannot read cancelled listings, so it needs a database step (first-published date). Not prepared, not applied; listed in the approval package. Owner decision owed with the candidate: look-back period (30 days proposed) and whether a new photo alone makes a new product.
5. **Recently Sold — kept visible.** Shows "Recently Sold is temporarily unavailable. Verified sales will appear here once it is switched on." until the approved database step is applied; no sales fabricated.
6. **Loading experience — Implemented but Untested on a real phone.** The blank dark screen during the beta access check is now a branded screen (official logo, progress bar, "Opening PullBid Live…"). It stays fully opaque and the check itself is unchanged: no bypass, no weakening.
7. **PB Hub leftovers — open:** database-generated wording; native application branding; app store descriptions; artwork (Requirement #20). URLs, inventory, orders, integrations preserved.
8. **Pages — updated Dec 8 23:10 UTC:** Universal Saved Center and Notification Center are now Partially Implemented (requirements 12 and 7 above); Settings & Privacy Center, Universal Create menu, Group Messaging, remaining Your Activity items, Member Profile and Appearance & Layout improvements, and the visual consistency pass over every page remain. **Owner colour decision Dec 8 22:59 UTC:** keep the existing green for buttons and prices; gold remains an accent only (including story rings and Promoted labels) until the owner decides otherwise.


## Owner instructions — Dec 8, 23:16 UTC
- Device-only Saved Center collections are acceptable temporarily for Preview only; they are NOT the final approved implementation. The Universal Saved Center must support account-based synchronization across the website, iOS and Android applications.
- The Notification Center must support synchronized read/unread statuses, notification preferences and all previously approved notification categories.
- Requirements 7 and 12 stay Partially Implemented until their remaining integrations are completed and verified.
- Priority: Settings & Privacy Center; Universal Create menu; Group Messaging; Your Activity; Member Profile improvements; Appearance & Layout; all remaining approved page implementations; platform-wide visual consistency using the approved premium black-and-gold design with green transactional actions.
- No routine confirmations; pending database approvals must not delay unrelated frontend improvements.
- Status must distinguish visually implemented, functionally implemented, partially implemented and fully verified (definitions at the top).
- No production publication or live database migrations without separate approval.

Progress against this instruction (Dec 8 23:25 UTC): Settings & Privacy Center and Universal Create menu built (rows 14 and 10). Still to do, in this order: Group Messaging (needs new database tables — design and isolated candidate first, screens shown switched off until approved), Your Activity remainder, Member Profile improvements, Appearance & Layout remainder, remaining pages, then the black-and-gold consistency pass with green transactional actions.


## Owner correction — Dec 8, 23:26 UTC (verbatim in phase-2-clarifications-6.md): full implementation required

A visually implemented page is not a completed feature. Every approved feature needs frontend, backend, database, working buttons, account sync, security, privacy, error handling, seven languages, desktop/mobile/native compatibility and verification. Finish started features first; replace device-only storage; complete what sits behind disabled options. Database changes for approved features are developed and tested in isolation without asking again, then grouped into approval packages. "Fully developed and tested in isolation, awaiting deployment" and "partially developed" are different and must be reported separately. No routine confirmations. No publication, live migrations, real charges or store releases without separate approval.

### Done under this correction (Dec 8 23:40 UTC)
- Account saving for Home layout, phone bar, computer top bar, More order, Pinned Favorites, private Saved Center collections, recent searches (both search boxes) and Your Activity history: **Fully developed and tested in isolation, awaiting deployment.** One candidate (`release-candidates/member-account-sync`, approval package entry 1, replacing the earlier layout-only candidate). The app code is live in Preview and needs no switch: it uses the account when the table exists and the device until then, and each screen states which is true. Evidence: 34/34 database checks; the app's own saving code through a real data API on a throwaway database 47/47 (before approval, applied, closed by recovery, reopened); two-device behaviour tested (new device receives the account copy; earlier device-only choices upload once; a change reaches the second device; nothing sent before approval); existing permissions unchanged; recovery keeps every record. The first run of these tests found and fixed two real faults (a refused row reported as "not switched on"; a second device missing a change).
- Still owed for the same items: two real browsers and the iOS/Android apps on one account after the table is applied.
- Private bookmarks for PB Hub, PB Bazaar, Vault, PB Trade, Community posts and Reels: storage and rules tested in isolation in the same candidate; the Save buttons and Saved Center lists are **not built** — requirement 12 stays Partially implemented.

### Exact status of all 37 requirements (Dec 8 23:40 UTC)
Effort left: S = under one work session, M = one to two, L = three or more. "Awaiting approval" names the package the owner must approve before it can go live. **Fully implemented and verified: none of the 37 yet** (nothing has been through signed-in end-to-end, native and release verification).

| # | Requirement | Category | Outstanding dependencies | Effort left |
|---|---|---|---|---|
| P1-1 | Buyer-selected shipping | Partially implemented | Address validation, carrier verification | M |
| P1-2 | Combined selling methods and holds | Database tested in isolation, awaiting approval (master-platform); screens not proven end to end | Owner approval; isolated signed-in run | S |
| P1-3 | Clickable cart products | Partially implemented (built; final check owed) | End-to-end check | S |
| P1-4 | Public Vault discovery | Partially implemented | Search inclusion, filters, real public items to verify | M |
| P1-5 | Vault financial privacy | Database tested in isolation, awaiting approval (master-platform) | Owner approval; trade parity for all merchandise | M |
| P1-6 | Individual / whole-Vault offers | Developed; database tested in isolation, awaiting approval; no signed-in offer-to-payment run yet | Owner approval; isolated payment run | M |
| P1-7 | Profile Vault tab | Partially implemented | Privacy proof | S |
| P1-8 | Vault hearts / notices | Database tested in isolation, awaiting approval | Screens' final wiring check | S |
| P1-9 | Seller-paid processing | Partially implemented | Provider-fee reconciliation; legal review (owner) | M |
| P1-10 | Live Smart Checkout | Partially implemented | Payment integration, provider eligibility | L |
| P1-11 | Protection Reserve | Database tested in isolation, awaiting approval (activation is a separate approval) | Owner approval | S |
| P1-12 | Owner reserve dashboard | Developed, untested signed in as Owner | Depends on P1-11 being applied | S |
| P1-13 | Bulk Vault offer controls | Developed, untested | Saving and privacy tests in isolation | S |
| P1-14 | Seller Hub Offers & Sales | Developed; counter step awaiting approval | Owner approval; round-trip run | S |
| P1-15 | Cancel then separately repost | Partially implemented | Atomic database rules; first-published date candidate | M |
| P1-16 | Recently Sold | Database tested in isolation, awaiting approval (recently-sold) | Owner approval; then screen check | S |
| P1-17 | Trending | Partially implemented | Manipulation testing with real activity | M |
| P2-1 | Homepage display moved to Marketplace | Functionally implemented in Preview; not verified on native | Native check; owner review | S |
| P2-2 | Navigation / grouped More | Functionally implemented; account saving of pins and shortcuts LIVE (entry 1 applied Dec 8 23:48 UTC) and verified in two signed-in browsers on the website | Real bids to verify Bids & Offers; native | M |
| P2-3 | Nine-section homepage | Partially implemented | Eligible isolated activity for all rows; Recently Sold approval; first-published date; native | M |
| P2-4 | Account-synced Appearance & Layout | **Live on the website and verified in two signed-in browsers** (entry 1 applied Dec 8 23:48 UTC; pin made on one browser appeared on the other and back). Not fully verified: native apps untested, per owner | Native iOS and Android check; a layout-reorder (not only pins) two-device run | S |
| P2-5 | Smart Search (global + Marketplace) | Partially implemented; recent-search account saving live (entry 1 applied; storage shared with the verified pins path, searches themselves not re-run on two devices) | Trending searches table, catalogue-wide typo tolerance (database), Vault and Community results | L |
| P2-6 | Privacy-revocable automatic Community activity | Not started | New tables and privacy settings | L |
| P2-7 | Notification Center | Partially implemented | Do Not Disturb in delivery, Requirement 11 alerts, isolated run of read/clear, native | M |
| P2-8 | Chat upgrades, groups, licensed GIFs, multimedia | Partially implemented (Dec 9 02:00 UTC) — **Group chats: live on the web and functionally verified in Preview with two test members.** Database step applied as `0152_group_messaging` with owner approval (identical to the rehearsed file; existing functions, policies and record counts unchanged; visitors have no access; members read-only on group tables). On-screen run, 12 checks, computer width + phone width: Create menu opens the new-group form; create with invitation; invited member sees no messages; join; message; live arrival on the other screen; reaction, reply, pin; member cannot pin; edit; unsend; make/remove administrator; rename; member has no management controls; mute; archive; leave; last member leaving closes the group. History of edits/unsends/pins confirmed kept. All test groups and notices removed afterwards. Not exercised on screen: @mention alerts (test usernames contain characters mentions do not accept), transfer ownership, remove member, withdraw invitation, report, who-can-invite-me choice, Owner size limit, 20-messages-per-30-seconds limit (all covered by the 131 isolated checks). Still not built: group picture, sharing a post/listing/Reel into a group from the Share sheet, GIF library, group photo/video/voice messages; native apps untested. | A licensed GIF provider (owner decision and key) | L |
| P2-9 | Group Flex Live / three audiences / consent | Not started | Media and audience rules | L |
| P2-10 | Universal Create menu | Functionally implemented for 7 of 8 options | Create Group Chat needs P2-8; six languages; native | S after P2-8 |
| P2-11 | Platform-wide personalization and exclusions | Not started | Excluded-topics setting and table | L |
| P2-12 | Universal Saved Center | Partially implemented; entry 1 live. Private Save button and Saved Center list for PB Bazaar verified across two signed-in browsers (save, list with name, open, remove). Save buttons for Community posts and Reels are built but NOT seen working in a browser yet | Verify post and Reel saves; Save for PB Hub, Vault and PB Trade (Vault and Trade need a way to open an item from its id); collections two-device run; price/restock/trade/auction alerts (delivery job); native | L |
| P2-13 | Profile organization and privacy-preserving media | Not started | — | L |
| P2-14 | Settings & Privacy Center | Partially implemented | Eight unavailable entries (sessions, sign-out everywhere, login alerts, muted accounts, privacy dashboard, data requests, deactivation, Flex preferences); six languages | L |
| P2-15 | Premium design, performance, mobile/accessibility | Not started as a pass | Follows page completion | L |
| P2-16 | Your Activity | Partially implemented; history and searches account saving live (entry 1 applied) | Post, Listing and Vault drafts; video continuation; saved and scheduled shows; viewed Vault items | M |
| P2-17 | Optional onboarding / dismissible banner | Partially implemented; banner functionally verified in Preview (Dec 9 03:37 UTC) | Done: no forced questionnaire after sign-up; exact banner wording with sparkles, gold underlined link and X; shown only after exploring; window opens only from the link; X or saving removes it across devices. Missing: wider personalization window (brands, selling, trading, social/live, suggested members, notification choices), first-use tips, Help entry, translations. | M |
| P2-18 | Rewards functional audit and repair | Not started | Rules documentation first | L |
| P2-19 | PB Arena retirement | Functionally verified in Preview; database lock applied in production (Dec 9 03:35 UTC) after owner approval, confirmed backup and a saved copy of all records | Dependency review done: only the More menu, a community-page card and back navigation referred to it; no quests, achievements, rewards, notices or scheduled jobs. /arena now explains the retirement and shows the member's own kept battles, wins, companions and badges; game screens, battle code and artwork removed; XP, levels, badges and cosmetics untouched. Rehearsed write-lock (38 checks) in release-candidates/arena-retirement keeps every record readable. | L |
| P2-20 | Official branding / native icons | Not started | Owner's logo and artwork (requested when reached) | M |

Totals (Dec 8 23:55 UTC): fully verified 0 (P2-4 is live and web-verified, native outstanding); developed and tested in isolation awaiting approval (in whole or for the database part) 8; partially implemented 17; developed but untested 2 (P1-12, P1-13); not started 9.
Seven languages: new Phase 2 wording is English only so far — owed on every Phase 2 page.
Next in order: Saved Center bookmarks for six divisions (buttons and lists), Settings & Privacy unavailable entries, Do Not Disturb, Your Activity drafts, then Group Messaging.

## Owner instructions — Dec 8, 23:42 UTC (docs/development/phase-2-clarifications-7.md, verbatim there)
- Entry 1 authorized ONLY, after six safeguards. Confirmed before applying: scope = two new tables, seven own-row policies, one limit function, two triggers; live fingerprints of all existing policies and functions identical before and after; orders 8 / profiles 17 unchanged; owner confirmed a backup under 24 hours old; production undo is recovery.sql (closes the tables, keeps records). Applied as drizzle/migrations/0144; 0145 removed table permissions the database had given signed-out visitors by default on these two tables (row rules already returned them nothing).
- Finish the 17 partial requirements before adding more unfinished ones; complete the 9 awaiting approval incl. signed-in runs; test P1-12 and P1-13; build all 9 unstarted (Automatic Community activity, Group Messaging, Group Flex Live, Advanced personalization, Member Profile improvements, Platform-wide design and performance, Optional personalization onboarding, Rewards & Achievements repairs, PB Arena retirement, Official logo integration).
- Seven languages for every new heading, button, setting, description, notification and error. Done so far: Create menu, private Save button and division lists. STILL ENGLISH ONLY: Settings & Privacy Center, Notification Center, Saved Center page frame, Your Activity, Pinned Favorites, Appearance & Layout, Bids & Offers, Protection, Home section titles.
- No temporary versions that must be rebuilt; approval packages as soon as a change is developed and tested; every other live database change, publication, real charge and store release needs separate approval.

## Owner instructions — Dec 9, 00:00 and 00:06 UTC
Functional implementations, backend integrations, database requirements and security protections come before translations; existing seven languages preserved. Website readiness for beta testers first; native iOS/Android verification tracked separately and no longer holds a requirement back from "working on the website".

### Done Dec 9 00:20 UTC (website; native not checked)
- **P2-7 Notification Center — Do Not Disturb: working and verified signed in.** One switch pauses push, email and text alerts by using the quiet-hours window all three already obey; the member's own quiet hours return when it is switched off (6 rule tests). Verified in a signed-in browser: on, survives reload, off; live record confirmed back to its original state afterwards.
- **P2-14 Settings & Privacy — five more entries now work** (were "Not available yet"): Devices and active sessions + Remote sign-out (this device, and "Sign out of other devices" with a confirm step), Muted accounts (list + Unmute, same record Chat uses), Privacy dashboard (followers list, following list, Vault visibility, blocked and muted counts, each linking to its setting), Personal data requests (one open request at a time, sent to Support as a ticket the member can follow). Verified signed in: all five open and load. NOT exercised on the Owner's real account on purpose: the final sign-out press, Unmute, and sending a data request.
- **P2-12 Saved Center — private Save now on all six divisions.** Community post save verified signed in (save → listed in Saved Center → removed; no record left behind). Added Save for PB Hub products (product page), public Vault items (Vault cards) and PB Trade items (Open for trade cards), with their Saved Center lists; a saved Vault or trade item its owner later hides, sells or closes shows "No longer available". NOT seen with real items: the live data has no public Vault item, no open trade item, no published PB Hub product and no Reel carrying the button, so these four remain unverified on screen.
- **Live studio:** the three buttons that only showed a "coming soon" notice (Auction, Giveaway, Scanner) are replaced by one working button that opens the show's controls in a new tab so the camera stays on air.
- Phase 2 wording on 24 pages/components now passes through one translation helper (English until the six language files are added — owner moved translations after functionality).

### Options still shown as not available (each needs a database change, prepared in isolation next)
- Create Group Chat (P2-8), Unfamiliar login alerts, Flex Live preferences (P2-9), Account deactivation.
- Informational "coming soon" notes left as they are: seller custom shipping caps (Seller Hub), OBS Hub future list, PB Bazaar products still being checked (a real state).

### Still closed until the Owner approves live database changes (already prepared and tested in isolation)
offer-security-patch (emergency security package, 11 parts), master-platform (Phase 1 schema 01–11), recently-sold, listing-availability (approval package entry 2).

## Security package — live status (Dec 9, 00:25 UTC)

| Part | Protection | Status |
| --- | --- | --- |
| 1 | Offers | **Live** |
| 2 | Marketplace bids | **Live** |
| 4 | Live tips | **Live** |
| 5 | Insurance claims | **Live** |
| 8 | Cancellation requests | **Live** |
| 9 | Live sale receipts | **Live** |
| 3, 10, 6 | Giveaway draw, prize orders, redraws | **Live** (00:36 UTC). Public site's old Draw button is refused until published; not yet tried on screen |
| 7, 11 | Prize wheel, Break Wheel | **Live** (00:36 UTC). Public site's old Break reveal is refused until published; not yet tried on screen |

## Owner directive — Dec 9, 00:46 UTC (docs/development/final-implementation-directive.md, verbatim there)
Two requirements added to the 37 (now 39). Status labels from now on: Not started; Partially implemented; Fully developed but awaiting testing; Developed and tested in isolation, awaiting production authorization; Functionally verified in Preview; Applied to the live database; Published and verified on the live website; Fully completed and verified. Native verification is tracked separately.

| # | Requirement | Status | Evidence / what is left |
|---|---|---|---|
| A-1 | Level and XP indicator moved from the header to the Discover panel (under the profile card, above Suggested Creators); black-and-gold; real level, XP, XP remaining, progress bar; opens Rewards; live updates; rules untouched | **Functionally verified in Preview** (website, Dec 9 00:55 UTC) | Signed-in browser run at 1024, 1122, 1280, 1536 and phone width: header has no level chip; card shows "Level 6, 435 / 1,100 XP, 665 XP to level 7" from the Owner's real record; sits between the profile card and Suggested Creators; opens Rewards Center; 3 rule tests. Reads the existing account record (same on every device, refreshes on XP change). NOT checked: an XP gain arriving while the card is on screen; native apps |
| A-2 | Header navigation identification: PB Hub (stacked-card icon), PB Bazaar (shopping bag), Community (people) with always-visible labels on the computer header | **Functionally verified in Preview** (website, Dec 9 00:55 UTC) | Same run: the three labels visible at every computer width, selected page highlighted (now gold), no overlap or clipping, no sideways scroll; cart icon changed to a cart so it no longer matches PB Bazaar; More menu and phone shortcuts use the same icons; account navigation customisation unchanged. NOT checked: native apps |

Colour rule updated by this directive: gold for branding, headings, prices, selected navigation and highlights; green for transactional buttons and successful transaction statuses; gold-outlined secondary actions; red for errors/destructive. Platform-wide pass still owed (P2-15).
A-1 / A-2 other places read and brought in line (Dec 9 00:57 UTC): Home "PB Hub" section heading and the Explore PullBid Live tile used a storefront/box icon and now use the same stacked-card icon; phone bottom bar selected tab is gold like the computer header; More menu, phone shortcuts and the Marketplace hero pills already matched. Level and XP elsewhere (Rewards page, collector showcase on profiles) are the progression screens themselves and were left as they are. Checked in a signed-in browser on Home and at phone width.

## Security protections — verification against the live database and the Preview screens (Dec 9, 01:00 UTC)
Method: (1) every Preview screen that writes to a protected record was read against the live rule for that record; (2) a self-undoing test acted as a real buyer and a real seller and attempted 21 forbidden changes against real records — the test always ends by undoing itself, so nothing was changed.

| Part | Protection | Forbidden attempts (live) | Preview screen vs the live rule | Legitimate action tried on screen |
|---|---|---|---|---|
| 1 | Offers | Seller declining an already-accepted offer: refused. Buyer rewriting own offer amount / reopening it: record not reachable for change | Make Offer sends a pending offer to the listing's seller with 1/2/6/12/24 h; Decline changes status only; Accept goes through the reviewed step — all match | Not yet (needs a second test member) |
| 2 | Marketplace bids | Writing a bid row directly: refused | No screen writes bid rows directly; bids go through the Bid step | Not yet |
| 3 | Giveaway server draw | Host writing a winner: refused; reopening a finished giveaway: refused | Draw calls the server draw; the old in-browser draw was REMOVED from the Preview code Dec 9 (it could never run again, and the server alone must pick) | Not yet (needs a private test show) |
| 4 | Live tips | Buyer marking own tip paid: refused; host: record not reachable for change | Tips are written only by the payment server code | Not yet (test-mode payment) |
| 5 | Insurance claims | Writing a claim row directly without a valid order: refused | Claims are written by server code | Not yet |
| 6 | Giveaway redraw approvals | Writing a redraw request row directly: refused (no access) | Request, withdraw, decide and approver list all use the reviewed steps | Not yet |
| 7 | Prize Wheel | Host choosing the landing slot: refused; host writing a winner: refused; member writing a result: refused; editing/deleting a recorded result: not reachable | Spin and result use the server steps; the old in-browser spin and result code was REMOVED Dec 9; wheel setup buttons (add/remove slot, speed, shuffle, reset, keep/remove) now show the real reason when the server refuses instead of a false success | Not yet (needs a private test show) |
| 8 | Cancellation requests | Requester reopening a finished request: refused | Request, message, withdraw, decline, accept (after the order is really cancelled) and escalate all match the rule | Not yet |
| 9 | Live sale receipts | Buyer editing / deleting a receipt: not reachable for change; rule refuses any browser write | No screen writes receipts | n/a (written by the server after a verified sale) |
| 10 | Giveaway prize orders | Writing a prize-order marker: refused (no access) | Prize order is created by the reviewed step after the server draw | Not yet |
| 11 | Break Wheel | Writing a Break Wheel draw: refused (no access) | Reveal, read, settle and dismiss use the protected steps only | Not yet (needs a private test show with paid test slots) |

Result: 21 of 21 forbidden attempts were refused or could not reach the record; none succeeded. Status per the directive's labels: all 11 **Applied to the live database**; unauthorized manipulation **verified refused on the live database**; legitimate actions **not yet tried on screen** (they create real offers, bids, tips, draws and orders, so they need test members inside a private test show; the beta invite screen stopped the earlier test member). Public site: Giveaway Draw, prize wheel and Break reveal stay refused until the Owner publishes.
Not probed: a member inserting a $0 order by hand (prize-order rule), and changing Break result fields on a show record.



## Legitimate member runs on the live database — Dec 9, 01:57–01:59 UTC (owner-approved test members)

Two temporary test members (a buyer and a seller) ran the real steps through the same database calls the screens make. 40 of 40 checks passed. Everything the run created was removed afterwards, the test invite code is switched off, and real record counts are unchanged.

| Area | What a member did | Result |
|---|---|---|
| Offers (14 checks) | Seller listed a test item; buyer offered $20 for 2 hours (end time stamped by the database); 48-hour, $1 and pre-accepted offers refused; seller declined; buyer offered $22; buyer could not accept own offer; seller accepted; item closed for that buyer; later offer refused; buyer received the notice | Functionally verified against the live database |
| Marketplace bids (7 checks) | Seller listed a test auction; buyer bid $6; equal bid refused; seller's own bid refused; bid written directly refused; auction showed $6 with the buyer leading; exactly one bid on record | Functionally verified against the live database |
| Giveaway (10 checks) | Private test show (not on air, invisible to the other member); host started a giveaway; buyer entered; entrant could not draw; host could not write a winner; host drew and the database picked the entrant; second draw returned the same winner; finished giveaway could not be reopened | Functionally verified against the live database |
| Prize wheel (9 checks) | Host created a wheel with three prizes; viewer could not spin; host spun and the database picked the prize; second spin while turning not started; result could not be written by hand; finished spin recorded once and matches the drawn prize | Functionally verified against the live database |

Not run, because each needs a payment: Live tips, Break Wheel reveal, insurance claims, Live sale receipts, cancellation requests on a paid order. These keep their isolated-rehearsal evidence and the 21 refused forged attempts. The runs above were made as signed-in members through the database calls, not by clicking the Offer, Bid, Draw and Spin buttons on screen.

## Owner directive — Dec 9, 02:22 UTC (docs/development/remaining-implementation-directive.md, verbatim there)
Additional improvements, tracked apart from the 37 requirements. Native verification is tracked separately.

| # | Improvement | Status | Evidence / what is left |
|---|---|---|---|
| B-4 | Categories button removed from the global header | Functionally verified in Preview (Dec 9 02:27 UTC) | Gone from the computer and phone top bar; Marketplace hero, PB Hub and PB Bazaar categories untouched. Checked at 1024, 1122, 1280, 1326, 1536 and phone width |
| B-5 | Header navigation: Home, Live, Market, PB Hub, PB Bazaar, Community, Chat, More with icons and names | Functionally verified in Preview (Dec 9 02:27 UTC) | Same run: order and names at every computer width, gold selected page, no overflow or clipping. Saved member choices are not reset (default changes only for members who never customised). NOT checked: the signed-in right side at 1024 wide with the staff badge; the Chat count with a real unread message |
| B-6 | Shorter Live Auction and Flex Live buttons | Functionally verified in Preview (Dec 9 02:27 UTC) | Badges removed, same height, red and purple kept, on computer and phone; streaming code untouched |
| B-7 | Three-minute edit limit (private and group) | Developed and tested in isolation, awaiting production authorization | Screens already apply 180 seconds; the live database still allows 15 minutes until the Messaging rules entry is approved. 18 rule tests; rehearsal 78 checks |
| B-8 | Three-minute unsend limit; Delete for me | Developed and tested in isolation, awaiting production authorization | Screens apply 180 seconds and show "This message was unsent"; Delete for me needs the new list (same entry) |
| B-9 | Compact timestamps, day separators, Edited, checks, small information popover | Functionally verified in Preview for private chats and group times (Dec 9 03:04 UTC); group delivery/read marks await the Messaging rules entry | Built for private and group chats; private delivery/read marks use existing records; group marks need the same entry. Not yet tried on screen |
| B-10 | Copy and paste, right-click / press-and-hold menu, Forward | Functionally verified in Preview with a mouse (Dec 9 03:04 UTC); press-and-hold on a real phone not tried | Menu, Copy, Forward, pasted photo preview (private chats). Group chats cannot send photos yet (P2-8 remainder), so a pasted photo there says so. Not yet tried on screen |
| B-11 | Messaging alerts separate from general notifications | Functionally verified in Preview for the counts (Dec 9 03:04 UTC); push delivery, the chime and native apps not tried | Bell and Notification Center no longer show or count message alerts; Chat badge counts private + group unread + invitations + message reactions; opening a conversation clears only its own alerts; message chime with its own switch, silent in quiet hours / Do Not Disturb; push for group messages (push only, muted members skipped). No database change needed. Not yet tried on screen; native apps not checked |

### On-screen run with two temporary test members — Dec 9, 03:04 UTC (12 of 12 checks, computer width + phone width)
1 time and check inside the bubble, "Today" separator, no status line under messages; 2 a new private message raised the receiver's Chat count live and left the bell and Notification Center unchanged; 3 gold double checks after the receiver opened it, Chat count cleared, bell unchanged; 4 right-click menus exactly as approved for sender and receiver, Copy reached the clipboard; 5 edit inside three minutes with "Edited" on both sides; 6 small popover with Sent, Delivered, Read, Last edited (also from the menu); 7 Unsend for everyone shows "This message was unsent" on both sides; 8 Forward to an existing chat; 9 pasted photo preview with Send / remove; 10 Delete for me says plainly it is not switched on yet (waiting on approval) and hides nothing; 11 group chat: time in the bubble, owner menu with Pin, member menu without Edit/Unsend/Pin and with Report, group message raised the Chat count and not the bell; 12 three minutes after sending, Edit and Unsend are no longer offered in private or group chats and Delete for me stays.
Not exercised: the server refusing a late edit/unsend on the live database (waits for approval; proven in the rehearsal), Delete for me and group delivery marks (same), press-and-hold on a touch screen, push notifications, the message chime, native apps.
Cleanup: test group, messages, request, follows and notices removed; invite code switched off. Two safety copies (one edited, one unsent test message) remain because the site's retention rule refuses early removal.

### Fault found and fixed during that run — live updates
A new private message did not reach the Chat count until the page was reloaded. Cause: the conversations list listened to two kinds of records on one live connection, and the service refuses the whole connection when one of them (message requests) does not send live updates. Fixed in the app for every screen: each kind of record now has its own connection (src/lib/realtime.ts, 3 rule tests), and the conversations list also refreshes when the page is looked at again.
Still not live, because these records do not send live updates at all (each needs its access rules reviewed, then a database step and owner approval): message requests, new Community posts, account-hold banner, achievement and level-up pop-ups (so the Level card does not move by itself), staff alert counts for reports and disputes, live bid activity feed, live chat settings, saved payment method, payout requests, platform revenue, role/block/ban changes inside a live show. Tracked on the roadmap as "live updates candidate".

**Dec 9 03:22 UTC — message rules switched on.** Owner approved; migration 0153 is identical to the rehearsed file. On-screen run with two temporary test members: 14 of 14, now including Delete for me (hidden for one member only, also after reload), group delivery marks and "Read by all members". The server-side refusal after three minutes was proven in the private rehearsal, not on the live site. Push delivery, the chime and the phone apps were not tried. Test messages, the test group and the test notices were removed; the two protected safety copies remain by the retention rule.
