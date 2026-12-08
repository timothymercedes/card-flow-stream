# PullBid Live — authoritative development checklist

The original [Phase 2 work order](phase-2-master.md) and [clarifications](phase-2-clarifications.md) control scope; this checklist does not replace them. Owner confirmed Dec 8, 20:12 UTC: proceed without routine confirmations; request approved branding artwork at requirement 20, without delaying other work.

## Owner corrections — Dec 8, 20:48 UTC
A progress summary misstated requirements 3, 7, 12, 16, 18 and 19. The rows below were reconciled line by line against the master document and clarifications, which stay authoritative. Summaries to the owner must quote the documents' own lists, never a shortened interpretation.
Do not stop between requirements to ask which approved one is next: security package preserved for separate approval, then all remaining Phase 1 (starting with counteroffer workflows and Vault offer checkout), then all 20 Phase 2 automatically, freeze, audit, QA, documentation. Pause only for assets, unresolved material business decisions, significant technical blockers or separate production approvals.

## Status definitions
Not Started; In Progress; Partially Implemented; Implemented but Untested; Tested in Isolation; Ready for Production Approval; Deployed and Verified.
“Tested in Isolation” is not full end-to-end completion. No live release is authorised.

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
|2|Navigation / grouped More menu|Partially Implemented — phone bottom bar is Home, Live, Market, Community, Chat, More with unread chat count; Vault and Profile moved into More; More grouped (Personal Access, Collect & Trade, Shopping, Selling & Activity, Community, Account & Support); floating chat button removed on phones; floating help button moved into More on phones; profile picture stays in the top header. Dedicated Bids & Offers page: open Marketplace auction bids with status (highest bid, outbid, ended below the reserve, won, not sold, did not win, sold another way, no longer listed), countdown and item link, plus offers sent and received with countdowns — status rules tested, page opened signed in on desktop and phone widths (Dec 8 21:55); NOT yet shown with real bids (the test account has none) and live-show bids are not listed. Buyer & Seller Protection page now states the approved protections that are in force (Important Notice, payments and refunds, fair results, seller payment steps and release timing, full appeal policy); approved protections not yet switched on are tracked in protection-policy-register.md and are added when each goes live. Pinned Favorites page (pin up to 8 More destinations; pins show at the top of More) added and tried signed in on a phone-sized screen — saved on the device only. Every More entry has its own destination (tested). Remaining: Your Activity (requirement 16), Universal Saved Center (requirement 12), centralized Settings & Privacy (requirement 14), live-show bids in Bids & Offers, account sync of pins, native iOS/Android verification|
|3|Default homepage, exact default order (owner adjustment Dec 8 21:33): Stories as a compact horizontal row (Add/Your Story first, gold rings for unviewed, opens directly, no visible scrollbar, never oversized cards), then Community, Trending, Live Now, Reels, Recently Sold, Recommended For You; members reorder/hide; Trending covers all eligible merchandise and divisions (not only cards); no other standalone sections; Customize Home shortcut|Partially Implemented — Home shows exactly Community, Trending, Live Now, Reels, Recently Sold, Recommended For You in that default order, View All on each, empty sections collapse, lower sections load on scroll, Customize Home shortcut, signed-out visitors get a compact branded introduction plus Explore PullBid Live. Members can reorder/hide on Appearance & Layout (saved on the device only). Stories row added above Community with gold rings and included in Appearance & Layout (opened signed in, desktop and phone widths). Reel previews now load each Reel's own video picture, open that Reel in the Reels viewer, and show author picture, caption and real reaction/comment counts — the click-through was checked. A stand-in picture (Reel author and caption on a branded tile) now shows while the picture loads and whenever a device cannot show the video; the real picture counts as shown only when the browser decoded a frame (rule tested). Verified Dec 8 21:52 in the test browser, which cannot decode the format and correctly shows the stand-in. The real video frame is still NOT verified in Chrome, Safari, Firefox or the native apps — no such browser is available in the build environment. Trending/Live Now/Recently Sold/Recommended reappear automatically when content exists (they re-read on load and on live changes) — not yet demonstrated with real eligible activity. Remaining: account-level saving across devices (needs database approval), Vault/trade/upcoming-show activity inside Community (requirement 6), richer recommendations (requirement 11)|
|4|Account-synced Appearance & Layout|Partially Implemented — Appearance & Layout page has Home section order, visibility and Restore Default Layout; phone bottom bar chooser (Home and More fixed; four shortcuts from Live, Market, Community, Chat, Vault, Profile, PB Trade, PB Store, PB Bazaar; choosing one already on the bar swaps; Restore) and Pinned Favorites — tried signed in on a phone-sized screen Dec 8 21:54, all saved on the device only (temporary). Account synchronization: table candidate `release-candidates/account-layout-preferences` Tested in Isolation (25/25 checks, rollback and re-apply proven on a throwaway database, Dec 8) and listed in `release-candidates/phase-2-platform/APPROVAL_PACKAGE.md`; the app code that reads/saves the account copy is written but switched off and Untested until the table is approved. Remaining: desktop navigation customization, More menu organization, two-device sync check in the isolated draft, owner approval to apply, native verification|
|5|Distinct global/Marketplace smart search|Not Started|
|6|Privacy-revocable automatic Community activity|Not Started|
|7|Notification Center: All, Unread, Social, Orders, Live, Offers, Trades, Account; Vault activity notices; real-time unread counts, direct links, grouping, mark one/all read, clear eligible, push/email/in-app preferences, Quiet hours and Do Not Disturb, Requirement 11 alerts; essential notices always delivered|Not Started|
|8|Existing chat upgrades, groups, licensed GIFs, multimedia|Not Started|
|9|Group Flex Live / three enforced audiences / consent|Not Started|
|10|Eight permission-checked universal Create options|Not Started|
|11|Platform-wide personalization and explicit exclusions|Not Started|
|12|Universal Saved Center under More: Marketplace, PB Store, PB Bazaar, eligible Vault items, eligible PB Trade items, Community posts, Reels, upcoming live shows, saved searches, private custom collections; optional alerts (price reductions, restocks, trade availability, auction activity); Sold status; privacy controls; bookmarks separate from reactions; cross-device sync|Not Started|
|13|Profile organization and privacy-preserving media|Not Started|
|14|Searchable Settings & Privacy center|Not Started|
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
