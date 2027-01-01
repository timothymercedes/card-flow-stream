# Full financial repair and production finalization — Dec 30 2026
Report: docs/development/production-readiness-2026-12-30.md.
- [x] Shared seller figures: never-charged orders left out, no earnings on cancelled/refunded/unpaid orders, one "Available to withdraw", processing and delivery evidence shown apart. 30 focused tests; not published; not viewed signed in.
- [x] Switch and environment audit, read-only ledger reconciliation, readiness report.
- [ ] Owner approval: publish; apply payout-lock-release and label-file-lock; open withdrawal sending to every seller; PB-001000 record correction; four PB Bazaar test orders; stored test and Shippo keys; retire old reconciliation jobs and apply job history.
- [ ] Not verified: native apps, real purchase to bank payout, Stripe notice subscriptions, signed-in and staff-code screens.

# Address verification and easier seller postage — Dec 28 2026
- [x] Strict US address save in profile/settings and shared pre-payment verification; no save-anyway bypass.
- [x] Shipping addresses near the top of Settings; address change inline in cart.
- [x] Compact envelope details, known packaging defaults and automatic postage quote without buying postage.
- [x] Focused tests (161 passed), independent review (0 critical/high) and desktop/phone browser checks passed with isolated fixtures; no real address save, payment or postage purchase. Not published.

# Comprehensive platform-wide correction — Dec 28 2026
Full work order preserved verbatim: docs/development/comprehensive-platform-work-order-2026-12-28.md. Every requirement tracked with permanent references in docs/development/comprehensive-platform-checklist-2026-12-28.md.
- [x] Shared finance first batch: paged/fail-closed withdrawal reads and actual future commission-rate snapshots; 217 targeted tests and 25 isolated SQL checks passed.
- [ ] Finance adoption/reconciliation: separately approve the unapplied full-refund/untracked/trust package; obtain original provider evidence for both historical locks, including the orphaned $23.75 order; verify actual payout execution.
- [ ] EasyPost-only shipping: label authorization, evidence-specific milestones, untracked completion/reminders and eligibility.
- [ ] Unified order filters/counts/actions, categories, seller eligibility, listings and media.
- [ ] Notification/task badges, compact management and verified test isolation.
- [ ] Founder preparation with disabled switches, timesheets, role/security review.
- [ ] Browser/native auth, safe areas and physical-device acceptance.
- [x] Purchase-filter browser regression: isolated fixtures at desktop/phone sizes, matching refund/delivery counts, tracked-action refusal and one PB Store filter.
- [ ] Validate and remediate the 15 fresh deep-security findings; do not report scan or platform clean.
- [ ] Isolated end-to-end acceptance for all divisions and roles; provider-backed test environment, staff-code sessions and physical-device proof are still required. No publishing or financial activation.

# Coordinated platform-wide correction — Dec 26 2026
Original directive: docs/development/platform-wide-correction-2026-12-26.md (verbatim). Main preview only; not published. Consolidated evidence: docs/verification/platform-wide-correction-2026-12-26.md.
- [x] Share seller financial display calculations, recognize both partial-refund statuses, use payable/held amounts correctly and report failed reads instead of fabricated zeroes. No money or payout policy changed.
- [x] EasyPost-only new platform labels, quotes, address verification and purchased-shipment tracking recovery; retain historical Shippo refunds/evidence. Keep labels and duplicate-purchase locks during pending refunds, and release only matching unused postage after confirmation.
- [x] Align seller pickup/work tabs and attention links; paginate matching administrative orders and shipment records with exact counts; prevent cancellation while payment is processing or authorized.
- [x] Shared role-scoped portal/account/sidebar attention counts; Owner-only Bazaar exception count uses the existing authorized projection before a private aggregate. Unknown sources stay unknown.
- [x] Needs Your Attention precedes search/Quick Access in the shared staff shell and Seller Hub; View Now selects the matching support/order/report/dispute queues.
- [x] Desktop 1280×1800, phone 390×844 and tablet 768×1024 checks; actual delivered PB-001083 PDF downloaded without buying postage. Tablet attention has no page overflow.
- [x] Use broad show categories in scheduling; preserve existing division, camera and payment safeguards. Limit security review when source history is incomplete and keep test shifts separate.
- [x] Full regression suite: 4,651 passed, 9 isolated-only Stripe tests skipped, 0 failed. Fresh build OK. Independent review finding on pending-refund completion fixed and regression-tested.
- [ ] Instant cross-device updates for every currently unpublished queue: separately approved privacy-reviewed notification/aggregation schema work; existing published notification/support sources update live, other counts refresh on focus/30 seconds.
- [ ] Complete full-history security aggregation and account-event pagination; requires reviewed aggregate/data-access work before bounded histories can safely be declared fully reviewed.
- [ ] Full financial/provider reconciliation, historical adjustments and an actual payout to the bank: authoritative provider evidence and separately approved production changes. PB Bazaar profit is not fully integrated into Owner Finance.
- [ ] Non-card envelope photo eligibility and external-label EasyPost registration: approved server eligibility/provider release changes; existing unsupported paths stay fail-closed.
- [ ] Positive checks inside staff-code-protected queues for every role and two-physical-device camera/chat/broadcast/end-payment acceptance: authorized unlocked sessions and real devices/provider test environment.
- [ ] PB Bazaar automatic spending remains off: funded and verified supplier payment access, publication and scheduled worker activation. Approved limits were saved earlier; no buying or paying during this correction.

# EasyPost label retrieval and refund explanations — Dec 26 2026
- [x] Follow only approved carrier label redirects; distinguish timeout, connection, HTTP and file errors without another purchase.
- [x] Preserve refund refusal status in history and show it without changing postage. Dec 26 preview: 73 focused tests passed; PB-001083 existing PDF downloaded and Print opened; independent review clean, build OK. No postage bought, refund requested or order changed; not published.

# Seller order label access and scanning — Dec 26 2026
- [x] Keep original labels accessible in All, direct links and after mailing/shipment; expose existing Scan Package and order-based actions; remove conflicting seller tracker.
- [x] PB-001083 direct link verified on desktop and 390px phone: existing PDF downloaded, envelope scanner opened, six stages only; no postage bought or fulfillment changed. Post-shipment/tracked eligibility covered by focused tests; real device camera capture not performed.

# Coordinated Seller Hub / Order Management — Owner approved Dec 25 2026 20:28 UTC
Original brief: docs/development/seller-order-management-2026-12-25.md (verbatim). Full per-area status: docs/development/checklist.md. PARTIAL PREVIEW, not a live release.
- [x] Seller dashboard in requested order with compact dedicated boxes/pages; grouped seller-scoped search; no duplicate order system.
- [x] Buyer six-section hub, active/history separation, compact records; existing sorting/date/division filters; pagination and retained live history.
- [x] Selected-only CSV and packing-slip PDF; existing purchased-label printer and eligible Smart Bundles kept; no postage action.
- [x] Show summary counts paid sales only; processing/closed wins separately; bounded reads, existing evidence and filtered show-order links.
- [x] Active-show-only Live UI/checkout protections and compatibility with current deployed claim; 15-check atomic DB candidate prepared, not applied. Old combined offer candidate now excludes Live (25 checks).
- [x] Old Live records audited read-only: PB-001080 needs provider reconciliation before any approved correction.
- [x] Desktop, 390px phone, 820px tablet navigation; 25-order browser fixture pagination/CSV/PDF/ended-history checks. Safety review finding fixed. Final suite 4,561 passed / 9 skipped; build OK.
- [x] Owner approved Dec 25 2026 20:57 UTC and applied to the shared database: 0287 live-active-payment, 0288 offer-payment-windows (Marketplace/Vault only), 0289 seller-management-metrics. Live definitions matched the rehearsed baseline hashes before applying; permissions confirmed after (members cannot call the Live claim/expiry/release steps). No order, offer or payment row changed.
- [ ] Still needs Owner action: publish (pullbidlive.com keeps old screens: counteroffers sent there get 24 hours, and its Pay button for an ended show is now refused by the database); switch on the end-of-show expiry sweep; controlled provider concurrency acceptance; PB-001080 provider reconciliation.
- [x] Performance totals read from the database (0289); signed-in preview check Dec 25: page shows totals without the 'not available' notice. [ ] Response-time, dispute-rate and trend measurement not designed.
- [x] Seven languages for management boxes, seller search, bulk tools, pagination and the six purchase sections (47 sentences; wording tests pass; not viewed on screen in another language).
- [ ] Instant Bazaar/dispute/payout updates wait on a privacy-reviewed publication/doorbell package; periodic refresh remains. Broader custom-date reports, label-content search, Owner/native consistency and bulk-write acceptance not yet complete.

# Offer and payment windows — Owner decisions Dec 25 2026 (preview; no shared database change applied)
- [x] Marketplace counteroffers: sender picks 1, 2, 6, 12 or 24 hours; every counteroffer starts a fresh window; three buyer counteroffers stay. Preview code and isolated database rehearsal passed.
- [x] Accepted Marketplace and Vault offers: 3 hours to pay (was 30 minutes), with countdown, release and payment checks agreeing. Preview code and isolated database rehearsal passed.
- [ ] SUPERSEDED by approved Seller Hub brief: Live wins payable only during show; official end has no grace period. Do not apply the old 3-hour Live package.
- [x] Rehearse the database package in isolation: 41 checks passed. Do not apply it to the shared live database without separate Owner approval.

# Production payments only — Owner directive Dec 24 2026 20:21 UTC (preview; nothing published; no database change)
- [x] The published site refuses every test payment on the server: test checkout, test payment client, test browser key and test notices; a caller can no longer ask for the other environment (Marketplace checkout, cart totals, delivery choices, boosts, staff test checkout).
- [x] PB Bazaar checkout and cart, Local Pickup checkout and the staff Checkout test screen no longer show test wording or a test payment form on the published site; they say checkout isn't open yet. Seven languages.
- [x] Read-only production check: go-live complete; real account PullBid Live takes charges and payouts (manual schedule); three real notice destinations enabled; real and test keys stored under separate names; New York the only tax registration.
- [ ] Takes effect on pullbidlive.com only after publishing (Owner approval). Until then the published PB Bazaar checkout still shows the test-card line.
- [ ] Not verified: a real purchase end to end on the published site; the value of the sales release setting (only its presence is visible).
- [ ] Owner decision 20:49 UTC: switch PB Bazaar and Local Pickup to real payments. Needs a rehearsed database change each (PB Bazaar orders accept only test payments; Local Pickup payment steps are test-only), real payment notices, refunds and accounting for both, then Owner approval. Supplier ordering and paid identity checks are separate decisions.

# Remaining work pass — Dec 24 2026 evening (preview only; no database change; nothing published)
- [x] Flex/Auction Companion Mode cameras: the host's second device now lists the broadcasting device's cameras and can change layout (Solo/Split/Grid), main camera and microphone there. It never starts, stops or moves a broadcast. Correction: Flex shows DO have a browser-camera link (kept in the private credentials table); the earlier "no link" reading was wrong.
- [x] Safety fix: a companion device no longer shows "Set up Flex cameras" (that button replaced the broadcast address and would have cut the running broadcast).
- [x] Checked in two signed-in test browsers over the real live-update service: phone enters Companion Mode, receives the list, Grid and Solo chosen on the phone are applied on the computer and reported back. No camera or broadcast was real. [ ] Real computer + phone check with cameras still needed.
- [x] Every signed-in request: the two independent gate writes run together instead of one after another (both still required before the database rule is asked). The combined database change is therefore not prepared: it would now save about one more short trip.
- [x] Seven languages: Flex Insights page, camera status words, Soundboard names, Seller Hub quick actions and payout card, the new phone camera panel (45 sentences). Shipping Center and the Live package picker were already translated. [ ] Owner Finance stays English (Owner-only screens).
- [x] Seller Hub payout card no longer states the retired weekly 5%/8% rule; it states the active 8% to 3% rule.

# Live chat usernames, user card and @ suggestions — Dec 24 2026 (Flex Live and Auction Live; nothing published; no database change)
- [x] Owner decision: usernames always show on join and leave lines ("johndoe joined live" / "johndoe left live"); the opt-in and its two settings are removed. Guests, blocked and removed members are not announced.
- [x] One card behind every username (join/leave lines, chat senders, @mentions) that opens over the show: Follow, Message sent from the card, Block, Report, Collab and moderator actions for host/mods, profile link in a new tab.
- [x] @ suggestions in live chat ordered: in this live, people you follow, other members; never yourself, blocked or removed members.
- [x] Preview checks with a simulated watcher, host and viewer in both show types (and signed out): username on the join line, card contents by role, quick message (stubbed, nothing sent), @ insert. 4 check runs pass.
- [ ] Not verified: a real second member joining/leaving on a separate device, a real private message or block sent from the card, and the alert a tagged member receives.
- [x] Owner reported Dec 24 2026 18:10 UTC that both EasyPost packages were delivered (Owner-reported; not read from the carrier here).

# Live watcher actions and notices — Dec 24 2026
- [x] Shared Collab panel, viewer list and watcher actions no longer read other members’ private verification fields; server age/host checks retained. Invite control tested with success and refusal; no real invites sent.
- [x] Collab and pinned Back to dashboard in the watcher action menu; shared dialog opens above room controls. Desktop and 390×844 preview checks pass, including simulated invite click.
- [x] Both Flex Live and Auction Live: notices without opt-in, private names say Someone; block/reconnect protections retained. Simulated preview checks pass for host joins/departures and viewer joins in both modes; unit tests cover both roles’ departures and consent changes.
- [x] Dec 24 preview: build OK; full suite 4,442 passed, 9 skipped. No publication, real invitations or database changes.
- [ ] Real separate-device join/leave and invitation delivery remain unverified; require authorized member/device testing.

# Loading speed on every page — Dec 24 2026
- [x] Reposts load together instead of one after another (feed and profiles); a post reposted by several people is checked once.
- [x] The same protected picture downloads once per page (feed, profiles, repost cards); permission checks read together.
- [x] Follow buttons share one answer per member; feed lists and Stories wait for sign-in instead of loading twice; alerts read once on return to the page.
- [x] Measured in preview (feed): picture downloads 6 -> 4 and 11.0s -> 4.4s combined; reposts 5.2s -> 3.8s. 4,416 tests pass; independent review clean. Not published.
- [x] Posts near the screen ask for their reactions and comments in one combined request (each post still checked separately on the server); applies to feed, profiles, reposts and picture views. Checked in preview: feed 6 posts in 1 request, profile 4 posts in 1 request, none unavailable.
- [x] Incoming-call check backs off from 5 to 15 seconds while no call is ringing or running; the instant signal is unchanged.
- [x] Biggest shared delay found by timing profile, Home, Marketplace, feed, Vault and orders: every signed-in background request checked the sign-in and account status twice, one after another. Now checked once (both answers still required) and handed to the beta rule for the same token only. Simplest requests 1.2-1.3s -> about 0.7s; profile read 3.2s -> 1.8-2.1s; profile settles 7.4s -> 5.8s. 4,425 tests pass; independent review clean.
- [x] Dec 24 (platform-wide, every member): alerts are read once when a page opens (was twice) and bursts of live updates are read once; the background sign-in record waits 4s so it no longer competes with the page.
- [x] Dec 24: repeated new-device sign-in alerts. Sign-ins that report no network (preview, test browsers) are grouped with each other by browser kind and announced once a day; every one is still recorded; a new country or unrelated device still announces every time; network taken from the hosting edge's address first. Checked in preview with 4 fresh browsers: 1 announced, 3 recorded without a notice.
- [x] Dec 24 evening: the gate's two independent writes run together; one final database answer still follows them.
- [ ] Not measured: timings on the published site. Not published.

# Flex layout and settings alignment — Dec 23 2026
- [x] Flex uses separate video/chat/tool sections on phones and upright tablets; existing desktop column and host Watchers/Mods retained without commerce tabs. Consolidated camera/microphone/co-host/filter/sound/full-screen entries; Auction Live branches unchanged.
- [x] 93 targeted Flex/camera/live-room tests pass; clean build. Read-only network-simulated host checks pass at 1280×1800, 1435×851, 390×844, 820×1180, 1180×820; viewer checks at phone/tablet/desktop preserve Full screen. Settings, filters, Soundboard, Watchers/Mods exercised without broadcast/settings writes. No physical camera or live media proof.
- [ ] Physical multi-camera detection/startup and device latency remain Owner-hardware checks; no publishing.

# Flex camera parity — Dec 23 2026
- [x] Flex-only selection and live-track handoff, default camera startup, shared camera opener/settings; Auction Live behavior untouched.
- [x] 146 camera/Flex/Auction regression tests pass; signed-in camera picker checked at 1280/390/820px with simulated cameras. Settings entry checked in a network-simulated paused Flex room (actual current show ended). Build OK. Private playback unchanged; companion guards preserved.
- [ ] Physical Flex cameras and separate-device delay test: waits on Owner hardware; no automatic publication.

# New Seller Launch Promotion revised — Owner directive Dec 22 2026 13:59 UTC
- [x] Seven seller tiers confirmed active in the database and on pullbidlive.com (the earlier release reached the site; it shows 5% and the tiers).
- [x] Owner decisions: the first paid sale gets 5% and starts the 14 days; each eligible successful payment counts toward the 15 completed sales before delivery; the separate $3,000 eligible delivered-sales limit stays absolute. Apply and publish together approved.
- [x] Paid-sale revision: 26/26 isolated PostgreSQL checks, including already-paid Live 15th-sale boundary and exact undo; 36 focused app tests; four desktop page checks and phone no-overflow check; independent review clean (0 critical/high).
- [x] Owner-approved database package applied as 0283, byte-identical to the 26-check rehearsal. New columns/defaults and service-only permissions confirmed; 0 enrollments and all 11 historical orders unchanged by fingerprint.
- [x] Matching website publication requested for pullbidlive.com (8320eceb). Basic security scan passed; deep scan not run.
- [ ] Confirm deployed live pages show paid-sale counting; scheduling alone is not deployment proof.
- [ ] Not observed: a real enrollment through first sale, extension and the Seller Hub offer panel (no seller is enrolled).

# Local pickup wording repair — Dec 22 2026
- [x] Listing-screen classifier ignores fulfillment phrases when identifying pickup trucks; genuine vehicles, VINs and structured vehicle details remain locked. 75 focused listing tests and 128 isolated database checks passed, including exact live-definition rollback.
- [x] Owner-approved correction APPLIED LIVE as migration 0280, byte-identical to the rehearsal. All 21 live classification checks pass; permissions and eight guards unchanged. Actual vehicles and Local Pickup both remain off; no customer records changed.
- [ ] Listing-screen correction from commit 6d2513ae awaits an explicitly approved publication; this turn did not publish. The shared saved-listing check is already corrected.

# Real payments opened — Dec 22 2026
- [x] Owner chose "Open to everyone now" (12:20 UTC): LIVE_SELLER_SALES_RELEASED set to true. Takes effect on pullbidlive.com with the publish that follows.
- [ ] Open, Owner aware: legal sign-off on the buyer card-processing line; one real sale followed through delivery to a confirmed bank payout; one real New York purchase with tax collected.
- [ ] Waiting on the Owner: iPhone and Android builds are started in Codemagic (cannot be started from here); first real label bought in Seller Hub.
- [ ] Project monitoring pickup finding: shared saved-listing correction verified live; listing-screen correction awaits approved publication (above).

# Real EasyPost postage — Dec 22 2026 (docs/verification/easypost-live-release-2026-12-22.md)
- [x] Owner authorized and EASYPOST_LIVE_RELEASED set to true. Preview: production key, 11 real rates quoted, signed real notices processed, wrong or missing signatures refused, wallet unchanged at $6.93, nothing bought.
- [x] Publish requested by the Owner Dec 22 2026 12:15 UTC; live-site check recorded in the verification file.
- [ ] Waiting on the Owner: wallet holds $6.93 (refill $20 at $0); first real Seller Hub label end to end is unobserved.

# PB Bazaar popularity and recheck capacity — Dec 21 2026
- [x] Owner choices: count product views as well as orders/checkouts; give listed products three recheck turns for every new-product turn.
- [x] Recheck ordering changed to 3:1; when either kind has nothing waiting, the other uses its turns. Seven focused rotation/popularity tests pass.
- [x] Product-view counter APPLIED LIVE Dec 21 2026 with Owner approval: migration 0277 (identical to the rehearsed schema.sql, 26/26) plus 0278/0279, which remove browser access the shared database had granted by default to the ranking and the count table. Verified live: a product page view is counted, the server reads the ranking (orders first, then views), browsers are refused both. Two test views exist on one product from this check.

# Launch checks — Dec 21 2026 (docs/verification/launch-checks-2026-12-21.md)
- [x] Seller payouts on request: all 3 real seller accounts confirmed on request at 21:12 UTC; nothing to change.
- [x] PB Bazaar: live CJ stock, cost and delivery quote match stored figures for one product (3 options).
- [x] Owner decision: supplier checks stay valid for 72 hours; popular products go first and listed products receive three recheck turns per new-product turn. Product views are counted since Dec 21 (above).
- [x] Test package 9400136208192325875717: Owner reported both EasyPost packages delivered on Dec 24 2026 (Owner-reported; carrier record not re-read).
- [x] Two-device live room test: Owner reported it good on Dec 21 2026 21:40 UTC (Owner-reported, not independently observed; individual items not itemised).
- [ ] Waiting on the Owner: tax registrations; /admin/shipping-health reading; app builds.

# Separate Live notice opt-in — Dec 21 2026
- [x] Add account-saved, off-by-default choice in the shared chat composer and account settings using existing owner-only preferences; no migration or profile-privacy changes
- [x] 193 targeted consent/Live/Flex/camera-layout tests pass; build OK. Browser checks at short desktop, desktop, tablet and phone in Regular and simulated Flex passed opt-in, revoke, reload and alert preservation with intercepted preference writes (no real member settings changed). Review fixes: serialized JSON compare-and-swap and defer presence until consent resolves. Other already-open devices refresh consent on focus/reload; instant cross-device propagation and real database saving are not verified.
- [ ] Actual separate-device member join/leave verification requires physical devices; nothing publishes automatically

# Dashboard arrows and real activity investigation — Dec 20 2026
- [x] Add accessible left/right tab navigation
- [x] Repair presence lifecycle, follow-latest scrolling and missing phone/full-screen chat paths; host Watchers says “left the chat”
- [ ] Real-member notices: @timmy013120 is suppressed by existing followers-only activity privacy (confirmed live read); Owner chose a separate opt-in Dec 21; real-member/device verification remains open. No profile privacy changed
- [x] 187 live-room, whole-picture and Flex regression tests pass; build OK; Regular Live arrows checked at desktop, short desktop, tablet and phone; simulated join/leave reached chat and host Watchers
- [ ] Simulated Flex full browser check blocked by Camera Manager reopening over dashboard tabs; desktop arrows passed, remaining Flex sizes/notices and physical-device/real-member behavior remain unverified

# Chat priority and Watchers departures — Dec 20 2026
- [x] Give unified chat more space than the audience dashboard; keep Stats/boost and collapse controls
- [x] Show privacy-aware departure notices inside Watchers; reuse reconnection protection
- [x] Browser sizing passed at five screen sizes; simulated presence departure reached Watchers in Regular and simulated Flex; 47 targeted tests pass. Physical-device / real-member departure not verified. Nothing published.

# Live Dashboard audience sizing — Dec 20 2026 (preview only)
- [x] Enlarge existing audience tabs, full identities and 44px+ touch targets, retain collapse/expand and bottom chat space; stacked statistics/weekly boost use one Stats tab
- [x] Read-only browser checks for Regular Live and simulated Flex on desktop/short desktop/tablet both orientations/mobile: scroll, four full desktop users, consistent tab heights, collapse, no chat overlap. 39 targeted tests pass; physical-device checks remain unverified

# Live Dashboard chat consolidation — Dec 20 2026 22:54 UTC (preview only)
- [x] Remove upper duplicate chat and moderator-chat popup; preserve historical moderator messages in Private Team Chat
- [x] Move slow mode and audience selection into existing bottom Chat tools; preserve dashboard statistics, weekly boost and participant/order tabs
- [x] Signed-in browser checks: Regular Live and read-only simulated Flex at desktop/tablet/phone/short-desktop sizes; one visible chat composer, retained dashboard sections, settings audience selection. Full suite: 4,296 passed, 9 skipped; build OK. No messages sent or shows started.
- Physical-device and actual Flex broadcasting checks remain unverified. Independent review found one settings overlap; fixed both Regular Live and Flex settings layers. Signed-in read-only browser checks passed for accessible settings opening/closing above the expanded dashboard on short desktop and landscape tablet in Regular Live and simulated Flex.

# Live Auction & Flex Live corrections — Owner requests Dec 20 2026 22:09 / 22:15 UTC (preview only; nothing published)
Built and covered by automated tests only. None of it is verified on real cameras or two devices.
- [x] "Message mods…" floating box removed; the Team button opens the Private Team Chat tab (and shows the chat if it was hidden)
- [x] Phone: Team button and "Private Team" tab for host and moderators; a removal now rechecks access at once (server rules unchanged, no platform staff rights)
- [x] More cameras: a second camera of the same model was treated as already added (matched by name); list re-read on every Add; real count and names shown when none is free
- [x] A connected camera sending no frames shows "No picture" with Reconnect, never "Live" (bid rule unchanged)
- [x] Blue outline: drawn on the video box and around the picture itself; host preview always shows the whole mixed picture
- [x] Cropping: handed-over cameras start in Fit; windows stop at the stage edge when resized
- [x] Likely blurred strip: the full-width blurred title bar over the top of the stage is now a small solid label (found by reading the page, not confirmed against the Owner's recording)
- [x] Moderators (Dec 20 22:29 request): cause confirmed against the live update service — the chat's access channel also listened for platform roles, which send no live updates, so the service refused the whole channel and a promotion reached the Private Team Chat only with the 15-second check. Roles now have their own channel; the chat itself loads the moment access is granted; the promoted member is told
- [x] Interruptions: a short connection interruption no longer rebuilds the broadcast at once (4-second grace, bids held from the first moment as before); a connected camera sending no picture for 10 seconds is restarted in place (3 tries), and Reconnect now really restarts it
- [x] Solo/Split/Grid: one shared rule draws the windows and tells buyers; Grid shows up to nine (was four, so a fifth camera or Flex guest was left out); Flex guest windows default to Fit
- [x] Buyer layout: rule tests for phone, small phone, phone sideways, tablet both ways, computer, with every chat size — whole picture and every window inside the video section
- [ ] NOT verified on physical devices (cannot be done from this workspace): three real cameras, add/remove while live, moving/resizing at the edges, Solo/Split/Grid on air, buyer view on a real phone, tablet and computer, moderator promoted on a second device
- [ ] Not changed: the picture sent to viewers is always landscape (16:9); an upright phone camera is shown whole with empty sides. Changing that is a broadcast-format decision
- [ ] Windows a host already arranged in an earlier Flex room keep the Fill setting saved with them

# Photos privacy and deletion protection — Owner request Dec 20 2026 22:09 UTC (preview only; nothing published)
- [x] Hidden pictures leave public storage so their direct address stops working (no database change); tested with stand-in storage, not yet on a real picture
- [x] Permanent deletion records: APPLIED LIVE Dec 20 2026 22:31 UTC (migration 0273, Owner-approved, 36/36 rehearsal); existing picture records verified unchanged. Not yet exercised with a real deleted picture

# Live streaming and platform speed — Owner requests Dec 20 2026 15:57 UTC (preview only; nothing published)
Report: docs/verification/live-streaming-performance-2026-12-20.md
- [x] Viewers' video asks sooner and looks up both ways of playing at once; outside-encoder viewers return to the live point after buffering
- [x] Host picture mixed at 30 frames/s instead of the screen's rate; no test opening of an already allowed camera; Flex Live video capped
- [x] Measurements on screen: host under Camera Manager, viewer with ?stats=1 (English only)
- [x] PB Bazaar background check no longer repeats its heaviest read for every product (no database change)
- [ ] Needs the Owner: publish, then the separate-device test with the readouts and the stopwatch method. Live streaming stays unverified until it passes
- [ ] Owner decision (architecture/cost): per-viewer quality for browser broadcasts; lower delay for outside-encoder shows
- [ ] Not started from the authorization file: sized picture versions, page-by-page cached returns, server start-up time, Bazaar title search lookup (database change, needs rehearsal and approval)

# My Purchases & Orders and label prices — Owner requests Dec 20 2026 02:02 / 02:10 UTC (preview only; nothing published)
## Seller tiers and 5% first-time seller offer activated — Dec 22 2026 (Owner, Option B)
- [x] Rehearsal re-run against today's live database: 35/35
- [x] Tier package applied live byte for byte (0281); orders, weekly fee records and existing promotion steps verified unchanged
- [x] Live fee step checked for a real seller without saving anything: $100.00 -> 8% -> $8.00; repeat identical; unpaid re-price keeps the rate
- [x] Real sales priced by the tiers; first-time seller offer 5% for new enrollments (0 earlier enrollments existed; each enrollment keeps its own rate)
- [x] Seller Agreement, Seller & Host Agreement, Important Notice, seller application terms, Seller Fees page, offer terms and banner state the same rules from one source
- [x] Seller Agreement version 1.2 written and asked for on selling pages (the pause before the next sale needs the account step below)
- [x] Hourly tier upkeep and notices job scheduled (24 runs a day)
- [x] Review finding: no seller could be enrolled in the 5% offer. Corrected live Dec 22 2026 as migration 0282 (Owner-approved, 14-check rehearsal, body identical). Self-cancelling live probe: new enrollment gets 5%; 3%, another limit, a later rate edit and a 30-day term are all refused; 0 enrollments and 11 orders before and after
- [x] Owner approved Publish and notify: account step run Dec 22 2026. All 3 existing sellers now require 1.2 review, each has exactly one 1.2 notice, their earlier acceptance records and 11 orders are unchanged, and 16 open Marketplace listings are covered by the enabled purchase/bid/offer pause guards
- [ ] Release to pullbidlive.com: publish requested; deployment and the live fee wording still need confirmation (the first check still served the earlier weekly-rule/3% version)
- [ ] First real sale under the tiers followed from checkout to the fee on the order
- [ ] Weekly VIP review screens are obsolete under the tiers; kept for past weeks, retirement not decided

## Live streaming camera failure (Dec 20 2026)
- Done: camera opens without a microphone, cause-specific camera messages, pre-live check releases the camera, saved/default camera fallbacks, accurate round-refusal wording (bid safety rule unchanged). 4,061 tests pass; simulated-camera browser checks pass.
- Open, needs the Owner: publish, then a real host-to-viewer test on the Owner's computer (Edge) and phone. From this workspace the video service accepted the broadcast request but video could not be carried (network limit of the workspace), so end-to-end video is NOT verified. Live streaming is not marked production-ready.
- Open, needs the Owner: on the Dec 20 test computer the browser reported a microphone but no camera; check the camera is connected and allowed for desktop apps in Windows.

- [x] One list at /orders for Marketplace, Live Auctions, PB Store, PB Bazaar, PB Trade and Local Pickup, read from each division's own records; division, status, purchase date and search filters; PB Hub shown as not open yet
- [x] PB Bazaar test purchase BZ-A4D5FC7BD2 recorded as paid through the existing confirmation step (the test payment notice never reached this app)
- [ ] Owner decision: the test-payment notices of the owner's test account go to another project's address, so PB Bazaar test payments are not confirmed by themselves
- [ ] Marketplace/Live orders carry no stored "test" marker; only PB Bazaar test orders are labelled
- [x] Label prices: package labels from EasyPost and Shippo already print no price (checked on real and test labels)
- [ ] Letter postage prints "Retail $0.78" inside the USPS postage mark; EasyPost documents no setting to remove it — needs EasyPost's answer
- [ ] Real-postage tests of Dec 20: bought outside the app, so no order, shipping-ledger line or tracking record exists for them; purchases totalled $12.32 against the $11 authorized (one $5.77 refund requested)

## Shipping — Owner approvals of Dec 19 2026 13:49 UTC (done in test mode)
- [x] Provider on/off switches stored (migration 0268).
- [x] Seller-owed postage collected from seller earnings, itemized and disputable (migration 0269); Amounts Owed panel and Owner card.
- [x] Tracking notices: signed, once each, delivery confirmed against EasyPost's own record; test-mode address registered.
- [x] No card-count limit on envelopes; seller-facing shipping screens in seven languages.
- [ ] Shipping funds with no postage bought: policy proposed (docs/development/shipping-funds-reconciliation-policy-proposal-2026-12-19.md) — waits on the Owner's decision; no money moved.
- [ ] Real postage: production key, wallet, publish, production tracking address, physical test orders — wait on the Owner.
- [ ] Owner shipping cards (providers, postage, funds) remain English like the rest of the Owner Portal.

# Shipping completion round — Owner directive Dec 19 2026 13:29 UTC (test mode; nothing published; no real postage; no wallet funded; no order or database change)
Report: docs/verification/shipping-completion-report-2026-12-19.md
- [x] EasyPost test-mode checks re-run after the review fixes: 40 of 40 (13:31 UTC); with this round's additions 43 of 43 (13:43 UTC)
- [x] Live shows: "Stiff envelope" package; buyer sees and pays the USPS surcharge once per envelope; each win keeps the package recorded when it was won
- [x] Seller shipping profiles now apply at Marketplace and PB Store checkout: free shipping, spending threshold and promotions lower the buyer's shipping, paid by the seller, recorded on the order
- [x] Faster delivery choices at checkout ask EasyPost first, Shippo second; letter services never offered; a test key never quotes beside a live key
- [x] Independent review of this round: 4 findings, all fixed; full suite 13:44 UTC: 4,008 passed, 9 skipped, 0 failed
- [x] Shipping Center, Owner providers panel and cart checked on a computer and a 420-pixel phone screen, signed in as the Owner
- [ ] Not checked in a browser: the listing form's stiff tick and the Live room's package buttons (the Owner account has no payout connection and no show was started); covered by automated tests
- [ ] Still English only: Shipping Center, Live package buttons, Owner shipping panels
- [ ] Noted, not changed: unpaid Live win PB-001080 shows $0.78 shipping from the show's old price; the card rule charges $0.80 when it is paid
- [ ] Owner decisions and outside answers: provider-switch database change; shortfall recovery from seller earnings (not live, so PullBid Live fronts postage on seller-funded shipping until approved); EasyPost answers (EndShipper, fees, letter refunds, limits); 6-card figure; live keys, notices, wallet, release

# EasyPost primary shipping, Shippo backup — Owner approval Dec 19 2026 12:37 UTC (test mode only; nothing published; no real postage; no wallet funded; no database change)
Scope, verbatim: docs/development/easypost-primary-shipping-2026-12-19.md. Report and production checklist: docs/verification/easypost-primary-shipping-report-2026-12-19.md
- [x] EasyPost quotes and one-time label purchase for orders, Shippo as backup, no duplicate purchase (42 automated tests; 28 test-mode checks)
- [x] Prepaid letter postage for envelopes with eligibility checks; stiff envelopes only get the surcharge; mail scans never count as delivery. Open to Owner/Admin accounts only while postage is test postage
- [x] Refunds by the provider that sold the label; every postage purchase and confirmed refund in the shipping ledger (Shippo purchases were not reaching it; fixed)
- [x] Signed EasyPost tracking and refund notices (not registered with EasyPost yet)
- [x] Owner shipping providers panel on Admin → Shipping health (checked in the preview as the Owner)
- [x] Top-loader rule at checkout (Marketplace, PB Store, accepted offers, Live wins): ordinary letter postage unless the seller marks the envelope stiff on the listing (+$0.49, shown to the buyer); letter only up to 3.5 oz, 1/4 inch (6 top-loaded cards) and under $20
- [x] One letter postage for a buyer's bundled envelope orders; checkout estimates and PB Trade labels ask EasyPost first, Shippo as backup; PB Trade always tracked
- [x] A test key is never used while the other provider is live; shipping alerts to the Owner are now saved (they were being refused); postage above the buyer's payment recorded for review with who owes it
- [x] Dec 19 13:26 UTC: full suite 3,994 passed, 9 skipped, 0 failed; 40 EasyPost test-mode checks passed; independent review: 4 findings, all fixed (refunded trade option cannot buy a label, bundle reconciliation, provider switch checked at trade purchase, stiff tick kept in device drafts)
- [ ] Waiting on Owner approval: release-candidates/shipping-providers (stores the on/off switches; 28 checks). Until then both providers are on
- [ ] Owner to confirm: the planning figure that 6 top-loaded cards is the most a letter envelope holds (two side by side per layer)
- [x] Built Dec 19 13:40 UTC: stiff-envelope package for Live shows; buyer-chosen faster services ask EasyPost first
- [ ] Not run: printing a label on a real order or trade (would change it); the listing form's stiff-envelope tick in the preview (the form is locked for the Owner account there); anything with real postage
- [ ] Needs EasyPost's direct answer: buying postage for independent sellers (EndShipper), production fees, letter refunds, rate limits
- [ ] Before real postage: live keys for both providers, EasyPost notices registered with a signing secret, wallet funded, Owner release setting

# Final launch readiness and completion — Owner authorization Dec 19 2026 03:54 UTC (nothing published; no money moved; no paid service; PB-001079 untouched by this work)

## Picture history: original visibility restored (Dec 19 2026, 04:46 UTC Owner decision)
- [x] 13 recovered earlier pictures (6 profile pictures, 6 store logos, 1 store banner) returned to public; private-storage and deleted pictures unchanged
- [x] Replaced store logos, store banners and cover photos now stay in Photos like profile pictures; owner Hide/Show/Delete on every kind
- [x] Earlier pictures now actually open for visitors (media route authorizes them from their history record); preview check as signed-out visitor and as owner passed
- [ ] Not exercised on a real account: replacing a cover photo, logo or banner end to end (would change a real profile)
- [ ] recover_member_media() in the database still records newly found old files as private; changing it needs a database change

Scope, verbatim: docs/development/final-launch-readiness-authorization-2026-12-19.md. Report: docs/verification/final-launch-readiness-report-2026-12-19.md
- [x] Smart Shipping database change APPLIED (0265) after re-rehearsal; fingerprints of orders, queue and notices identical before and after.
- [x] Unpaid-win recovery database change APPLIED (0266) after re-rehearsal and live-function comparison. Expiry stays off.
- [x] Card-processor check for unpaid-win expiry built, unit-tested and passed 18 checks in payment test mode (account ending cKUh). Independent review finding (close only after every account is read) fixed.
- [x] Viewer statistics: rehearsed (48 checks), APPLIED (0267), shown in Flex and Live Auction summaries. Counts start with broadcasts from Dec 19 2026; signed-in members only.
- [x] Shipping ledger lines from payment (three paths), label purchase, confirmed label refund and full refund; Owner Finance shows line count and unassigned total. No backfill.
- [x] Profile-picture album: replaced pictures stay in Photos for visitors; owner Show / Hide / Delete; picture in use not deletable. Checked in the preview as the Owner and as a visitor (no earlier public picture exists yet to view).
- [x] Seven languages for: picture album, Flex summary and toolbar, buyer camera view, Camera Manager, envelope mailing, Smart Bundles (130 sentences).
- [x] Translated Dec 24: seller phone menu, Flex Insights page, camera status words, Soundboard names (Shipping Center and Live package picker were already done). [ ] Owner Finance stays English.
- [ ] Not built: profile and bundle pricing at checkout; PB Store / PB Trade shipping screens; store logo/banner Community announcements with Visit Store; media audit of messages, notifications, comments, follower lists, search, admin; Flex viewer grid with per-viewer move/pin; tablet Flex layouts.
- [ ] Not done this round: Bazaar supplier sandbox fulfilment run, payout and tax reconciliation runs, staff permission audit, Android/iOS build preparation, the deep security scan (basic scan: no issues).
- [ ] Owner-dependent: real devices (phones, tablets, USB cameras, OBS, Companion Mode, eight-person Flex); one real New York taxed purchase; one delivered sale to bank payout; sender domain for email; app-store builds; postage route; PB-001079's $0.80; expiry activation.
- [ ] Open question to the Owner: whether the 6 recovered earlier profile pictures become public automatically (kept private meanwhile).
- Noted, not changed by this work: PB-001079 shows Delivered since Dec 19 01:58 UTC (the buyer confirmed receipt).

# Flex Live redesign and remaining requirements — Owner directive Dec 19 2026 02:54 UTC (nothing published; no money moved; PB-001079 untouched)
Scope, verbatim: docs/development/flex-live-redesign-remaining-2026-12-19.md. Report: docs/verification/flex-live-and-media-recovery-report-2026-12-19.md
- [x] Historical media recovery APPLIED (migration 0264, Owner-approved): 6 earlier profile pictures and 7 earlier store logos/banners recorded with original dates, all private.
- [x] Owner's Photos shows "Your picture history"; "Post to Community" publishes one picture with its original date, checked like any Community photo, never twice. Seen in the preview; no post was made.
- [x] Flex host toolbar (Mic, Cameras, Guests, Sounds, More) with End Flex apart and confirmed; floating Soundboard / Vault / End Flex buttons removed. Checked on a phone-sized screen with a stand-in live state; no real camera.
- [x] Independent Flex review follow-up: count received Shout Out messages separately from confirmed host earnings; guest history stays Not recorded; wait for session loading; support eight local/remote windows. 32 focused tests passed; signed-in Insights checked read-only.
- [x] Flex summary and /flex-insights; no sales wording or Seller Hub link; "Tips" renamed "Shout Outs"; Boost renamed Promote in Flex.
- [x] Viewer totals no longer shown as 0 when they were never recorded (Flex and Live Auction summaries).
- [x] Participant layout rules for 1-8 (grid, spotlight, guest windows) with tests; guest windows no longer stack after the fourth.
- [ ] Not built: the grid/spotlight/picture-in-picture screen for Flex viewers with per-viewer move, resize and pin; tablet-specific Flex layouts; broadcasting participants marked in the viewer list.
- [ ] Needs a database change (not prepared): saving unique and peak viewers per broadcast.
- [ ] Not built: automatic Community announcements when a profile or store picture changes, Visit Store button on store posts; earlier pictures on a member's public Photos; media audit of messages, notifications, comments, follower lists, search, admin.
- [ ] Not verified: Flex with 2, 4, 6, 8 real participants, rotation, Shout Out and Promote payments, OBS, Companion Mode, any real device.
- [ ] Unchanged and waiting: unpaid-win-recovery (41 checks) and smart-shipping (34 checks) database changes; Stripe check for unpaid-win expiry; postage route; PB-001079's $0.80; translations.

# Remaining implementation, media recovery and consistency — Owner directive Dec 19 2026 02:09 UTC (nothing published; no database change; PB-001079 untouched)
- [x] Review follow-up: Live checkout reopening reuses the first page's expiry and original idempotency key; targeted mocked regression checks added. Real processor check and expiry activation remain blocked.
- [x] Disconnected cameras stay listed; adding a camera never removes them (automated tests only).
- [x] "Media unavailable" on profiles of members without a saved social profile fixed; checked on @MeekM and @TheOnePieceShop.
- [x] Enlarged pictures show owner, type and original date; Photos lists profile picture and covers.
- [x] Seller Earnings Calculator rebuilt on the approved fee rules.
- [x] Sign-up email tests fixed; full suite has no failures.
- [ ] Waiting on Owner approval: media-history database change (27 checks), unpaid-win-recovery (41), smart-shipping (34).
- [ ] Not built: Community announcements for profile and store updates; store media and earlier pictures in Photos (need media-history); media audit of messages, notifications, comments, follower lists, search, admin.
- [ ] Not built: Smart Shipping at checkout, PB Store / PB Trade shipping screens; card-processor check for unpaid-win expiry; translations of the new seller tools.
- [ ] Not verified: any real device, camera, OBS or Companion Mode test.
Report: docs/verification/remaining-implementation-report-2026-12-19.md

# Smart Shipping and Seller Experience upgrade — Owner approval Dec 19 2026 00:51 UTC (nothing published; no database change, payment, postage or refund; PB-001079 untouched)
Scope, verbatim: docs/development/smart-shipping-upgrade-2026-12-19.md and -approval-2026-12-19.md. Report: docs/verification/smart-shipping-report-2026-12-19.md
- [x] Envelope orders never auto-ship: instructions, address sheet (print, download, reprint), explicit mailing confirmation, switch to tracked. Built; screen-checked read only.
- [x] Order stages: Awaiting payment, preparing, label, carrier accepted or mailed by seller, transit, delivered, completed. Built and tested.
- [x] 30-minute unpaid-win countdown; unsafe expiry execution removed after review. Even with the flag on it makes no payment or record changes.
- [x] Package presets, seller profile rules, Shipping Center, Live one-tap picker, Smart Bundles list, Seller Hub order and phone menu, Owner shipping-funds view. Built.
- [x] release-candidates/smart-shipping rehearsed (34 checks); postage provider investigation written.
- [ ] Waiting on the Owner: apply smart-shipping; postage provider; PB-001079's $0.80 and scheduled release; overpayment policy.
- [ ] After the database release: profile and bundle pricing at checkout, product-level assignment, ledger lines from checkout/labels/refunds, shipping notices.
- [ ] Live package prices by real carrier quote (needs a decision: the destination is unknown before the win).
- [ ] Expiry step against the real payment provider; PB Store / PB Trade screens; seller wording in six languages; physical device tests.
- [x] Independent review received: incomplete bundle addresses refused; Live envelopes/profiles require actual item eligibility.
- [ ] Unpaid-win expiry blocked: needs atomic recovery coordinated with payment retries, queue reservations, distinct-show strikes and one buyer notice; isolate and verify before activation.

# Consolidated production fixes — Owner approval Dec 18 2026 23:07 UTC (whole document in scope; nothing published; no real charge, payout or supplier order; PB-001079 untouched)
Scope, verbatim: docs/development/consolidated-production-fixes-2026-12-18.md and -approval-2026-12-18.md
Status words: Built = in the saved code and checked by automated tests or the build; none of it is published. Report: docs/verification/consolidated-production-fixes-report-2026-12-18.md
- [x] A. Live payment: compact card-only form, real decline reasons, several saved cards with a preferred one, in-show recovery. Built; needs a real declined-card test on a phone and a computer.
- [x] B. Unpaid wins out of the cart, Payment Required in My Orders, show name instead of "Bid #1". Built.
- [x] C. Host sound check with "viewers can't hear you · Tap to fix", viewer mute, lower-delay playback settings. Built; needs two real devices.
- [x] D. Bigger, enlargeable phone chat with message times; small Companion Mode label. Built; needs real phones.
- [x] E. Seller Hub: Overview with Action Center, phone section chips, order pictures. Built.
- [x] F. Paid-sale notice, popup, sound, order counter, push. Built; needs one real paid sale to prove the push and sound.
- [x] G/H. One order list with source filter for buyer and seller; progress timeline. Built.
- [x] I. Create Shipping Label first; item check separate with a by-hand choice; More actions menu. Built.
- [x] J. Buyer-paid faster shipping at real rates on real checkouts; label limited to that service. Built; needs one real checkout quote and label.
- [x] K. Gross paid, refunds, net sales, fees and earnings shown apart. Built.
- [x] K2. Tiers replaced the weekly 5%/8% rule (Owner approval Dec 22 2026, migration 0281).
- [x] L. Picture and name changes reach other members' open screens; optional Community Feed post. Built; needs two devices.
- [ ] Waiting on the Owner's release review: release-candidates/auction-win-payment (22 of 22 rehearsal checks) — seller "awaiting payment" notice and no deleting of unpaid wins.
- [ ] New seller and host screen wording in the six other languages (buyer payment, orders and shipping choices are translated).
- [ ] Earlier problem, not from this work: 6 sign-up/recovery email checks in authEmailRecipient.test.ts count two sends instead of one.
- [x] Independent review: restore original international shipping on abandoned upgrades; do not prefer cards awaiting authentication. 69 focused checks pass; full suite 3,759 passed / 6 failed / 9 skipped.
- [ ] Financial release verification: isolated concurrent sale-notice delivery and different-card auction retries; do not treat the review's open questions as resolved. Database changes remain held for Owner release review.

# Financial launch requirements — Owner requests Dec 18 2026 12:59 and 13:05 UTC (documentation only; no Stripe, payout, record, database or publication change)
Record: docs/verification/financial-launch-verification-2026-12-18.md
- [x] Real Stripe notices verified: primary destination 15 events, signature refusal on the published site, environment and duplicate rules.
- [x] Owner's confirmations recorded in the register, release report and checklist.
- [x] Automatic payout control reviewed against the nine requirements; existing system reused, no duplicate built.
- [x] Owner-confirmed Express dashboard features recorded Dec 18 13:19 UTC; independent Instant Payout access and Smart Disputes auto-respond still need verification.
- [x] Hourly read-only monitor approved and scheduled (job 39); live baseline 3 accounts, 0 errors, 0 Stripe changes.
- [ ] First scheduled callback delivery; independent Instant Payout access and Smart Disputes auto-respond verification.
- [ ] Waiting on approval: SELLER_PAYOUT_CONTROL_RELEASED, seller-account notice destination and its secret, sender schedule, LIVE_WITHDRAWAL_SENDER_RELEASED, first real withdrawal.
- [ ] Waiting on approval: $9.50 recorded as not sent.
- [ ] Waiting on the Owner: New York recorded as Registered in the Tax Center; then one taxed checkout.
- [ ] Later: nine performance notices on the payout protection tables (rehearsed database change).

# Coordinated release preparation — Owner request Dec 18 2026 03:05 UTC (nothing published; no live payment, payout or database change)
Record: docs/verification/coordinated-release-2026-12-18.md
- [x] @MeekM: keeps the Admin role and portal tab without a personal code; opening the portal shows the code setup screen; he can set it any time, no Owner step, no release needed for that (codes are live since Dec 10). Rule now tested.
- [x] 100% seller payout rule: prepared and rehearsed (release-candidates/payout-full-release, 35 checks); payout screens follow whichever rule the database runs.
- [ ] 100% rule: waiting on the Owner's approval to apply it with the release. Open question asked: keep the reduced share for accounts with high refund/late rates (kept for now).
- [x] Payout protection under the 100% rule (Owner rules, Dec 18 03:23 UTC): rehearsed as part 2 of payout-full-release (80 checks); seller notice, appeal, Owner/Admin oversight screen and the agreement wording are in preview. Not applied to the shared database; needs Owner approval with the rest of the release.
- [x] Owner decisions Dec 18 03:53 UTC: (1) pause on new purchases, bids and offers on a seller's existing listings until they accept Agreement 1.1 — prepared in release-candidates/seller-agreement-1-1 (33 checks), listing page notice in preview; (2) 30-day protection after an approved payout appeal approved, with documented reviews of serious new incidents — payout-full-release now 105 checks, staff form and seller notice in preview; (3) master register at docs/policy-register/master-register.md (copy in the Owner's Files).
- [ ] All of the above wait for the Owner's separate release approval; nothing applied to the shared database, nothing published.
- [x] Seller agreements version 1.1 (Owner rules, Dec 18 03:35 UTC): one-time acceptance with payout summary built and checked on screen; Sales & Wallet is never covered; database step rehearsed (12 checks), not applied.
- [x] Second review of payout protection: 4 findings corrected (appeal on a replaced level, freeze counts unchanged, insurance claims can be excluded, wording for frozen or staff-adjusted accounts); rehearsal now 87 checks.
- [ ] Owner to confirm: 30-day review period after an approved payout appeal; whether listings already on sale should pause until the seller accepts version 1.1.
- [x] Independent review of this round: 4 findings corrected (reduced sellers never shown "whole order"; notice path waits for a bank payout on its way; failed-payment repeats keyed by the failed attempt; refund safeguard follows the release rule).
- [x] Automatic payouts on request: once payout control is released, new accounts start on request, the monitor sets every confirmed automatic account to on request (waits while a bank payout is on its way) and a provider notice puts a drifted account back. Off until SELLER_PAYOUT_CONTROL_RELEASED is "true".
- [ ] Payouts on request: needs the Owner's approval to release (changes real seller accounts, incl. rlav, still daily automatic at 03:16 UTC) and the monitor schedule.
- [x] Nine Stripe notice types: each has a step; delayed-payment failure now fails the order; two notices for one payment are handled once. Added to the TEST destination (03:15 UTC).
- [ ] Nine notice types on the REAL destination: one step after approval and publication (publish first, so the once-only rule is live before the extra notices arrive).
- [x] $9.50 withdrawal of May 22: provider re-read Dec 18 03:16 UTC — no payout and no transfer of $9.50, balance $0.00. Correction step ("Record as not sent") is in the Owner withdrawals screen.
- [ ] $9.50: the Owner presses "Record as not sent" on the published site after the release (it reads the provider again before changing the record).

# Consolidated final launch integration + activity status — Owner approval Dec 18 2026 00:53 UTC (development and isolated testing only; nothing published, no live database, payment or rate change)
Record: docs/verification/final-launch-integration-2026-12-18.md
- [x] 18. Member activity status: database package rehearsed (release-candidates/member-activity), dot on profile pictures, four-choice privacy setting, live updates, public LIVE badge kept separate.
- [ ] 18. Needs the Owner: approval to apply the activity database change with the next release; two-account test on two physical devices.
- [x] 2. CJ: scan resumed and qualifying products.
- [ ] 2. CJ: test checkout through to fulfillment preparation, supplier ordering off.
- [ ] 3-4. Stripe: payout schedule and notice types re-read; on-request withdrawals reviewed against the saved payout-control package.
- [x] 5. Tax: New York registration read from Stripe (active).
- [ ] 5. Waiting on the Owner: record New York as Registered in the Tax Center (or approve me doing it).
- [x] 6-12. Live: estimated total includes shipping; seller camera names; companion mode (remote control); connecting screen exits; GIF size; camera start retry.
- [ ] 7, 9. Not built: dedicated phone layout for sellers; Turn On Phone Camera in companion mode.
- [x] 8. Multi-device sign-in: signing out on one device leaves the others signed in; Sign out of all devices.
- [ ] 14. Staff separation: release step unchanged; the Admin without a personal code is @MeekM.
- [x] 15. Android internal build instructions and tester checklist.
- [ ] 3. Owner answer Dec 18 01:18 UTC: every seller may withdraw 100% after delivery + 4 hours (the 10/30/70/95% release steps end). Find where the percentages apply; database part needs approval.
- [x] 16-17. Consolidated report, tracker out of 18 and out of 79.

# Launch focus — Owner priority Dec 17 2026 18:12 UTC (no new scope; nothing published, no live change)
Records: docs/verification/launch-focus-2026-12-17.md, docs/verification/owner-checklist-2026-12-17.md
- [x] Tracker: 11/18 systems (Registration added on published-site sign-in records), 67/79 checks unchanged.
- [x] Genuine Stripe test notice for a seller account delivered and applied here (18:18 UTC).
- [x] Seller dashboard with sales checked in isolation (made-up seller, 3 tests); live zero balances are correct.
- [x] Read-only today: tax registrations 0; real seller account on daily automatic payouts; real notice destination sends only checkout completed; CJ access disabled since Dec 16; no open security finding; iPhone editor fix is on the published site.
- [ ] Waiting on the Owner: decisions A1–A5 and actions B1–B8 in the Owner checklist.
- [ ] After A1: publish with the staff separation, re-check roles on the published site, new security scan.
- [ ] After B1: confirm the CJ scan resumed, qualify one product, buy it in a test checkout.

# Launch completion round — Owner approval Dec 17 2026 15:49 UTC (nothing published, no database change)
Record: docs/verification/launch-completion-2026-12-17.md
- [x] 1. Trackers reconciled and saved: 67/79 checks, 10/18 systems (earlier "68" and "11" were wrong); USPS PB-001002 evidence kept; Owner screen shows the official rows and the 18 systems.
- [x] 2. Staff separation: approved for the next release; rehearsal re-run 31/31; staff screens checked for the portal mark.
- [x] 2. Dec 18 2026: staff-privilege-separation applied live (0259) after the Owner published; security scan clean; Owner without the code sees only the code screen. Still open: the Owner's own check with the code entered; Admin @MeekM has no code yet; Moderator and Support accounts do not exist to check.
- [x] 3. Apple sign-in removed from the website (kept inside the iPhone app); iPhone requirement recorded.
- [ ] 3. Waiting on the Owner: Apple Developer credentials for the iPhone app.
- [x] 4. Processing Reserve records settled payments (records only), daily and on request; 12 tests.
- [ ] 4. Not seen with a real payment; records on the published site only after the next release.
- [x] 5. First-time seller promotion worded as delivered sales in seven languages; paid sales hold their place; staff screen shows Delivered / On the way. No database change needed.
- [ ] 5. Not built: a seller-facing progress display for the promotion.
- [ ] 6. Waiting on the Owner: email test and one Google sign-in (steps in the record).
- [ ] 7. Waiting on the Owner: start the two Codemagic builds and install them on real phones.
- [ ] 8. Waiting on the Owner: Stripe "Sellers" test destination, Stream test credentials + two devices, approval of the payout change; CJ product test in Team Testing.
- [ ] Team Testing does not have this round's changes (separate project).

# Consolidated business, financial, legal and platform upgrade — Owner request Dec 17 2026 15:06 UTC (nothing published, no database change)
Record: docs/verification/consolidated-upgrade-2026-12-17.md
- [x] 7. Owner's manual staff-code test recorded. Staff privilege separation prepared and rehearsed (31 checks, release-candidates/staff-privilege-separation); retried payments shown once in the Owner's tax list.
- [ ] 7. Waiting on the Owner: approve the staff separation database change (apply with publication). Still unverified: reason form + opened profile, Moderator/Support on screen. Follow-up: other staff-only records readable outside the portal while the code is unlocked.
- [x] 1–2. Shared list controls; My Orders (search, sort, Pickup/Cancelled/Refunded tabs, purchase date, compact cards, pickup review wording, incoming offers moved to Seller Hub); Seller Hub order and listing search/sort; pickup-only orders can no longer be paid as shipped.
- [ ] 1. List controls still to add: PB Store, live shows, Vault, messages, notifications, payouts history, drafts, admin, Owner Finance; server-side paging for My Orders and Seller Hub; desktop table view; pickup route for accepted offers and auction wins.
- [x] 3. Processing Reserve allocation rules prepared (called by nothing, 6 tests).
- [ ] 3. PB-001002 trace: only possible inside Team Testing (different project). Waiting on the Owner: approval of the exact payment connection; Owner to view the reserve and fee name screens.
- [x] 4. Live "first 3 purchases" note removed.
- [ ] 4. Waiting on the Owner: introductory promotion counts paid sales, Owner's wording says delivered sales (database change). Not done: one source for every repeated rate, effective-dated schedule, receipts and pickup pages reading the fee name, "Platform fee" label for commission in Sales & Wallet.
- [ ] 5. Tax: no new work this round beyond the list fix; exemptions, filing-deadline alerts and historical discrepancy review not started.
- [ ] 6. PB Store / PB Bazaar / PB Hub: not re-audited this round (last changed in 41527483).
- [ ] 8. Store promotional wheel, PullBid-wide promotions, sweepstakes rules: not started. No reward activated.
- [ ] 9. Tracker 67/79 and 9/18 unchanged. Merge into Team Testing not done (separate project; needs the Owner's release step).

# Shipping, payout and Smart Scan completion — Owner request Dec 17 2026 (nothing published; photo addition approved)
- [x] 2. Order card net corrected: Seller Hub order cards left out card processing ($9.50 instead of $8.91); every screen now uses the stored seller amount.
- [x] 2. Reconciliation warning now names the orders and figures behind it; no record changed. Which order causes the $0.50 in Team Testing is NOT known from here (its data is unreadable from this project).
- [x] 3. Smart Scan box follows the carrier (prepared, accepted, in transit, out for delivery, delivered, problem) beside the unchanged preparation evidence.
- [x] 5. Duplicate delivery notice: cause found (order-status step and carrier step both told the buyer); the carrier step now skips the buyer's second in-app notice for the same scan.
- [x] 6. Seller Hub earnings card: total, available, pending, on hold, Request Payout, Payout History (one shared withdrawal step). Seen on desktop and phone as the Owner with $0.00 figures.
- [x] 7. Sales & Wallet explains each held order, expected release, what the seller must do, and the release rules.
- [ ] 1. $0 available on PB-001002: cause not confirmed (Team Testing data unreadable here). Rules say a held order shows its reason under "On hold" in Sales & Wallet; if released at the Starter tier only 10% ($0.89) becomes available. Owner to read the reason on that screen.
- [x] 4. Separate whole-package photo: seller camera step after label verification, adjustable opaque privacy masks, stamp, protected buyer photo, original label retained. Approved additive storage applied; isolated custody/refund/retry checks and synthetic portrait/landscape/desktop UI checks pass.
- [ ] 4. Actual iPhone camera/save and buyer readback on a private test shipment remain unverified; Team Testing is a separate project and does not have these changes.
- [ ] 8. Reviews: form, store display and one-review-per-order rule confirmed by reading code and the database index; NOT submitted on screen. Found: the database lets a buyer review their own order before delivery if they bypass the screen — fix needs Owner approval.
- [ ] 9. Tracker stays 67/79 and 9/18 (docs/verification/shipping-payout-smart-scan-2026-12-17.md).
- [ ] These fixes are in this project only. The Team Testing site keeps the old behaviour until the same changes are made there.

# Post-publication corrections + restricted production testing — approved Dec 16 2026 16:39 UTC (nothing published, nothing switched on)
- [x] 5. $1 test checkout: editor preview address approved for test returns; stuck button fixed; full test payment confirmed on screen.
- [x] Database additions rehearsed (94 checks + simultaneous-payment race) and applied as 0251: access sessions, staff seller rule, production testing limits (off).
- [ ] 1. Scrolling tab rows (built, applied to Founder Management, Seller Hub and portal strips) — check on screen.
- [ ] 2. Private profile lock for staff (built) — check on screen.
- [ ] 3. Content Archive submit step (built); Owner Access Audit Center with PDF/CSV — in progress.
- [ ] 4. Staff seller onboarding: Owner-only approval of staff applications (database done); screens, Management Center / Seller Hub switch, conflict-of-interest checks.
- [x] Dispute safeguard live Dec 16 2026 (Owner-approved, migration 0252): nobody records a first or appeal decision on a dispute where they are the buyer or seller. Switch-off: release-candidates/staff-conflict-guards/recovery.sql. Not yet tried on screen with a real dispute.
- [ ] 6. Production Testing Center, limits enforced at checkout incl. Live Auction wins, REAL PAYMENT warning.
- [ ] 7. iOS app: profile editor opens half off-screen with the left side cut off (Owner screenshot Dec 16 17:02 UTC). Earlier fix did NOT hold on the real device. Find the real cause (WebView, viewport, dialog positioning, transforms, cached files), fix every editor/upload/crop dialog, say whether a new Codemagic build is needed. Not resolved until the Owner confirms on an iPhone.
- [ ] Tests, rules, completion report with activation and manual test steps.

# Launch-blocking fixes from buyer/seller testing — Dec 16 2026 (nothing published)
- [x] Buyer video: viewers now play browser broadcasts over WebRTC with HLS as second route (root cause: the video service serves no HLS for browser broadcasts). Service behaviour confirmed with a temporary channel; picture between two real devices NOT yet seen.
- [x] End Live: Owner/Admin hosts no longer need a staff code for their own show; repeat-safe; waits for a held round; Seller Hub opens on that show's orders, or a summary when there were none.
- [x] Chat: sender sees own message at once, automatic catch-up when live updates drop, Public / Private Team tabs, desktop panel lower-right, phone chat above the controls.
- [x] Host camera: background drawing, automatic camera/microphone/broadcast recovery, pause/resume, front/rear switch, layouts fixed, settings no longer block bidding.
- [x] Stripe verification: started from every seller page, resumes, auto-recognizes, names the reason.
- [x] One full-screen Edit Profile, settings gear, central phone fix for pop-ups; 30 screens swept at phone size.
- [x] Live cards never blank; timeline pictures never use a store logo.
- [ ] Waiting on the Owner: approve removing the test-pattern store logo on @timmy013120; approve a server rule that pauses new bids when the host's broadcast is confirmed down; approve a saved field for personal social links; publish.
- [ ] Device checks still needed (not done here): real buyer + seller on two devices with picture and sound, iPhone/Android app, 2+ physical cameras, USB unplug/replug, keyboard over sheets, long session.

# Current Critical Launch closure — Dec 12, 17:39 UTC
- [x] Fee cap/company absorption; eligible VIP credit funding engine; Marketplace browser/lifecycle; live failed-payment/concurrency; Bazaar after-sale; dispute/appeal/chargeback repairs; seven-language core cart; staff shifts; loaded safe concurrency. See docs/development/launch-readiness-status.md for actual evidence and limits.
- [ ] Internal unfinished acceptance: dispute 48-hour windows; VIP automatic post-credit clawback/genuine funding; full checkout/staff localization; CJ taxed browser cart/fulfillment; actual media/reconnect; saved/social/idle/staff-role coverage and international/parcel permutations. Not Owner decisions, not labelled complete.
- [ ] External gates: legal tax/surcharge/holding limits, reachable matched team webhooks, published carrier verification, Express controls, authorized inbox/OAuth/device/build checks and main security scan. Separate approval for $9.50 correction, acceptance/publication/activation.
- [x] Reproducible release order and inventory recorded; no merge, publication or production change. 76 check rows: 53 pass / 10 partial / 1 fail / 10 blocked / 2 untested / 0 production-ready. Requested 18-category view: 2 complete / 14 partial / 1 failed / 1 blocked.

# Current Founder Program draft work
- [x] Isolated Founder structure, allocation/state/ledger rehearsal, Owner screens and guarded member dashboard.
- [x] Actual Owner PDF/XLSX/CSV downloads, saved report integrity/retrieval and limited access/mobile checks.
- [ ] Launch blocked: legal/tax/funding/provider approvals; complete seller-verification qualification, effective-dated policies, retrospective replay proof, realtime/global search/frame/member exports and full operational acceptance. Detailed scope and evidence remain in docs/development/checklist.md and founding-member-plan.md.
- Program stays OFF. No acceptance, publication, real money or production migration authorized.

- [x] Earnings release connected to shipping holds, recoveries, dispute outcomes and returns (isolated, 82 checks); Shipping Reserve team test records (seed-check 7); saved-item trade and auction-ending alerts (60 checks). Not live.
- [ ] Next: Local Pickup seven languages, Home row of nearby items, safe-exchange map, wallet credit on Live bids; then run team-test-seed.sql in the team copy once 12 paid test orders exist.
- [x] Shipping Reserve dashboard in Owner Finance + isolated shipping-reserve package (37 checks); holds during dispute time and shipping-only offsets in shipping-shortfall-recovery (66 checks). Not live; awaits team test project and Owner approval.
# Continuation — Owner instruction Dec 11 2026 13:03 UTC (whole approved assignment; status board at the top of docs/development/checklist.md)
- [x] Shipping shortfall recovery connected to Amounts Owed in isolation (40 checks); seller page section with Dispute; team guide and checklist written.
- [ ] Waiting on the Owner: the team test project. (Dispute time confirmed: 3 days.)
- [ ] Next here, in order: pickup refunds calling the wallet and penalty steps, commission and processing lines on pickup orders, Vault ownership on pickup completion, timed safety check-ins, wallet credit at checkout and Live bids, Shipping Reserve reconciliation, automatic return of over-recovered shipping amounts, seven languages for pickup pages, then the "In progress" group of the status board.
- [ ] In the team test project once it exists: setup notes, one paid run per division, labels, pickup end to end, record results.

# Unified master assignment — approved for isolated work Dec 10 2026 18:57 UTC (docs/development/master-requirements-registry.md)
Credit limit: up to 50 more from 116 (pause near 66; 72.9 left Dec 10 20:30 UTC). No live database change, paid service, real charge or publishing.
- [x] Work orders filed word for word; registry created with separate Built / Proven columns.
- [x] Approved figures in the app (src/lib/pickupProtection.ts, 17 tests).
- [x] Private rehearsal release-candidates/local-pickup-protection: 185 checks (149 database + 36 through the app's own server code), including a paid pickup completed while new pickups are switched off. NOT applied live.
- [x] Dec 10 20:30 UTC: impact review (IMPACT.md), single server off switch and regression snapshot; Dec 10 22:40 UTC switch-off rule corrected so existing paid pickups finish. Still NOT applied live.
- [x] Built and connected in isolation: Local Pickup Center (/pickup, guided card), Compensation Wallet (/compensation-wallet), amounts owed (/seller/debts), Admin Pickup Protection Center (13 views), Owner pickup finance (Verification Fund, Seller Debt, Compensation Liability, Local Pickup Protection; Shipping Reserve shows "not built"). On screen only the signed-out and "not open yet" states were checked; the signed-in flow is proven through the server code, not by clicking.
- [ ] Next: pickup option on listings + Explore Nearby + Home row, pickup checkout (waits on tax decision), payout/refund code calling debt recovery and wallet, wallet at checkout and Live bids, Shipping Reserve reconciliation, reminders and expiry sweep, simultaneous-request rehearsal, seven languages for the new pages, menu links (after activation), remaining registry items.
- [x] Owner confirmed Dec 10: switching off blocks new pickups only; already-paid pickups finish normally. Handover codes last 15 minutes and are renewable by the buyer.
- [x] Dec 10 23:41 UTC Owner settings recorded (docs/development/unified-master-continuation-dec10-2341.md): check-in 15 minutes early, renewed code replaces the old one (rehearsal now 185 checks), staff-approved extra reschedules, ID reverification triggers, pickup tax rules.
- [x] Dec 11 00:30 UTC (Owner released the whole balance Dec 10 23:53): staff-approved reschedules, ID reverification, private pickup places, listing pickup choice, Explore Nearby, meeting place + address-level tax fixed before payment, reminders and overdue sweep, 16 simultaneous-request runs, Marketplace + Live regression on a copy of the live structure. Seller debt now recovered from available earnings and withdrawals wait until it is cleared (third replaced live step: the withdrawal rule). Rehearsal 271 checks + regression 12. Screens: places and listing choice in Pickup Sales, Explore Nearby, staff reschedule / new-ID-check controls. NOT applied live; signed-in screens still not clicked through.
- [x] Dec 12 (Critical Launch Readiness draft only): payout control built and tested (50 rules checks, 11 genuine test-mode checks), Owner Withdrawal Monitoring page, auditable "never sent" correction rehearsed, live change plan and security release review written (release-candidates/payout-control/README.md). Nothing applied to the app.
- [ ] Waiting on the Owner: confirm Express Dashboard payout features are off for sellers; decide how kept-back earnings are treated within the provider's holding limit; approve the live change plan; final approval of the $9.50 correction; create the team test copy (Remix) and decide how this draft's work reaches it; store STRIPE_TEST_PUBLISHABLE_KEY.
- [ ] Owner informed Dec 11: today's live withdrawal rule does not subtract withdrawals still in progress (two requests can each pass); fix offered, not built.
- [ ] Next, in order: refunds calling the wallet/penalty steps, pickup checkout screens + wallet credit at checkout and Live bids, timed safety check-ins with six answers, Shipping Reserve reconciliation, refresh the live-structure snapshot (Dec 5) for regression, seven languages for the pickup pages, menu links (after activation), remaining registry items.
- [ ] Waiting on the Owner: liveness provider; switching on Stripe Tax (paid) with registrations and the accountant's confirmation for in-person sales; a source for ZIP/city search.

# Private calling and public broadcasting — Dec 10 2026 (docs/development/private-calling-broadcasting-roadmap-dec10.md)
- [x] Broadcast setup error fixed everywhere it occurred (Flex Live, live show camera switch, Seller Studio, OBS Hub) with a guard test. NOT yet proven with a real broadcast and a separate viewer.
- [x] Private calling rules applied live (migration 0188, 136 rehearsal checks) and proven with two real temporary accounts (20 live checks: ring, answer, countdown, hang up, cooldown, history, no live show created, calling service connection per person).
- [x] App: phone/video/history buttons in direct and group chats, incoming-call card on every page, call screen (1–8 people, mute, camera, flip, speaker, add people, voice-to-video with consent, countdown and warnings), floating window, Calls privacy settings, Owner Communication Management (/admin/communications), seven languages. Buttons, history and privacy checked on screen at computer and phone size.
- [ ] IMPLEMENTED, UNTESTED: a real call between two browsers/phones with actual sound and picture, the incoming-call card and ringtone, the floating window, group call with 3+ people, reconnect after a network drop, Owner page on screen (behind the Owner's personal code).
- [ ] Incoming-call alert when the app is closed: sent as a normal push notice only. Locked-screen ringing needs native work (iOS CallKit/PushKit with an Apple VoIP certificate, Android full-screen call notice) and new TestFlight/Play builds — NOT STARTED.
- [ ] Full public broadcast run on each surface (start, viewer sound and picture, viewer count, chat, auction, drop and recovery, end, restart, clean-up) with two accounts/devices — NOT STARTED.
- [ ] Call notices clear on other devices when a call is answered elsewhere; picture-in-picture outside the app on phones — NOT STARTED.

# Authorized execution — Dec 9 2026 05:04 UTC
- [x] Dec 9 07:12: official slogan (seven languages, one source), 539 page sentences translated with a guard test, 132-check responsive pass (one fix), quick security check (one warning left for the owner), group files candidate rehearsed 41/41 with app side built — waiting for owner approval to apply release-candidates/group-media/schema.sql, then send/open a real file on screen with two members.
- [x] Dec 9 07:20: group chat files approved and applied (0155); photo send verified on screen; video/PDF/voice/second member not yet checked on screen.
- [x] Independent continuation P2-07: older-notice paging, loading/error recovery, account/request isolation implemented; two-member-device real read/clear/history/retry checks and seven languages passed; 41 tests. Full notification/provider/native acceptance still open. Calling/automatic activity require reviewed audience/storage work. Official prior finalized development 66.25 / all requests 67.65; current 6.01 provisional gives conservative 73.66, 76.34 before 150. No schema/payment/publication change; exact test notices cleaned and invite disabled.
All five consolidated packages A–E are authorized; original scope stays in docs/development/checklist.md and verbatim directive/protocol/corrections. No new roadmap replaces them. Official starting balance: 172.94. Stop at 150 attributable development credits; additional 10 require explicit approval; maximum 160. No production migrations, financial activation or publication without separate approval.
- [ ] Current continuation: Create shortcuts repaired and scheduling parent/editor navigation verified; all eight action creation acceptance and eligible seller entry remain. Cross-device layout attempt interrupted by beta gate (not verified); continue without bypassing it. Draft release remains metadata-only until private media/composer recovery is completed.
- [ ] A: communication/social, all approved P2 navigation/Home/appearance/search/Create, personalization, Saved/notifications, profiles, drafts (continue all unblocked work).
- [ ] B: all Marketplace/Vault/shipping/offer workflows and isolation evidence.
- [ ] C: full financial/Live verification, commissions/tax/refunds/shipping/reserve (isolated only; separate release approvals).
- [ ] D: remaining Settings/onboarding and every rewards subsystem including seasonal (focused rule audit running).
- [ ] E: official branding, seven languages, premium visual/accessibility/performance pass, security and website/native acceptance evidence.
- [ ] Resume: finish private media/composer integration for the isolated member-drafts candidate; group media/picture/GIF/stickers and existing-Flex chat calling; remaining P2-11 signals/alerts and all B–E work. Exact Community post sharing, group/message search, private hiding, role/description controls and member removal now checked with two members (desktop/420px phone); listing/Reel sharing still needs eligible isolated content. Draft metadata rehearsal: 26 exact SQL checks, concurrency/recovery and 18 actual adapter/API checks; NOT applied, not full draft recovery. Official finalized batch costs 24.57 + 17.35 = 41.92; latest continuation 7.12 provisional, conservative cumulative 49.04, 100.96 until 150; reread final attributable costs. All packages stay open; detailed evidence in authoritative checklist.

# Remaining implementation directive — Dec 9, 02:22 UTC (docs/development/remaining-implementation-directive.md)
- [x] Sections 4–6: Categories out of the top bar; Home, Live, Market, PB Hub, PB Bazaar, Community, Chat, More with names; short live buttons (checked on screen).
- [x] Sections 7–11 messaging: owner approved the "Message rules" card Dec 9 03:16; applied as migration 0153 (identical to the rehearsed file); on-screen run with two test members 14 of 14 with Delete for me and group delivery/read marks live; test records removed, invite switched off.
- [x] On-screen messaging run with two test members: 12 of 12 (Dec 9 03:04). Fixed: new messages now reach the Chat count live (one live connection per kind of record).
- [ ] Live updates candidate: review access rules, then prepare + rehearse adding to live updates: message_requests, posts, account_holds, user_achievements, user_progression, user_reports, disputes, live_bids, stream_chat_settings, buyer_payment_methods, payout_requests, platform_revenue, user_roles, user_blocks, stream_user_bans, hold_recoveries, seller_trust, payout_locks, ai_hype_posts. Needs owner approval.
- [x] Test clean-up (Dec 9 03:38): the temporary test accounts are removed automatically when a work round ends; their follows, welcome messages and notices were removed by id; agreement acceptances and protected message safety copies kept as audit records. Test invite 69e19ea3 is off. Note: 38 older "agent-test+… followed you" notices from earlier test rounds (Nov 20 – Dec 9) remain on the owner's list — outside the approved scope, ask before removing.
- [x] P2-19 PB Arena retirement: owner approved with conditions (Dec 9 03:24); backup confirmed by owner (Dec 8 12:20 UTC) + a copy of every Arena record saved to Files (arena-records-copy); lock applied as migration 0154 (identical to the rehearsed file); after it: 0 write permissions, 11 tables readable, 21 rules kept, record fingerprints identical to the copy; no Arena scheduled jobs, notices, quests, rewards or achievements existed; Arena history, Rewards, Quests, Vault, PB Trade, Collection and Home open normally. Undo: release-candidates/arena-retirement/recovery.sql (deletes nothing).
- [x] P2-17 onboarding: new members go straight to Home; compact black-and-gold banner appears only after exploring (4 kinds of page on the device, or account a day old); link opens the window, never by itself; X or saving removes it on every device (kept on the account); checked on computer + phone with a test member, 6 of 6. Not done: the wider optional window (brands, selling/trading interests, suggested members, notification choices), contextual first-use tips, Help entry for existing members; "saving removes the banner" is covered by the rule and code, not tried on screen.
- [ ] P2-8 remainder: GIFs inside a new Community post and in Live Chat, GIF autoplay preference; listing/Reel share into a group with eligible content; chat calling; a real private-chat sticker/GIF send on screen. Done Dec 9: group picture, stickers, GIPHY GIFs in group and private chats and in comments, group files, group search, post sharing.
- [ ] P2-16 remainder: card scanner add-form draft, cross-device drafts (member-drafts candidate needs private media storage + database approval), video continuation. Done Dec 9: device drafts for posts, listings and Vault items with Your Activity entries.
- [ ] P2-11 remainder: hide on reposts/Reels/products, "show fewer like this", remembered feed and content types, broader learning signals, personalized alerts. Done Dec 9: private "Hide this post" with Undo and settings control.
- [ ] Five-batch continuation (owner Dec 9 12:52): Batch 1 mostly done as above; Batch 2 (P2-13 profile organization, P2-18 rewards audit and repair), Batch 3 (P2-9 Group Flex Live), Batch 4 (Phase 1 checkout/shipping/fees/bulk offers), Batch 5 (security audit, native verification, release packages) in progress — owner raised the limit by 100 (Dec 9 13:33): stop is now 236 cumulative credits. Batch 2 started with the rewards audit (P2-18): repair applied live as migration 0158 with owner approval (Dec 9 13:47) and verified with a temporary member (login + Show up quest, scan saved, bidding streak saved + combo achievement, first follow achievement, cheating calls refused, XP of real members unchanged); test records removed. Daily Crate fix applied live as migration 0159 with owner approval (Dec 9 13:58) and verified: six simultaneous openings by a test member gave one frame prize, shown on screen as today's prize, in the collection and in recent crates; test records removed. A database-wide scan for the same fault found the Collection Reward Wheel (any collectible slot fails and undoes the spin): fix prepared in release-candidates/collection-wheel-repair (18 private checks, one clause changed) and waits on SEPARATE owner approval; the crate screen now shows a countdown to 00:00 UTC, the collection, recent crates and recovers today's prize after a lost reply. P2-18 Rewards is DEFERRED at the owner's request (Dec 9 14:06 UTC), not completed: no further reward work or approval requests (the wheel fix stays parked) until the owner's separate redesign; applied fixes and member progress stay. P2-13: About section now shows store rating, shows and owner-only interests (verified on phone width); still open: pinned/featured review, section customization, native acceptance. Scanner for shipping: matched scan on a real paid order still to verify. P2-9 chat video calls built on existing Flex rooms (button, call cards, Private/Everyone for groups) and verified for the Everyone audience; WAITING ON OWNER: Cloudflare signing key for private rooms; needs database approval later: Followers audience, audience change, skip private rooms in the follower live notice.
- [x] Dec 9 15:15 UTC: Phase 1 Commerce package applied live as 0161-0174 with owner approval (reserve off, seller-paid processing unused); owner pages verified on screen. Still open: address validation for buyer-chosen shipping, Trending manipulation testing, fee reconciliation with Stripe, end-to-end offer/hold/payment runs (need an isolated environment), listing-availability and the rest of offer-security-patch (separate approvals), Protection Reserve activation and seller-paid processing (separate approvals).
- [x] Dec 9 15:30 UTC: delivery address carrier check (United States) on the address form in Settings and the cart: unknown address shows a note + Save anyway, corrected address offered, never blocks when the carrier gives no answer; verified on screen at phone width with a test member (4 checks); also fixed the form wiping typed text on a session refresh. Not done: addresses outside the United States, re-check at payment, the cart copy of the form not tried on screen.
- [x] Dec 9 15:40 UTC: Trending anti-gaming rules: an item needs interest from at least 2 different people (setting minPeople; owner asked, 2 in use until answered), suspended accounts count nothing (Trending withheld if that read fails), cancelled orders don't count, newest activity read first; 12 rule tests. Not proven with real activity (1 offer this week, no eligible listing); the Home request itself was not observed.
- [x] Dec 9 15:55 UTC: Trending Marketplace priority (owner rule): paid promotions, then free promotions, then organic (2+ people), same order on Home and Marketplace Trending (View All); labelled Promoted; sold/closed dropped whatever promotion time is left; 9 rule tests + on-screen check with stand-in promotions (no real promotion or eligible listing exists today). Organic stays in engagement order (not rotated). General Marketplace feed keeps its 10% Sponsored rule.
- [x] Dec 9 15:58 UTC: nightly Stripe check now compares recorded card processing with the fee Stripe actually took, per charge, and raises an alert on a difference over 2 cents (alert only, no amounts changed). Rule tests pass; NOT proven on a real payment (no charged order exists). Legal review of seller-paid processing stays with the owner.
- [ ] Dec 9 16:00 UTC: correction - offer-security-patch is ALREADY fully live (all 11 parts, 0146-0151, Dec 9 00:25-00:36); nothing of it remains to approve. Listing-availability candidate still valid (live search hash 98e15872 unchanged), approval card open. Protection Reserve: live but off (10%, no start, 0 entries), no Owner screen exists yet to switch it on or record funding - owner decision card open. Seller-paid processing: 0 orders use it; waits on owner legal review + real seller sales release. Stopped near the 236 checkpoint.
- [x] Dec 9 16:00 UTC: listing availability fix applied live as 0175 with owner approval (search function only; body identical to the rehearsed candidate).
- [x] Dec 9 16:05 UTC: correction - the Owner-only Protection Reserve page ALREADY EXISTS (/admin/owner/protection-reserve, linked from Owner finance; switch on + share, record money moved, use funds, history, CSV). Verified on screen as the Owner against the live database: loads, says not switched on, all sections present, switch-on disabled without a reason, fits 390px; visitors refused on the Owner steps and the ledger. Nothing submitted - switching on is the Owner's own action. Limit raised to 286 by the owner 16:02 UTC.
- [ ] Owner decision Dec 9 16:00 UTC: seller-paid processing (Marketplace + Vault sellers absorb card processing, no buyer processing/platform fee) stays prepared but DISABLED until the owner confirms legal and Stripe compliance; commissions, payout tiers and accounting unchanged; Live Smart Checkout keeps its own rules. Waits on the owner.
- [ ] Dec 9 16:05 UTC: owner chose an isolated copy; draft "Offer and payment screen runs" started (8 on-screen runs: offers, counteroffer, hold/double-sale, buyer cancel, test payment, Vault offers + privacy, bid lock, permanent history; ~30 credit cap; must stop if its database is not isolated). Waits on the draft's report; nothing from it reaches the main project until accepted.
- [ ] Owner priority Dec 9 14:47 UTC (Commerce and Shipping, Phase 1): buyer-selected + combined shipping; Marketplace/Vault offers and counteroffers; inventory locks/double-sale prevention; Vault privacy + bulk offer controls; cart/checkout; cancel + repost; seller processing fees + reconciliation; Protection Reserve; Recently Sold + Trending. Reuse prepared candidates (master-platform, recently-sold, offer-security-patch, listing-availability) and their evidence, no repeated audits; group database approvals where safe; keep the 236 stop; Rewards stays deferred; do not publish.
- [ ] Next unblocked, in order: P2-11 exclusions (account-saved, no database change), P2-16 drafts, P2-13 remainder, P2-9 Group Flex Live (P2-18 rewards deferred by owner; P2-6 live), P2-14 remainder, P2-5 remainder, Phase 1 remainders, payment-dependent runs (section 12), design pass, translations, final verification.

# Active approved roadmap — Dec 8, 20:12 UTC
- [x] Preserve the complete original Phase 2 work order and final clarifications in docs/development (verbatim).
- [x] Reconcile the existing 17-item Phase 1 work with the 20-item Phase 2 checklist: docs/development/checklist.md.
- [x] Stage 1 development: Break Wheel part 11, protected app controls and secure feature-disable added; eleven-part SQL rehearsal 400/400, application tests 2,141 passed / 9 skipped.
- [ ] Stage 1 final end-to-end readiness: requires a private isolated app/backend for authenticated draw → UI readback; nothing live applied.
- [ ] Stage 2: finish Phase 1 outstanding workflows and integration evidence (see master checklist).
  - [x] Checklist reconciled with the owner's Dec 8 20:48 corrections (homepage sections, notification categories, Saved, drafts, Rewards repair, Arena scope).
  - [x] Marketplace counteroffer screens (seller Counter, buyer answer, countdowns, history).
  - [x] Vault offer negotiation screens (make, answer, counter, withdraw; item and whole collection).
  - [x] Vault offer payment code: server-created order at the agreed amount, cart entry, checkout check, buyer cancel, timed release (untested end to end).
  - [ ] Isolated environment (draft with its own test database): apply candidates there, run buyer and seller workflows signed in, report defects back. Never accept that draft into the project.
    - Draft "Phase 1 buyer and seller workflow verification (isolated)" (drft_01m9bqv9tnepwvnret5wng1ekg) started Dec 8 21:10 UTC from the previously saved version: it has the counteroffer and Vault offer screens but NOT the Vault payment code saved after it. Refresh it once this work is saved, confirm in the drafts list that it uses its own test database, then have workflows B–D rerun.
  - [ ] NEXT in main: cancel-then-repost all-or-nothing database step (candidate + rehearsal), bulk Vault offer save rehearsal, Vault hearts notices, Live Smart Checkout payment connection, address validation, seller-paid fee reconciliation, Vault restore staff screen, Admin filters/exports, Recently Sold screens.
  - [ ] Then: Vault hearts notices, Live Smart Checkout, address validation, seller-paid fee reconciliation, cancel-then-repost dialogs, Vault restore staff screen, Admin filters/exports, Recently Sold/Trending screens.
- [ ] Stage 3 (now in parallel with Stage 2, owner adjustment Dec 8 21:14 UTC): implement all Phase 2 requirements; request approved logo artwork only when reaching #20.
  - [x] #1 Hero moved to the Marketplace with its search, six divisions, Explore PullBid Live, figures and streak (smart search waits for #5).
  - [x] #2 Phone bar Home/Live/Market/Community/Chat/More, grouped More menu, phone chat and help buttons no longer float; dedicated Pinned Favorites, Your Activity and Protection pages exist (remaining scope is itemized below).
  - [x] #3 Home (superseded Dec 8 22:32 UTC): NINE titled sections — Stories, Community, Trending Marketplace, Live Now, Marketplace, PB Hub, Recently Sold, Recommended For You, Public Vault; empty sections stay with a short note; Reels inside Community; View All, Customize Home (account sync pending database approval).
  - [x] PB Store renamed PB Hub in all wording members and staff see (internal names and /shop address kept; database-produced messages wait for the approval package).
  - [ ] Owner priority Dec 8 22:32 UTC — pages first: Notification Center and Universal Saved Center are Partially Implemented (Dec 8 23:10; remaining actions/sources and isolated tests on checklist); Settings & Privacy Center, Universal Create menu, Group Messaging, then a visual consistency pass over every page; backend integrations and testing after.
  - [x] Dec 8 22:47 UTC: compact Live Now row, Recommended across seven kinds, branded beta-check loading screen, sample-content review mode (/?sample=home, development only), repost rule + investigation.
  - [x] Dec 8 23:25: Settings & Privacy Center (searchable, five groups, Blocked accounts, Policies; eight entries shown not available yet) and gold Create menu (eight options, seller-only ones hidden from non-sellers, Group Chat switched off) — both Partially Implemented.
  - [x] Dec 8 23:40 (owner correction 23:26 — complete features, not screens): account saving for layouts, pins, collections, recent searches and history built with no switch and tested in isolation (release-candidates/member-account-sync, approval package entry 1) — awaiting owner approval to apply. Exact 37-item status with effort is in docs/development/checklist.md.
  - [ ] NEXT, finish started features first: Saved Center Save buttons + lists for PB Hub, PB Bazaar, Vault, PB Trade, posts, Reels (storage already tested); Settings & Privacy unavailable entries (muted accounts, sessions, deactivation, data requests…); Do Not Disturb in delivery; Your Activity drafts; seven languages for all Phase 2 wording; then Group Messaging. Database parts: prepare + isolated test without asking, add to the approval package.
  - [ ] Home: verify with eligible activity in the isolated environment; excluded-topics setting; first-published-date database candidate; Reel pictures in Recommended.
  - [x] Owner colour decision Dec 8 22:59 UTC: keep green buttons/prices and gold accents only until a later owner decision.
  - [x] #4 first part: Appearance & Layout page with Home order/visibility/Restore Default (device only).
  - [x] Dec 8 21:33 clarifications saved verbatim; Stories row above Community (gold rings, in Appearance & Layout); Reel previews with their own video picture, deep link to the Reel, author picture and real counts; dedicated /offers and /protection pages.
  - [ ] Outstanding from the clarifications: account sync of layouts/navigation/pins and Saved Center collections, remaining Your Activity and Saved Center sources, centralized Settings & Privacy, real-bid and notice-action isolated checks, native iOS/Android verification of everything.
  - [x] Dec 8 21:55: Reel stand-in picture; open bids on Bids & Offers; Protection page with in-force policies + register; account layout table candidate (25/25 isolated, in release-candidates/phase-2-platform/APPROVAL_PACKAGE.md, NOT applied); phone bar shortcut chooser; Pinned Favorites.
  - [x] Dec 8 22:05: Smart Search suggestions (Global in top bar, Marketplace in hero: products, categories, brands, stores/members, live shows, recent searches, typo correction, ranking); Live Auction bids on Bids & Offers; computer top bar chooser; More menu ordering.
  - [ ] Listing availability: Preview readers now recheck closed/sold states; permanent search-function correction in release-candidates/listing-availability passed 37/37 isolated checks with rollback proof and is in the Phase 2 approval package, NOT applied to the shared database.
  - [ ] NEXT Phase 2: stored Reel thumbnails (owner Dec 8 21:58: generate and store; stand-in is fallback only); #16 Your Activity remainder; #12 Saved Center remaining sources/alerts/sync; #14 Settings & Privacy hub; #5 remainder (trending searches + database typo tolerance need approval; Vault/community content in Global Search; Back keeps filters); #6 activity posts; #7 Notification Center DND/personalized-alert and isolated-action remainder.
  - [ ] Waiting on owner: Break Wheel approval card inside the isolated draft; In the draft still to verify: homepage sections with eligible test activity, bids list with real test bids, two-device layout sync, Reel picture in real browsers/native.
  - [ ] Isolated draft is waiting on the owner's approval card for the Break Wheel step on its own test data.
- [ ] Owner priority Dec 9 00:06 UTC: functional implementations, backend integrations, database requirements and security protections FIRST; translations after core functionality works (existing seven languages preserved; Phase 2 wording is prepared with tx() in src/lib/phase2Text.ts and falls back to English until the six translation files are added). Website readiness for beta testers first; native iOS/Android verification tracked separately.
  - [x] Settings & Privacy: sign out of other devices, muted accounts, privacy dashboard, data request (Dec 9 00:20)
  - [ ] Settings & Privacy: account deactivation, unfamiliar login alerts, Flex Live preferences (need database candidates)
  - [x] Notification Center: Do Not Disturb (verified signed in)
  - [x] Saved Center: Save on all six divisions; post save verified
  - [ ] Saved Center: see Reel, PB Hub, Vault and trade saves with real items (none exist in live data)
  - [ ] Translation follow-up: wording held in module-level lists (favorites UNSUPPORTED, MyListingOffers, VaultOffersPanel) must be read at render time
  - [ ] Group Messaging (database candidate, isolated test, approval package)
  - [ ] Translations of Phase 2 pages (six languages) + test that every tx() sentence is translated
- [ ] Stages 4–7: feature freeze, final security audit, full QA, documentation/native/launch packages.
- Production publication, shared database changes, real payments and store releases require separate Owner approval.
- Earlier snapshots below are historical; resolved decisions are superseded by the authoritative work orders and master checklist.

# Master to-do list (Nov 21, 2026)
1. [x] Social Stories: videos + multi-item sequences, stickers/text, full-screen viewer (hold to pause, swipe between people), replies to DM, viewer list — needs database approval
2. [x] Story Highlights under profile bio (create, name, cover, reorder, delete) — needs database approval
3. [x] Story privacy, report/block, notifications on reactions/replies; test on phone + desktop
4. [ ] Test single listing with multiple photos on the selling page
5. [x] Live auction queue items: require 2-10 real photos (no AI) — enforced in the app and photo list stored (0108, Dec 1); database-level rejection (scripts/queue-photos/enforce-after-publish.review.sql) waits until after publishing
6. [x] Remove AI card-image fallback from Vault card adding (keep "AI visual" label only for existing Vault images) — verified in code Dec 1
7. [x] Fix notification pop-up covering bulk-listing buttons on phones — pop-ups sit at the top; verified in code Dec 1
8. [ ] Trade final receipt fix (achievement reward) — on hold, you chose to keep database unchanged
9. [ ] Open listing boosts to all sellers (currently staff-only while Stripe is in test mode)
10. [x] Seller payout protection (10/30/70/95% at 0/50/75/100 deliveries, 4h after carrier delivery, first-5 screening, audited holds) — Nov 30
16. [ ] Decide when the unreleased part of each order (e.g. 90% for new sellers) becomes withdrawable — waiting on your answer
11. [ ] Shopify live carrier-rate test at checkout
12. [ ] 90-day automatic purge of deleted posts/Stories
13. [ ] Tours in other languages (English only today)
15. [ ] Check Stories/Highlights on a real member profile page (test accounts' names can't open a profile)
14. [ ] Publish — only when you authorize it

# Current work

## Emergency security package, extended (Dec 8, 20:00 UTC) — ready for owner approval, NOT applied
- Ten parts in release-candidates/offer-security-patch (README has the list, proof, release order, recovery). Rehearsal: 362/362.
- Added on the Owner's decisions: 06 redraws (Owner/authorised Admin only), 07 server-side prize wheel (+ retires faulty wheel rule), 08 cancellation requests, 09 receipts, 10 giveaway prize orders.
- App (Preview): wheel SPIN/result via database, host redraw request, Admin → Giveaway Redraws.
- Open: signed-in screen testing after approval; break wheel (host-side pick) not yet covered; nine isolated payment tests need a private backend (draft with its own database).
- Still open from the 17-item package: counteroffer and Vault offer screens, Vault offer payment, Live Smart Checkout, address validation and buyer-selected shipping, Stripe fee reconciliation, late-payment refund check in Stripe test mode, cancel + separate repost, Vault restore staff screen, Admin exports, Protection Reserve dashboard, Recently Sold/Trending screens, policies and handbook, cross-device testing.

## Emergency security patch (Dec 8, 19:15 UTC) — ready for owner approval, NOT applied
- [x] Five independent parts in release-candidates/offer-security-patch: offers, bids, giveaway winners (database draw + permanent record), Live tips, insurance claims
- [x] Offer lengths fixed to 1, 2, 6, 12 or 24 hours (no 48-hour policy); isolated rehearsal 133/133 incl. undo that deletes nothing
- [x] Giveaway Draw button uses the database draw in Preview and falls back only while the patch is not applied
- [ ] Waiting on owner: approval to apply (part 3 goes together with publishing)
- [ ] Waiting on owner decisions: who may authorise a giveaway redraw; whether prize wheels must be drawn by the database; guards for cancellation-request records and Live sale receipts
- [ ] Existing fault (not security): giveaway prize order is refused by an order rule; needs a small database fix with approval

## Production recovery plan (Dec 8, 19:15 UTC) — rehearsed, NOT applied
- [x] recovery.sql switches each feature off without deleting or changing any record; recovery-undo.sql switches it back on
- [x] Full destructive undo now refuses to run once records exist (rehearsal only)
- [x] Rehearsal 436/436: 21 record tables unchanged row for row, in-flight accepted offers still payable, late payments still recorded, live payout check restored byte for byte

## Integrations after rehearsal (Dec 8, 19:15 UTC) — Preview only
- [x] Late-payment refunds connected to payment notices (one refund per payment, completed only on Stripe confirmation) — switched OFF until owner approves LATE_PAYMENT_RECOVERY_RELEASED and the database step 08b
- [x] Auction bid protection on the listing page: offers and trades close at the first bid, seller cannot accept an offer on an auction with a bid (database rule 12 still waits on approval)
- [ ] Refunded Vault item restoration: database rules rehearsed; staff decision screen not built
- [ ] Late-payment recovery not yet exercised with a real Stripe test payment

## Master Platform Improvement — 17 items (Dec 8, 18:00 UTC) — preview only, nothing live changed
Status key: [x] built and tested in isolation, [ ] not finished. Full report in Files: PullBid-Live-Master-Platform-Status-2026-12-08.md
- [ ] 1 Buyer-chosen shipping service — existing chooser kept; address validation and rate-quote data review not done
- [ ] 2 Buy Now / Offer / Auction together, shared hold — database change rehearsed in every direction; waits on approval
- [x] 3 Clickable products in cart
- [x] 4 Public Vault discovery on homepage
- [ ] 5 Vault financial privacy — database lock rehearsed; owner screens read through the owner-only path; trade builder, trade discovery and trade records no longer send the other member's values (owner decided Dec 8: hide all); waits only on approval to apply candidates 01 and 11
- [ ] 6 Individual and whole-Vault offers — offer, counter, hold, payment order, expiry, cancel and failure rehearsed; screens and the card-payment connection not built
- [x] 7 Vault tab on profiles
- [ ] 8 Vault hearts and notices — rehearsed; buttons wait on approval
- [ ] 9 Seller-paid processing — test payments only; seller-paid orders now must balance to the exact cent; actual Stripe fee reconciliation and legal review of surcharge rules not done
- [ ] 10 Live Smart Checkout — rules only; not connected to card payments
- [ ] 11 Protection Reserve — rehearsed; stays off until owner switches it on
- [ ] 12 Owner-only reserve dashboard — page built; not viewed signed in as Owner
- [ ] 13 Bulk Vault offer management — screen built; saving not rehearsed
- [ ] 14 Seller Hub Offers & Sales — built; counteroffer buttons (seller and buyer) and history view not built yet
- [ ] 15 Unpaid cancel, then repost — buttons now closed by a server setting; the all-or-nothing database step is not written
- [ ] 16 Platform-wide Recently Sold — rehearsed incl. Vault offer sales and no duplicates; waits on approval
- [x] 17 Platform-wide Trending
- [x] Counteroffers (Dec 8, 17:44): database side rehearsed for Marketplace and Vault (same buyer-chosen length restarted, supersedes the offer, notice with price and expiry, no hold until accepted, acceptance holds and starts 30 minutes, permanent history for both sides)
- [x] Isolated rehearsal: release-candidates/master-platform, ten changes, 300/300 checks incl. nine simultaneous-action checks and full undo
- [ ] Policies, agreements and handbook reconciled
- Owner decisions: 1–2 cards stay $0.80; Live 2% fee removed with Smart Checkout; Recently Sold shows paid sales at once; counteroffer restarts the buyer's chosen length
- Decided Dec 8: trade partners never see each other's values, comparisons or fairness indicators (app done in Preview; database candidate 11 rehearsed, 319/319, not applied)


## Idle time tracking (Dec 7, 13:30 UTC) — APPLIED live Dec 11 2026 (0196 + 0197) together with activity tracking
- [x] Idle rules, calculations, updated notice (version 2), idle detection on timesheet pages, personal and Owner idle reports
- [x] Database candidate release-candidates/staff-timesheets-v4-idle: isolated rehearsal 325/325; app tests 1,975 passed
- [x] Preview render checks before Owner clock-in plus isolated desktop/phone screenshots; later live checks stopped on detecting an active Owner shift (existing reporter may write interaction minutes)
- [x] Owner approved Dec 11 2026: steps 4 and 5 applied live; everyone re-acknowledges the updated notice before their next clock-in
- [ ] Owner to check the activity screens once signed in behind the staff code (not yet seen working with real data)
- [ ] Hosted isolated browser-to-server-to-database idle flow, multi-tab/offline/phone-sleep tests: blocked on a separately isolated backend; no real-employee test records allowed
- [ ] After separate release approval: first actual idle period read back from a real working shift

## Platform-wide redesign (Dec 6, 19:30 UTC) — preview only, not published
- [x] Shared design kit (panels, page headers, cards, chips, 2/3/4/5 product grid)
- [x] Community Feed three-column layout, story cards, Discover drawer on phones
- [x] Discover Live hub (tabs, filter bar, featured stream, Go Live card, upcoming shows, categories)
- [x] Personal profile dashboard for every account + owner-only analytics
- [x] Seller storefront header, compact owner toolbar, wider catalog
- [x] Homepage: featured live banner, compact empty states, aligned feed controls
- [x] Own header + panels on 34 member pages (Vault, Seller Hub, Marketplace, Bazaar, orders, cart, messages, settings, support, trades, communities and more)
- [x] Dec 6, 21:00 UTC: Story Studio (type on the story, repeat stickers, recent/favourites, drag/resize/rotate, drawing, background, layers, undo/redo), faster posting with real progress and retry, Story viewer waits for the picture
- [x] Reels page (/reels) from member videos; profile Manage menu and shortcuts; All / Marketplace / PB Bazaar switch on category pages
- [x] New headers on admin tools, seller tools, retail cart/checkout/orders, grading, collection, community page, onboarding, reset password; policy pages with a document list
- [ ] Post a real story from the new Studio on a phone (not posted in testing, to keep test content off the live site)
- [ ] Still on their earlier layout: live room, Live Studio, OBS hub, message thread, sell form, product detail internals, Seller Hub inner tabs, sign-in page (left untouched on purpose), owner finance, PB Store front page, tutorials, quests
- [ ] Reels: no dedicated video editor (trim, filters) yet; videos are posted from the profile
- [ ] Not built (needs owner decision / data): saved posts, profile views and reaction totals, public interest tags on profiles, store collections, favourites-based "Popular" ranking
- [ ] Needs database approval before it can work: Recently Sold on the homepage, staff monitoring collection
- [ ] Owner review in preview, then publishing approval

## Rehearsals and preview checks (Dec 6, 17:31 UTC)
- [x] Staff-monitoring candidate (3 tables, owner-only, append-only): isolated rehearsal 89/89. Not applied; no collection.
- [x] Recently Sold projection candidate: isolated rehearsal 30/30. Not applied; homepage unchanged.
- [x] Preview checks: guest, stand-in posts, owner page; full suite 1,813 passed.
- [x] Google sign-in traced; plan in .lovable/reviews/google-oauth-resolution.md.
- [ ] Waiting on owner approval: apply staff-monitoring schema; apply Recently Sold function + wire homepage; Google Client ID field change and iPhone browser-flow switch; publish.

## Three selected security findings (Dec 5, 23:33 UTC)
- [x] Rechecked existing grading registration race fix and added stale-owner-write regression coverage; 21 focused tests pass. Source finding marked fixed; hosted grading release remains held.
- [x] Rehearsed held address (52/52) and certificate (23/23) candidates again without touching the shared database. Live policies confirmed unchanged by read-only inspection.
- [x] PSA arbitrary-record access (Dec 5, 23:38 UTC): lookups now require the caller's own Vault card, reuse the owner's saved record for 24h, and return only the summary; 16 tests pass. No PSA key is installed, so the hosted function makes no paid calls. Grading release and the 10/hour, 30/day limits still wait for owner review.
- [x] Address enforcement activation: column lock switched on live Dec 16 2026 (migration 0243, Owner request); verified by database permissions and tests, not yet seen on screen as a seller.
- [ ] After the next publication: remove the two bridge read rules from 0241 (group size setting, live-show boost allowance) that only the Dec 12 published screens still need.
- [x] CJ lookups: 120 per staff member per hour (Owner, Dec 16 2026), migration 0244 after a 17-check rehearsal; not yet tried on the supplier screen.

## Profile follower lists (Dec 5, 22:11 UTC)
- [x] Added Followers / Following pop-ups with linked usernames and photos through existing privacy-filtered reads; four tests pass, real-owner desktop/phone lists and profile navigation verified. No database changes or publishing.

## Selected security fixes (Dec 5, 18:53 UTC)
- [x] Preview code: prevent staff self-clearing buyer restrictions; reject narration voice path injection; regression tests added.
- [ ] Seller approval enforcement, wheel reward authority and Bazaar pricing authority: require specific shared-database approval and isolated rehearsal.
- [ ] Live-start push/email content: existing sanitization is present; confirm whether to replace seller-written titles with fixed wording.
- [ ] Private Flex revocation: immediate revocation requires a different delivery authorization design; approval needed.
- [ ] OBS status ownership: permission hardening must preserve pre-show OBS checks; shared credential protections need specific approval.
- [ ] Activate fixes on hosted endpoints: requires publishing/deployment authorization; nothing deployed in this request.

## Dec 5 follow-ups (owner request, 14:52 UTC)
- [x] Check Admin → Suspensions usernames open the right profile and Lift/ban controls still work (phone + desktop, sample data, nothing written)
- [x] Tracking numbers sellers type in never got carrier updates — fixed in the app (not published)
- [ ] OWNER: switch shipping service to a live key and set up its delivery-update link (signature or link token) before real sales
- [x] Walk the main buyer and seller flows on a phone-size screen (15 screens OK; beta-screen field labels fixed)
- [x] Report: fixed / passed / unresolved / live changes needing owner approval

## Fix-everything pass (Dec 5, 2026, afternoon)
- [x] Admin Roles tab: every username opens that exact person's profile (resolved by their account, not the typed name); loading, error and missing-profile states; View activity and role controls unchanged. Checked as a separate admin at desktop and phone size (owner, two admins)
- [x] Alerts to other members (bids, offers, offer answers, orders, cancellations, payment reminders, live co-host/collab invites and requests, shares, shout-outs) were silently refused for non-staff; now sent by the server after it re-checks the real record. Offer alert checked end to end with two test members
- [x] Story Highlights failed to load on every profile (looping read rule) — fixed in the live database (0132, owner-approved); rollback in release-candidates/story-highlights-recursion
- [ ] Owner-side live checks of the alerts on a real show (needs a live show)

## Coordinated completion pass (Dec 5, 2026) — report in Files: PullBid-Live-Completion-Report-2026-12-05.md
- [x] Walked 89 pages signed in and 39 signed out, at desktop and phone size; no crashes, no sideways scrolling
- [x] Fixed: public Status page showed "Major outage" to every visitor; seller packing queue never loaded (and would have listed unpaid/cancelled orders); Vault totals overlapped on small phones; visitors hit refused requests on Home, Discover, listings and feed; demo accounts showed on Discover; site title and installed-app name said "Live Card Auctions"
- [x] Shopping flows checked without paying: Bazaar add to cart, cart, sign-in gate, Buy Now to address step, search, Marketplace Buy Now sign-in prompt
- [x] Store assets: 5 of 6 iPhone (1320x2868) and Android (1080x1920) screenshots from real screens, new Play feature graphic
- [x] Phone build setup: Android camera/microphone/notification permissions added to the build, iPhone permission wording made multi-category, export-compliance flag set
- [ ] Sixth store screenshot (live auction) — needs a real test show with two people
- [x] Owner-approved safety change applied Dec 5 03:03 UTC (0128): five internal database actions refuse visitors and members (four confirmed refused from outside, grants read back, no dependent rules or member-run functions); rollback in release-candidates/security-rpc-grants
- [ ] Same gap, smaller: sweep_stuck_auctions is callable by anyone; needs a staff check inside the function (database change, needs approval)
- [x] Seller Store dashboard product list timed out and then said "No products yet"; now loads 50 at a time with a retry message
- [ ] DECISION NEEDED: staff Bazaar catalog list still times out at 6,826 products (release-candidates/bazaar-catalog-speed)
- [x] Job 35 financial reconciliation first run succeeded 03:15:08 UTC (0 orders to scan, 0 alerts)
- [ ] Verify job 36 Stripe reconciliation first run (04:00 UTC); old 14/15 retire only with owner approval
- [ ] Publish this pass — only when the owner authorizes it
- [ ] Owner items: Google Play upload credentials for automatic upload, reviewer demo account, monitored support email, PB Bazaar Direct shipping and return policy text, decision on iPad

## End-to-end QA audit (Dec 5, 2026) — report in Files: PullBid-Live-End-to-End-QA-Audit-2026-12-05.md
- [x] Private-show chat fix applied (0130, owner-approved): 79 throwaway-database checks, 17 live checks; visitors still locked out of all chat
- [x] Self-approval fix applied (0131, owner-approved): members can no longer approve/verify themselves or edit protected account fields; 18 throwaway + 22 live checks
- [x] iOS Build #38 cause fixed in scripts/ci-install.sh (npm skipped Bun's setup script); reproduced and verified locally
- [x] "Print labels together" false pop-up warning fixed
- [ ] Owner starts both Codemagic builds after this pass is saved and reports build numbers/results
- [ ] DECISION NEEDED: old shows expose stream publishing addresses to visitors (release-candidates/live-whip-security 0069B)
- [ ] DECISION NEEDED: sellers can set delivered/refunded, delivery dates, label cost on own orders (fakes Trusted Seller badge); buyers can edit platform fee/refunded amount on unpaid orders; sellers can edit sold count, bids, winner, market price on own listings — fixes not yet prepared
- [ ] DECISION NEEDED: confirm card shipping rule ($0.80 for 1–2 cards vs "free for 1–2" in the audit brief)
- [ ] Smaller: report action lacks the private-show audience check; members can write their own collecting streak; sale-evidence and checkout-test screens show a frame to non-staff
- [ ] Owner: confirm the 3 approved sellers are genuine; add a Cloudflare signing key for private Flex rooms; real-device pass

## Communications final pass (Dec 5, 2026) — report in Files: PullBid-Live-Communications-Final-Report-2026-12-05.md
- [x] Private test show with two test members: 75 host / moderator / viewer checks pass (pin, removal, timeout, mute, ban, slow mode, photos, moderation log, history search)
- [x] Voice messages in the browser: record, timer, review, discard, send, playback, refused microphone
- [x] The one identified 1-pixel test image removed; evidence records untouched
- [x] Fixed: a private show's chat photo could be opened by anyone holding its link
- [x] Private-show chat closed to outsiders (0130, Dec 5)
- [x] Owner decision Dec 5: signed-out visitors stay unable to read any live chat
- [ ] DECISION NEEDED: evidence retention periods, automatic holds and purge (release-candidates/communications/RETENTION-REVIEW.md); no purge scheduled
- [ ] SMS: needs a Twilio account, A2P 10DLC registration and owner approval (release-candidates/communications/TWILIO-SMS-REQUIREMENTS.md)
- [ ] Run both Codemagic workflows once on Codemagic (cannot be run here); real-phone push and microphone checks
- [ ] Publish the communication features — only when the owner authorizes it

## Seller payout setup in Stripe test mode (Dec 1, 2026)
- [x] Previews use only a dedicated Stripe test key (STRIPE_TEST_SECRET_KEY, must start sk_test_) and never fall back to the live key; the published site keeps the real account
- [x] Test seller accounts saved in their own test-only table (0109/0110, approved Dec 1; 21 throwaway-database checks pass); real payout accounts untouched
- [x] One account per seller on retries, resume of unfinished setup, and ownership checks — covered by tests in both modes
- [x] Seller status (not started / incomplete / pending / restricted / complete) from what Stripe actually enabled, incl. transfers; Seller Hub and Payouts read it
- [x] Real seller's profile status corrected to complete (it was never written by any code; only the Stripe account table was)
- [x] Test-mode webhook address built (/api/public/stripe/test-webhook): test events only, own signing secret, writes only the test table
- [x] STRIPE_TEST_SECRET_KEY and STRIPE_TEST_WEBHOOK_SECRET saved (Dec 1); test-mode webhook we_…WTaVl created in Stripe test mode for the preview address (account.updated, capability.updated, connected accounts)
- [x] Test seller signed up in the app: accepted agreements, Payouts created one Stripe Express test account, saved against the right seller in the test table, retry resumed the same account, Payouts showed "Setup not finished"
- [x] Webhook sync: Stripe delivered a real test update to the preview and the test row was refreshed; unsigned, wrong-secret, altered, stale, live-marked and real-seller-account messages were refused or ignored
- [x] Fake-money seller transfers in Stripe test mode (SCT_OWN_TEST_KEY=1 bun scripts/sct-sandbox/run.ts): 10% and 30% tier releases, no double pay, over-transfer refused, partial/full refund take-backs — 14 pass
- [ ] FAILED: refund after the seller's share was already sent — Stripe refused for insufficient platform balance; the hold-funds design must take back the seller transfer before (or together with) the buyer refund
- [ ] Finish Stripe's hosted test form as a person (Stripe shows a human-check puzzle the agent cannot solve): owner opens Payouts in the preview, clicks Connect, uses the "Use test…" buttons; then confirm status turns Ready, Seller Hub shows it, and transfers are enabled
- [ ] Seller Hub payout status in the browser while signed in — not checked
- [ ] scripts/tests/live-auction-security/verify_auction_guards.sh no longer runs (points at a retired file); repair the script before relying on it
- [ ] Other real-key payment paths (tips, promotions, saved cards, revenue pages) still use the live key on built preview addresses — needs your decision before changing
- [ ] Live Stripe webhook does not yet send seller account updates (needs your approval to change live Stripe settings)

## Stage 1 — Stripe payment foundation (Dec 1, 2026) — see docs/stage1-payment-foundation-report.md
- [x] Lock real seller sales (Marketplace checkout, live-show charges, offers) behind LIVE_SELLER_SALES_RELEASED; refunds marked complete only when Stripe confirms; tests pass
- [ ] Publish so the lock is in force — real checkout is open on the published site until then; needs your authorization
- [ ] Enable Connect in the Stripe test sandbox (owner action in Stripe) — blocks all seller-side test payments
- [x] Fake-money tests: platform-held payment, decline, partial/full/duplicate refunds pass; payout rules 56 isolated checks pass
- [ ] Database change for holding funds: charge-model marker, seller transfer records, refund take-back — prepare, test on throwaway database, then ask approval
- [ ] Wire checkout to hold funds and release through payout rules; new-model refunds
- [ ] Subscribe missing payment/refund/dispute notifications (test first; live needs approval); Connect endpoint for seller account updates
- [ ] Browser end-to-end test checkout, seller onboarding, dispute hold, duplicate/failed notifications; final Stage 1 report

## Card shipping from $0.80 (Dec 1, 2026)
- [x] 1–2 top-loaded cards cost the buyer $0.80, 3+ rise with weight; seller can pick tracked mailer or free shipping (seller pays); $20+ always tracked
- [x] Titles like "in top loader" / "with sleeve" stay cards instead of supplies
- [x] Seller pays app-label shortfalls from order earnings — approved Dec 1; integer-cent calculation and regression tests prepared, not activated
- [ ] Activate shipping-debt recording/recovery/refunds — approved Dec 1; isolated SQL ledger, matching balance/allocator rules, partial carry-forward, immutable audit, notifications and concurrent retry tests passed; seller disclosure verified on real payout page. NOT installed/enabled in shared DB: requires provider-backed future-available cash retention verification under the existing destination-charge model; no transfer reversals/bank debits authorized
- [x] Build and separately test seller shipping-debt ledger: exact shortfalls, partial future-available recovery/carry-forward, refund restoration, duplicate/concurrent protection, seller-only access, audit/notices, and pre-activation seller disclosure — no production activation
- [x] Prepare and test untracked envelope timing: buyer receipt confirmation OR exactly 14 problem-free days after mailing — approved Dec 1; not activated
- [x] Envelope release active in payout gates (0108, approved and applied Dec 1): buyer confirms or 14 problem-free days; 31 isolated checks pass and the six live functions are byte-identical to the tested file; dispute/fraud/hold/refund gates unchanged; tracked orders unchanged
- [ ] Buyer delivery choices at checkout (tracked upgrade, 2–3 day, express) — field 0107 applied after isolated test; signed carrier choices built for sandbox only; 55 shipping/checkout checks pass and real Shippo test API returned 12 choices; real sandbox checkout through the new delivery step passes (decline + success, order stays unpaid); choosing a carrier upgrade end-to-end still needs a second buyer account because sellers cannot quote their own purchases (scripts/delivery-choice-e2e.py is ready)
- [ ] Seller stamp credit: buyer's $0.80 goes to the seller on own-stamp envelopes (your decision Dec 1) — rule + 5 tests prepared in src/lib/sellerStampCredit.ts; NOT applied to payments: shipping is kept by the platform in every checkout path (cart, live, offers) and their ledgers, so it needs the same payment-flow verification as shipping-debt recovery
- [ ] Checkout charges the size-based estimate, not a fresh carrier quote; live show and Marketplace orders from one seller ship separately

## Intro promotion + account/international security (Nov 30, 2026)
- [x] 3% intro promotion: pure rules (14 days, $3,000 net cap, refunds, overflow) + tests
- [x] One enrollment per verified person/business (phone/email/Stripe identity keys), survives deletion; admin enroll/review/override with audit log
- [x] Device/login signals (app device ID, hashed IP, country), duplicate-account and impossible-travel flags for review (never auto-ban)
- [x] Fraud & Security admin panel: enrollments, linked-account reviews, security events
- [x] Promotion turned on in commission (owner approved Nov 30)
- [x] Staff portal + bank-change two-step codes; owner alerts on staff new-device sign-ins
- [x] Privacy Policy section on sign-in signals, promotion fingerprints and two-step

## Owner-content controls and missing feed posts (Nov 30, 13:44 UTC)
- [x] Real owner feed post visible with 1-post count on desktop/390px; added refresh/retry and unknown-count handling for failed reads. Screenshot's hosted missing-post state remains unreproduced; no permissions changed.
- [x] Photos bounded to 220px desktop/200px phone, full-image enlargement checked, existing feed caption/editor and cancelled deletion checked without writes; store management shortcuts hide in buyer view. 38 tests pass and automatic build OK.
- [ ] Full edit/caption/delete/audience controls for every profile and store content type, with retained staff-only history — persistence remains blocked by separately approved retention/privacy schema and isolated validation; no destructive media deletion or publishing.

## Nine selected security findings (Nov 30, 2026)
- [x] Revalidate the three prepared privacy/sale safeguards in disposable local PostgreSQL only (authorized Nov 30); host track writes and cross-seller Vault denial also pass. No shared changes.
- [x] Add isolated sandbox Stripe adapter and run five real-provider tests: offer/counteroffer/auction success, declined card and extra verification; pre-capture binding, duplicate events and ledger rollback pass. Signatures are local fixtures, not actual webhook delivery; shared app remains unchanged.
- [x] Auction-queue Buy Now also marks inventory sold before payment; user chose to keep current scope (Nov 30), so that flow stays out of the isolated fixes. The queue guard candidate remains unapplied and untested against it.
- [x] Caller-scoped secret achievements and blocked Arena badges fixed; safe roster/discovery/replay and fresh accepted-source playback mitigations tested in app source.
- [x] Prepare isolated pending-only seller/counter/auction payment contracts and atomic settlement prototype; preserve intentional custom promotion budgets with tests.
- [x] Disposable SQL tests pass for private audience/withdrawal, direct battle-log protection, queue sale-state/payment checks and atomic prototype rollback/dedupe.
- [x] Full app suite 1,022 passed + 3 later bearer tests, nine pre-existing skipped; 37 review tests; real owner read-only Rewards/MeekM profile checks; basic rescan and build OK. See docs/security-nine-nov30-review.md.
- [ ] Complete private-room/track/withdrawal, direct historical-log permission and forged-sale enforcement — blocked by separate approval of unapplied SQL candidates.
- [ ] Wire production-equivalent sandbox provider signature/payment adapters and complete concurrency/end-to-end verification before separately approved payment cutover; current three synchronous settlement paths unchanged.
- [ ] Promotion scan warning remains active: custom budgets are deliberate, fixed-package pricing is not approved. No deployment authorized.

## Personal profile follow-up (Nov 30, 2026)
- [x] Full, uncropped portrait and shared enlarged viewer; authorized avatars now in Photos. Real owner picture and gallery enlargement verified on phone/desktop; visitor uses the same viewer but MeekM has no picture to exercise.
- [x] Distinct Post labels, per-tab owner actions and accessible audience selection; homepage privacy-checked personal photo, approved store-logo fallback and two-letter initials. Real owner photo appears in homepage feed; 1,008 tests pass, nine pre-existing isolated tests skipped.
- [ ] 48-hour Stories, upload/privacy persistence and admin/owner-only retained revisions/deleted media on profile — user chose preview-only Nov 30; shared changes and visitor release remain unapproved. No retained-history or 48-hour persistence claimed.

## Store/home follow-up (Nov 30, 2026)
- [x] PB Trade browsable while signed out; verified real signed-in return opens Create Trade and loads owner Vault; guest phone/desktop checks pass.
- [x] Owner/admin-only PB Store posting enforced as 0085; isolated role/status/direct-insert/channel-change/definer tests pass; Marketplace/Bazaar/settlement unchanged (approved Nov 30).
- [x] Staff "Add product" on PB Store; home Marketplace hides expired/closed/other-division listings.
- [ ] Owner to add first real PB Store products (needs real product photos).
- [x] Preview-only PB Store owner management: local name/description/price/stock/visibility drafts, edit/remove/undo/reset controls; no store writes or retained history.
- [ ] Persistent profile/store revisions and deletion review — blocked by separate shared-data/security approval; preview-only choice remains in force.

## Six-finding scan follow-up (Nov 29, 2026)
- [x] Sold-card lock, credit grant lock + append-only ledger, story review gate, co-host withdrawal revocation, retired direct break-slot inserts (live as 0077); draft-product teaser handler removed; isolated DB checks + tests (docs/security-six-findings-review.md).
- [ ] Rerun the deep scan from the Security view against this version (not runnable from the agent).

## Nine-finding scan follow-up — current Main (Nov 29, 2026)
- [x] Trace all nine findings; fix card-match, profile-look and seller-address quote paths in source with tests (see docs/security-nine-findings-review.md).
- [x] Apply 0072→0074→revised 0075→0076 after your explicit approval (suspended-admin roles, stream withdrawal, break slots, Bazaar storage reads); then publish and rerun the deep scan from the Security tab.

## Nov 29 security remediation verification — current Main
- [x] Verify eight areas against exact scanner paths/current read-only metadata; close sibling offer/giveaway/Bazaar Customer/trade-create/mixed-chat gaps and preserve current store team roles; prepare fingerprint-guarded unapplied 0076 after revised 0075.
- [x] Run 274 tests across 20 focused suites, parse all four candidates, observe automatic build OK, and rerun basic/deep scans. Exact mapping, source inventory and limitations: docs/security-remediation-nov29-review.md.
- [ ] Approve isolated SQL/RLS/race/realtime/Storage API validation, then a controlled 0072→0074→revised0075→0076 production batch and compatible rollout. Production helpers remain absent; old signed-link expiry/provider binding/manual grant reconciliation remain blockers. Final-commit/post-enforcement scan required; no publication.

## Final security lockdown — Main review only (Nov 29, 2026)
- [x] Prepare source mitigations across eight authorization areas, including three Connect-link and two trade-discovery scan paths; preserve prior candidates and release state, with unapplied 0075 after 0072→0074.
- [x] Run 209 focused tests across 16 suites; automatic typecheck/build OK; read-only schema/policy reconciliation and exact 17-file mapping are in docs/final-security-lockdown-review.md.
- [ ] Isolated SQL/RLS/race/storage execution, historical/provider-identity validation, controlled production batch/rollout and final-commit deep scan remain blocked on separate authorization/tool scan lifecycle; baseline deep scan still reports 4 Critical/7 Warnings across 11 records, basic rescan adds none. Nothing published.

## Second security remediation — Main review only (Nov 29, 2026)
- [x] Reconcile seven exact scan findings with saved Main and read-only policy metadata; preserve prior WHIP/OBS/profile/security work.
- [x] Implement caller-scoped counts/likes, current administrative and stream-chat authority, trusted checkout destinations, and verify existing fresh Bazaar image delivery; prepare unapplied 0074 after unchanged 0072.
- [x] Run 215 focused tests across 18 suites and automatic compilation; quick scan adds no actionable findings, saved-Main deep result still lists 2 Critical/5 Warnings. Exact IDs/evidence/29 changed files are in docs/second-security-remediation-review.md; none marked resolved. Related self-rejoin/old-invite bypass is closed in the unapplied candidate.
- [ ] Isolated SQL/RLS/realtime/Storage API execution, historical manual-moderator host reconfirmation, production 0072→0074 enforcement, real-account/payment-return verification and post-commit scan require separately approved validation/controlled rollout; no publish or live policy changes here.

## Profile/mobile UX — separate Main review (Nov 29, 2026)
- [x] Fix profile overlap and reachable edit/customize/photo controls; owner Edit About, actual personal/feed Photos and local unsaved file previews.
- [x] Prepare owner per-photo Public/Private RPC/readback and visitor projection/media checks with separate unapplied 0073; preserve upload/visitor gates and all eight-finding security changes.
- [x] Run 67 profile tests and 150 combined focused regressions; four isolated phone/desktop/short-viewport browser checks pass; see docs/profile-mobile-review.md.
- [ ] Live photo persistence, legacy private-media transfer, per-photo SQL/RLS execution, actual iPhone/cross-account verification and visitor rollout are blocked on separate approved validation/production batch; no production SQL, provider calls or publishing.

## Eight security findings — consolidated Main review (Nov 29, 2026)
- [x] Inspect exact scan details and read-only production schema/policy/bucket metadata; prepare one unapplied candidate and fresh media/role/audit/beta safeguards.
- [x] Finalize saved Main security work: 88/88 tests across the six required suites; automatic typecheck/build reports build OK after fixing the recursive-entry type error. Recheck protected media/purge callers and production prerequisite metadata; preserve proxy AND-gates, existing mutation policies and profile/WHIP/OBS work. Exact evidence and six-file additional-commit scope are in docs/security-eight-review.md.
- [ ] Production enforcement remains blocked on authorized isolated SQL repeatability/RLS/Storage API upload-delete verification, one controlled database batch, approved rollout and old-link expiry. Direct storage deletion may need an authorized server path because proxy SELECT stays denied; no SQL execution/provider/publish action occurred.

## Stage 2 OBS lifecycle — Main review only (Nov 29, 2026)
- [x] Owner-scoped settings/readback, fresh server OBS activation, bounded stale-safe polling, safe ZIP and disabled unsupported rotation/handoff.
- [x] Run 71 focused fixture tests and check automatic compilation; exact audit/file list in docs/obs-stage2-readiness-review.md; save Main for review only.
- [ ] Actual database/provider/OBS validation and rollout remain blocked on separate explicit authorization; no such actions in this turn.

## WHIP launch blocker — Main review only (Nov 29, 2026)
- [x] Prepare owner-only credential safeguards, no public WHIP fallback, safe public Flex projection and bounded errors.
- [x] Replace combined 0069 with unapplied A (61-row preservation + owner-only stream/OBS policies) and B (attested app cutover + dependency-guarded public-column retirement).
- [x] Run 48 focused fixture-only tests and record exact evidence and changed files in docs/live-whip-cutover-review.md; no SQL executed.
- [ ] Production phase A, application/endpoint rollout, phase B and historical-input revocation: each blocked on separate explicit approval; no database or provider actions authorized in this turn.

## Private Flex Cloudflare playback safeguard (Nov 29, 2026; unapplied only)
- [x] Require signed URLs and approved origins for private Flex inputs; disable private creation when provider signing is not configured.
- [x] Add authenticated host/accepted-participant short-lived playback authorization with no guest/uninvited URL/token and fresh authorization after removal; test manifest/token/expiry without provider calls.

## Private Flex and phone-camera privacy addendum (Nov 29, 2026; unapplied candidates only)
- [x] Enforced private stream, participant and cohost-track access in unapplied 0071; anonymous/viewer/invitee/accepted/removed/host/admin/global-owner roles and immediate revocation pass on disposable PostgreSQL/PostgREST.
- [x] Corrected phone-camera 128-bit bearer-token hash-only storage, live-only authorization, expiry/revocation, bounded reconnect and cleanup; fake-browser authorization gates pass at 390/360 without real Calls sessions.

## Urgent Live security revalidation (Nov 29, 2026; owner-confirmed 61 anonymously readable ended WHIP rows)
- [x] Revalidated the unapplied private-WHIP cutover and all app reader/writer paths; fixed realtime owner-credential preservation. Actual anon/owner/viewer/public-HLS PostgREST checks, auction JWT roles, 634 app tests and mocked OBS 1280/390/360 flows pass. Real host-viewer playback/physical devices remain unverified; no production/provider access or deployment.

## Streaming audit addendum: auction RPC authorization (Nov 29, 2026; unapplied candidates only)
- [x] Replaced client-forgeable transaction GUC with owner-derived SECURITY INVOKER trigger context; tested owner-only RLS, cohost/admin roles and anti-snipe persistence on disposable PostgreSQL/PostgREST.
- [x] Captured current bid/finalize/sweep behavior and prepared unapplied server-side Flex denial, expiry-checked finalization, and atomic instant-win candidates without production changes.
- [x] Replaced client-decided instant-win fields with an authenticated atomic RPC call that reuses existing settlement behavior.
- [x] Proved normal/denied/concurrent/anti-snipe/instant-win/finalize/Flex/direct-API cases on disposable PostgreSQL and PostgREST; preserved all fee, commission, payout, and settlement rules.
- [x] Ran 631 unit tests, typecheck/build and both isolated security harnesses; documented exact hashes and remaining production-cutover dependency. Production cutover remains separately gated.

## Urgent Live Auction + Flex Live security review (Nov 29, 2026; code only, no publish)
- [x] Remove application public WHIP reads/writes; owner-only credential reads and an unapplied fail-closed backfill/drop candidate are ready. Production remains exposed until separately approved migration and function deployment. Hash and journal conflict: docs/live-obs-security-review.md.
- [x] Add OBS provider preflight/status mapping, bounded polling, truthful save readback/rollback, persistence-first replacement and ZIP integrity tests.
- [x] Add provisioning/stream/credential compensation, owner-only WHIP host reads and ingest-gated public LIVE state for auction/Flex without changing fees or settlement.
- [x] Run 628 unit tests, isolated PostgreSQL role/RLS checks and mocked OBS Playwright checks at desktop/390/360. Real OBS/Cloudflare broadcasts, physical camera arrays and two-device playback remain unverified; no DB/provider/payment/publish action occurred.

## Approved profile/store layout review (Nov 29, 2026; code only, no publish)
- [x] Consolidated owner requirement: real shop-name saving through existing rules, accessible accents, explicit disabled/setup-needed states for unavailable personal/store fields, unapplied schema proposal, 605 tests and desktop/390/360 isolated regression/QR verification. Hosted two-account/device persistence remains unverified; no shared writes or publishing. See docs/consolidated-owner-studio-completion.md.
- [x] Complete integrated personal identity controls, saved focal interaction, consistent scoped store media and active featured validation; 599 tests pass, studios/QR/guest checks at 1280/390/360, real signed-out RPC 401. Media/additional appearance/location persistence and hosted account/storage verification stay gated; no shared writes. See docs/owner-customization-reconciliation.md.
- [x] Verify approved-store sharing in Hub/Settings/Studio, unavailable sellers, canonical aliases and fresh guest QR targets at 1280/390/360; 592 tests pass, actual 1200px QR downloads decoded. Permanent alias ownership/physical devices remain gated; no shared writes or publishing. See docs/store-sharing-review.md.
- [x] Reconcile canonical public store sharing, native QR-image share/copy errors, verified old-name navigation and explicit cross-links; 588 tests and 1280/390/360 action/QR checks pass. Durable alias ownership and physical-device sharing remain review dependencies; no publishing. See docs/store-sharing-review.md.
- [x] Reconcile store studio gaps: strict caller-only branding save/readback, existing name-workflow link, section/typography previews, independent store fallback and retail division audit; 581 tests and 1280/390/360 isolated browser checks pass. Actual guest RPC returns 401; hosted cross-account/media/appearance persistence remain gated. See docs/store-studio-owner-review.md.
- [x] Expand independent Store Design Studio: identity/bio/accent/social/featured controls, logo/banner and shop/header previews; existing branding readback and bidirectional isolation tested. 571 tests and 1280/390/360 flows pass; additional appearance persistence/server-atomic media and eligibility remain separately gated.
- [x] Coordinate header presets, avatar overlap and personal-only tone choices; 564 tests and owner/store browser flows at 1280/390/360 pass. Existing layout/focal readback works; custom presentation/media persistence remains gated.
- [x] Make cover/background a first-class editor; full-bleed/collage previews, gated approved-upload picker, real single-cover rendering and photo-free fallback; 561 tests and 1280/390/360 browser checks. Media/style/zoom persistence remains blocked on reviewed private-media/appearance cutover.
- [x] Refine circular-mask avatar editing, keyboard/zoom controls, fullscreen phone studio and unavailable-image presentation; 555 tests and 1280/390/360 fixture checks pass. Media/crop metadata persistence remains gated; store settings stay separate.
- [x] Reconcile owner customization: 555 tests pass plus desktop/390/360 fixture reload, image validation and fail-closed media-save tests. Authenticated appearance readback implemented; media cutover/location/additional appearance and real hosted cross-account/device tests remain blocked. See docs/owner-customization-reconciliation.md.
- [x] Elevate personal editorial and storefront boutique presentation; 541 tests pass plus desktop/390/360 polish and studio browser checks, zero overflow/page errors; no remote writes or publishing. See docs/premium-profile-store-polish.md.
- [x] Add authenticated personal Design Studio: crop/zoom/focal editing, avatar/cover/collage and appearance previews; save only existing fields and prepare unapplied missing-field schema.
- [x] Add independent Store Design Studio: logo/banner editing, header/grid/image-ratio previews, existing branding saves and six eligible featured listings.
- [x] Add canonical store QR generation, SVG/PNG downloads and print/share card; decoded actual 1200px PNGs and independent studio/browser flows pass at 1280/390/360; 541 unit tests pass, 9 pre-existing skipped.
- [ ] Persist additional appearance settings: blocked on separate approval of design-studio-appearance.sql and reviewed owner handlers; preview-only controls clearly label this limit. No SQL executed for the studio extension.
- [x] Restore locked personal owner/visitor layout; preserve fail-closed visitor/media access and private account tools.
- [x] Correct storefront identity/branding refresh, canonical/share/sitemap consistency, listings layout and loading/error states.
- [x] Correct PB Store TCG/collectibles positioning; preserve separate Bazaar catalog/cart and truthful errors.
- [x] Document exact privacy/media/consumer gaps and isolated additive rollout/rollback prerequisites outside migrations.
- [x] Verify desktop 1280 and phones 390/360 with disposable browser fixtures; 535 tests pass (9 pre-existing skipped), automatic build/typecheck OK; 60 isolated SQL checks pass; guest direct-media HTTP 404 at all widths.
- [ ] Full authenticated HTTP/storage audience matrix and consumer cutover: blocked on separately approved isolated auth/storage environment, object manifest and consolidated release delta; visitors stay locked. See docs/personal-profile-layout-review.md.

- [x] Cart/checkout tax parity verified: shared per-order shipping-inclusive calculation, Ohio $1.44 tax and $27.53 sandbox checkout; 235 unit tests pass. Isolated signed fulfillment/replay/forgery checks executed; fixtures and prior buyer agreements removed, no acceptance or publishing.
- [x] Isolated accounting correction: shipping_margin confirmed by existing traceability/reconciliation rules and restored with all 11 original enum values retained; Marketplace required ledger/paid/event commits are atomic and recover older partial deliveries. 235 standard tests and 9 isolated integration tests pass, including actual failed INSERT rollback/retry, signed replay, concurrent duplicates, forged HTTP 400, fee itemization and caller denial. All fixtures/agreements removed; no Main changes, acceptance or publishing. Exact results: docs/remaining-fee-verification.md.

## V7 fresh-schema 0068 for Main (Nov 29, 2026)
- [x] Final privacy correction: C7 and the legacy moderation fallback keep staff notes out of participant-readable dispute fields; both participant queries use narrow projections. Buyer/seller note isolation passed under the asserted authenticator harness: 14/14 V7 scenarios, 49/49 compatibility checks and 528 app tests.
- [x] Build 0068 (V5 verbatim + V7 verbatim minus BEGIN/COMMIT) and test on a disposable copy of Main's real structure: 14/14 pass, dispute rows preserved, failed run rolls back fully.
- [x] Keep existing dispute chat, evidence, admin resolve, moderation and chargeback flows working under V7 via safe workflow functions; 46/46 compatibility checks + 14/14 pass.
- [ ] Apply 0068 to Main and publish: waits on owner approval.

## V7 final corrections and staging fee verification (Nov 28, 2026)
- [x] Correct existing V7 remanded ordering, exact legacy RPC cleanup, permissions/policies and actual V5 view/remand compatibility; no architecture revision or shared migration.
- [x] Apply exact final artifact to fresh isolated PostgreSQL 17.12 initialized by exact V5; every original historical field/count preserved (approved outcome normalization only); 14/14 workflow/security/payout scenarios pass, with complete overload/grant/policy evidence.
- [ ] Move tested V7 to staging and exercise real application workflows: blocked on opening the existing “Phase 2 isolated verification” draft; this main chat cannot send changes to an existing draft and main preview shares production. Do not accept draft into main or publish.
- [x] Seven isolated existing Marketplace fee calculation checks plus 41 existing fee/settlement/payment-safety checks pass; no production application files or other fee/commission rules changed.
- [ ] Actual Marketplace staging/test-card checkouts and payment/webhook retry fee verification: blocked on the isolated staging draft above; unit passes are not Stripe payment evidence. No real or test payment made this turn.

## Live playback, End Flex and four-grader verification (Nov 23, 2026)
- [x] Connecting/Live/Reconnecting/Failed states, frame-based Live label, bounded recovery. Found real cause of blank viewers (browser rejected live stream via native path); switched to compatible player.
- [ ] Re-run two-member viewer playback/offline recovery after the player fix (test workspace restarted mid-check); real iPhone/Android checks need devices.
- [x] Seller End Flex: reachable button, server shutdown of broadcast input, session closed (verified private test). Admin End Flex added in Live Recovery; admin run not exercised.
- [x] Four-grader manual/scan verification, listing create/edit/detail; Unavailable shown honestly for all four without access.
- [ ] GemRate: user chose it; connection card declined/pending — needs approved partner key (and image plan) before real verification.
- [ ] Connect GemRate (user chose it Nov 23); approved partner key and licensed image access required before real verification tests.
- [ ] Preserve Marketplace/Vault/PB Store/Bazaar; no publication, deployment or shared schema/security changes without separate authorization.

## Earlier regression checks
- [x] Beta password acceptance, rejection and remembered access passed on phone and desktop without publishing.
- [ ] Existing-record grading check superseded by standalone four-grader verification; no saved certificate required.
- [ ] Private Flex test started with a playing host camera, but viewer playback remained blank. Calls setup timed out even though the separate broadcast connection eventually connected. Added bounded readiness waiting and timeout cleanup; three regression tests pass, but end-to-end video remains unverified and needs further diagnosis.
- [x] Stopped the temporary private broadcast and verified status ended. The End Flex button was intercepted by the video layer; owner-scoped cleanup was used instead. No customer stream changed.
- [ ] Retest viewer playback and repair the End Flex button before release; remaining blockers require further live-video diagnosis. No database schema, security rules, payments, deployment or publication changed this turn.
- [x] Focused connection regression tests passed (3); preview build passed. No grading ownership write was performed.

## Bazaar option selection (Nov 16, 2026)
- [x] Diagnosed limited approved options on phone/desktop; separated size/color controls with explicit unavailable combinations and single-option notices. Qualification, stock, prices and publication unchanged.
- [x] Real public product: phone/desktop selection, invalid-combination blocking and correct size/color cart readback passed; 11 shopping tests passed, build OK. Missing/rejected supplier options remain unavailable; no publication.

## Shopify draft-only stock/pricing review (Nov 16, 2026)
- [x] Confirm Storefront scope `unauthenticated_read_product_inventory`; issuing app display name requires owner identification (do not expose credentials).
- [x] Prepare read-only 15% markup / $2 contribution-after-card-fees preview: all 7,211 options checked, 758 proposed increases; nothing applied.
- [ ] After merchant inventory approval, validate small-sample stock transitions before full sync.
- [ ] Verify sandbox checkout and fulfillment-source routing before any release; keep Shopify hidden and CJ unchanged.

## Platform polish overhaul (approved Nov 16, 2026)
- [ ] 1 Username/store name lifecycle: admin history with timestamps, 60-day freeze after reports, unique active names, past posts show current name
- [ ] 2 Viewed profiles look polished (editorial header) even when uncustomized
- [ ] 3 Admin dashboard visual redesign
- [ ] 4 Admin tab live counts
- [ ] 5 Automatic welcome message on signup
- [ ] 6 Account settings reorganized into sections
- [ ] 7 Role-adaptive user dropdown menu
- [ ] 8 Vault: denser grid, any item category, keep/sell/offers/trade intent
- [ ] 9 Live empty state Go Live button
- [ ] 10 Homepage tabs (Live, Market, PB Trade, Feed, Stories), proportional cards, broken images, scrollbar, hide demo items


## PB Trade — approved tracking and confirmations
- [ ] Implement and validate two-sided tracking, independent receipt confirmations, private issue reporting and Vault locked-card labels in an isolated draft first; preserve existing trades and keep retail/payments unchanged.
- [ ] Reconcile the validated additive trade changes into the main project and apply the specifically approved database update; blocked until isolated-draft validation completes. No publishing authorized.

## CJ catalog expansion
- [x] Prepare unapplied durable-scan lease/checkpoint SQL and activation review in release-candidates; no migration or schedule executed.
- [ ] Complete durable multi-invocation product/variant commits and exact outcome ledger; blocked on separately approved shared-database coordination and hosted schedule activation. Existing workspace scan is not sleep-proof.
- [x] Replace import management cap with server product pagination, filters, search, sorting and hidden-draft bulk actions; authenticated 273-product pagination/search verified without writes.
- [x] Preserve all newly qualifying stocked variants/images, warehouse/delivery evidence and reconcile committed import counters; ongoing scan continued without publication or supplier orders.
- [ ] Backfill omitted variants on earlier three-option imports and replace retained rejection counters with an exact outcome ledger; requires approved durable job storage first.
- [x] Full automated suite: 363 passing tests, latest compilation OK; real admin pagination/search verified with zero page errors. Phone Stand Holder remains private_test.

- [x] Check updated phone navigation/storefront with the real owner session; corrected squeezed search, clipped actions, tap targets and customization fit. Browser checks passed at 320/360/390/430px plus desktop, all five commerce tabs, owner/buyer toggling, account-to-personal-profile navigation and Explore scrolling; 21 existing regression tests passed, no runtime errors. No publishing or data changes.

- [x] Implement isolated owner-only candidate persistence/media and preserve demo/account settings; 71 API assertions, 60 unit regressions and local owner photo/video flows passed.
- [ ] Finish full release candidate: visitor/storage alias cutover, legacy integrations, media validation, identity migration, rollback rehearsal and hosted user review remain blockers detailed in docs/personal-profile-release/README.md.
- [ ] Reconcile recovered older privacy migrations and private-media alias/storage cutover; keep visitor access fail-closed until full safeguards and role tests pass.
- [x] Prepare exact change inventory and honest readiness report (docs/personal-profile-release); rollback procedure documented but execution remains blocked; Stages 2–4 remain planning-only, no acceptance, publication or live changes.

- [x] Refine Personal Profile demonstration cover and timeline with original collector showcase, grading, pack-opening and community photography; preserve approved layout, six tabs and simulated audiences, with no customer-data or production changes.

- [x] Record official Personal Profile visual-design approval (November 14, 2026): Mosaic + Atelier + Signal desktop/mobile and Owner/Visitor designs are the approved reference. Visual approval only; completed working implementation requires separate final approval before production release. No authorization for deployment, production migrations/privacy/storage changes, premature visitor timelines, or either customization studio.
- [ ] Prepare complete privacy deployment review package in isolated draft `drft_01m7d5j71ve3z8jzt36100ef94`: exact candidate SQL/policies, integration updates, backup/rollback, image-security matrix and production checklist; no acceptance or production changes. Exact files recovered; baseline-aware reconciliation remains required.
- [x] Implement approved browser-only individual/bulk Vault privacy and show selection preview; 13 tests and desktop/mobile example flow passed. Actual connected signed-out browser navigated via preview bar to /preview/vault-privacy and back to PersonalProfilePreview with PREVIEW DESIGN. Two read-only live checks returned unchanged 34 unique/private cards and matching ID/privacy fingerprints; no writes or publishing.

- [x] Verify actual connected preview: live-preview tab inspection returned /preview/personal-profile on the embedded lovableproject.com origin, PersonalProfilePreview mounted, PREVIEW DESIGN label and persistent preview navigation visible. Tab was signed out; personal authenticated data and user's desktop/mobile visual approval remain separate checks. No publication.
- [ ] Complete approved visitor privacy safeguards: migration 0017 applied shared post audience/moderation, parent-authorized comments/reactions, block-aware safe personal identity projection and restrictive per-card Vault reads. Existing policies confirmed read-only after application. Further shared changes stopped under renewed no-production-change instruction. Private media conversion, role/audience fixture tests, moderation workflow review, legacy storefront projection and real visitor destinations remain blocked; visitor reads stay disabled. The user's actual hosted session also remains inaccessible to the test browser.
- [x] Investigate /profile: confirmed PersonalProfilePreview is mounted in the sandbox, compared legacy Contact & Mailing panel, repaired missing embedded-preview host classification and pending-classification legacy flash, and made the signed-out design shell visible without account data. Added PREVIEW DESIGN label; actual desktop/390/360/686px photographs, editorial type, dark timeline and visitor controls visually verified, thirteen tests passed and compilation OK. External hosted URL redirects the test browser to Lovable login, so that exact hosted session remains unverified; no migrations, account changes or publication.
- [x] Correct hosted Personal Profile preview activation with recognized-host checks after hydration; twelve isolation/stabilization tests passed. Signed-in desktop and 390/360px owner drafting, tabs, legacy account panel and visitor exclusion passed with zero profile update/delete requests or runtime errors. Provide hosted preview /profile access and device-switch instructions; published domains and shared data remain unchanged. Visitor mode is a simulation, not another user's live profile, until separate privacy approval.
- [x] Implement approved combined Profile presentation in development preview only with scoped charcoal/mint tokens, editorial typography, collage, six tabs and varied owner timeline/collectible formats. Preserve the complete legacy account panel behind Account & security. Existing owner posts/counts/Vault read back; local identity/cover/story drafts, pin/hide, all tabs, account/security and visitor exclusion verified at desktop/390/360px. Ten tests and compilation passed; no profile update/delete requests during checks, no migrations or publication.
- [x] Refine the combined design-only Personal Profile: Mosaic identity/collage, Atelier editorial type/spacing/galleries and Signal charcoal/mint staggered timeline. Standalone v3 prototype, desktop/mobile owner/visitor pages, timeline captures and comparison board delivered; six tabs, composer/audience choices, reactions and controls checked at 1280/820/390/360px without overflow, missing images or runtime errors. Final design approval remains pending; no app/database/publishing changes.
- [x] Create three original PullBid Live Personal Profile visual concepts: Atelier, Signal and Mosaic; each has actual desktop/mobile identity and timeline captures plus an isolated interactive prototype. Six tabs, owner/edit/composer menus and visitor hiding checked at 1280/390/360px; no missing images, page overflow or runtime errors. Previous prototype is functional reference only. Final design approval and separate privacy/schema authorization still required; no app/database/publishing changes.
- [x] Personal Profile redesign review: inspected existing Profile, storefront, Vault and deployed social/media permissions; delivered isolated browser-rendered desktop/mobile owner and visitor pages, interactive design HTML and privacy review. Six tabs/dialogs, owner-controls hiding and 360/390px fit verified; no application or shared database changes.
- [ ] Complete Personal Profile public destinations and real social/media mutations after separately scoped privacy/schema authorization. Design and preview presentation approved/implemented; visitor timeline, public profile linking, persisted personal fields, multi-media/video, threads, real reposts/pins/privacy remain inactive. Existing broad post reads, missing parent authorization and public Vault media/per-card access must be addressed before these capabilities.
- [x] Review PB Shield desktop/mobile login, owner/guest access, navigation, favicon and email readiness; add account switching and scoped sign-out styling. Remaining email, fresh-credential/multi-role verification and A01/A04/A05/A06 gates documented in docs/pb-shield-preview-review.md; no database changes or publication.
- [x] Implement approved PB Shield administration branding and read-only preview portal using existing owner/admin authority; reuse existing sign-in and tools. Guest denial, signed-in overview/sections, legacy tool branding, favicon restoration and desktop/mobile navigation verified; 50 targeted tests passed. No new memberships, permissions, emails, financial actions, shared migrations or publication.
- [x] Recheck Phase 1 code-only stabilization paths; added homepage Live/Flex pending/error/retry and cancelled-read guards. Garden search/reload/error/retry, Live desktop/mobile/error/retry, signed-in scanner consent/denial/false intent and retained demo label verified again. Separate approval gates for A01/A04/A05/A06 database work remain.
- [x] Revised selected PB Shield administration concept: simple desktop/mobile overview, ten separate sections, role-scoped navigation, Owner & Founder safeguards, grouped moderation workflow, attention counts and notification design. Existing founder account verified read-only as email-confirmed with owner/admin roles; no privileges changed. Revised permission/navigation report and visual concepts delivered for review only. No application, production or database changes.

- [x] Reviewed new social timeline and Owner/Admin Control Center briefs, current admin screen/roles/registration functions/notification policies and existing social schema. Prepared three separate administration logo concepts and dashboard/login branding, design only; public logo unchanged.
- [x] Prepared social desktop/mobile timeline, example post and management-menu concept board. Existing public logo must be retained during implementation; generated board header is an illustrative stand-in, not an approved logo replacement, and owner view must hide Follow. Reviewed privacy dependencies in administration/social design report.
- [ ] Administration permission groups, registration emails and social implementation await separately scoped permission/schema approval; approved administration presentation may proceed in preview only.

- [x] Prepare controlled Phase 1 stabilization plan for A01–A07 only; list candidate files, database/permission gates, desktop/mobile regressions and rollback. Production and shared database remain unchanged.
- [x] Partial preview stabilization edits were made before explicit implementation approval: unavailable listing states, honest empty/error counts, demo/private live exclusion, Garden browse filter and scanner intent with explicit camera consent. 32 targeted tests and preview compilation passed. Browser checks passed for unavailable listings, Garden URL filtering, guest scanner return and signed-in scanner entry/permission-denial/ordinary Vault; no page errors. Signed-in checks used the existing beta form. Live phone overflow remains; no renewal, guest projection or seller Garden database change was made. These preview edits require user review, not automatic publication.
- [x] Continued explicitly approved Phase 1 preview code: Live filter desktop/phone overflow corrected, accessible filter names added, Live/Flex loading versus errors distinguished, retained demo detail labeled, seller public Vault errors no longer claim empty, Marketplace stale reads guarded and error/retry checked. 44 tests passed, compilation OK, signed-out/signed-in browser checks passed without runtime errors or data changes. Existing admin remains usable. No checkout, payout, supplier ordering or publishing.
- [ ] Finish Phase 1 database-dependent A01/A04/A05/A06: atomic renewal enforcement, public collector count/Vault projection and Garden seller constraint await separately scoped database approval. No automatic expiry extension or shared inventory fixtures. Genuine broadcast verification requires a real authorized broadcast; existing four live-status rows are demos without playback. Later category/Bazaar phases remain separate.

- [x] Prepare category redesign approval concepts: desktop full-screen Categories menu, mobile photographic departments, and optional interest selection; eleven existing department URLs retained, collectible signature identity and separate PB Store/Bazaar preserved. No application or database changes.
- [x] Implement approved preview category presentation: full-screen Categories menu, original optimized photo cards, homepage rail, eleven department covers, separate Bazaar photo filters, optional onboarding/settings interests using existing owner-scoped profile storage. All eleven public pages, menu search, Escape/focus, subcategory/search reload and phone overflow checks passed; 18 targeted tests passed. No schema, payment or deployment changes.
- [x] Verify signed-in saved interests: existing beta password accepted through the normal form, three interests saved and read back through Settings; homepage reordered correctly, signed-in Garden navigation and phone menu passed. Original account interests restored and checked through UI. Beta gate unchanged. Added clearance beneath the interest form so mobile navigation and notification prompts cannot cover Save.
- [ ] Verify populated personalized shopping: blocked by absent approved active inventory; no fabricated listings or new database authorization. Publication awaits separate review/approval. Existing production audit fixes remain separate.

- [x] Added homepage department navigation and eleven dedicated category shopping pages in preview, scoped search/subcategories/filters, global search and shared inventory. Visitor navigation, all department metadata, search/reload/global search and mobile overflow checks passed; compilation OK. No publishing or payment changes in this task. Category activity excludes demo shows; no fabricated trending searches.
- [ ] Complete Garden seller listing support: blocked by explicit approval for a shared database constraint change; Garden browsing is available but seller writes remain disabled.
- [x] Verify signed-in category navigation: entered through the existing beta form, saved/read back selected and empty interests, checked personalized ordering and Garden navigation plus phone layout. Listing-to-purchase flows remain outside this check and lack active published inventory.

- [x] Approved marketplace additions implemented: ten department tabs plus All, paginated public search shared with Discover, department filters and URL state, general-product details in seller creation/edit, preserved legacy collectible keys/photos/condition fields. Additive listing fields and public/owner/admin read protections applied; payment/settlement code unchanged. Guest brand search/private exclusion/price filters/quick view and signed-in edit/readback passed using three temporary fixtures, removed afterward; mobile no overflow. 17 unit tests plus nine guest queue checks passed; compilation OK. Seller general-product fields and Discover/Vault/Live navigation checked. No fresh photo-upload creation, real auction, scanner capture or checkout executed; no app deployment.

- [x] Visitor queue exposes only published upcoming item photos, titles, descriptions and starting prices through a safe read-only projection; guest sign-in prompt and unchanged signed-in access verified in-browser with temporary fixtures removed. Nine publication/privacy tests and twelve existing payment-safety tests passed. Fixed duplicate giveaway subscriptions blocking live-show rendering; payment and settlement code unchanged.

- [x] Updated review-only Model A plan for eight-category physical-goods marketplace, category/payment-method restrictions, coupled security table/caller specification and additive ledger implementation checklist. No executable caller/security/schema changes applied. Deployment, isolated implementation/tests, test Connect activation and Stripe reserve/category review await explicit approval.

- [x] Approved isolated preparation: 261 function hashes unchanged, 314 caller references indexed; staged companion table guard and sealed journal/posting SQL candidates outside migrations/application. Fixed local journal trigger record-field error. 15 proposed policy tests, 12 existing safety tests and synthetic local PostgreSQL posting/replay/sealing/rollback checks passed. Production unchanged; candidates not release-ready.
- [ ] Finish coupled security server-callers/definer roots and complete ledger settlement/reservation/loss/fulfillment adapters before deployment review. Manual gates: Stripe test Connect activation, expanded category/limit underwriting, reserve aging/below-25/counting decisions and Shippo signing provisioning. No deployment or Stripe action authorized.

- [x] Prepared Phase 1 review-only package in docs/model-a-phase1: 261 public functions / 204 definers inventoried, 25 high-priority cases, undeployed grant/function candidates and 12-table additive ledger draft; all SQL and 26 PL/pgSQL declarations parsed, 12 existing safety tests passed. Verified same legacy/managed live platform, four charges/two transfers/one $1.80 seller payout, no $9.50 match, $1.58 local refund mismatch, and -$3.74 platform cash reconciled. No production code/settings, schema/data, balances or funds changed. Security proposal needs companion table/caller work and isolated tests; test Connect/reserve terms and implementation await manual steps/explicit approval.

- [x] Inspected Model A Stripe Connect migration: current destination charges bypass delivery holds; live platform and Express seller have active transfers, but test Connect remains unavailable. Found publicly executable privileged financial RPCs, inconsistent payout balances, incomplete Stripe subscriptions/retry handling, and incorrect Shippo HMAC verification. Prepared review and phased migration plan only; no production code, database, Stripe configuration, or funds changed. Reserve terms await Stripe review; unlock only verified-delivered earnings and preserve automatic auctions.

- [ ] Resolve Stripe Connect test setup: on 2026-11-12, user-approved sandbox-only Express seller creation returned Stripe HTTP 400: Connect signup required. Follow-up account list is empty; no seller was created. No available Stripe MCP provides activation, and CLI credentials are not available through managed gateway connections. User must activate Connect in the existing Stripe test environment, then retry isolated seller creation. Do not switch to BYOK, replace connections, or change the live seller account.

- [x] Fixed preview payout safety: withdrawal handler and live Connect setup/sync/dashboard changes reject before side effects; retained legacy webhook processor ignores all non-live events. Preview withdrawal regression passed without creating requests or changing balances.
- [x] Added scripts/marketplace-payment-e2e.py and ran real sandbox cart decline and success. Both verified Stripe intents and charges, signed notification retries, full unchanged order rows, unchanged seller balances/requests, and no Stripe transfers/payouts. Orders remained visible as unpaid; all temporary rows removed. All 36 unit tests pass; compilation OK.
- [x] Re-ran marketplace payment regression on 2026-11-12 after rejected seller setup: preview withdrawal blocked; sandbox decline and success passed; orders remained unchanged/unpaid, balances unchanged, no transfers/payouts, fixtures cleaned. All 12 targeted payment unit tests passed; confirmation and decline screenshots verified.
- [ ] Simulate completed seller payout in Stripe sandbox: blocked because this sandbox has no Connect capability (account creation returned 400). Existing seller account belongs to live mode and was only read, never modified. No payout executor exists in current app/server routes; an existing $9.50 request has been processing since May 22 with no transfer ID. Do not mark completed or move funds without isolated test Connect setup and a reviewed payout-execution design.

- [x] Prepare managed email update: preserved account-email content/emerald buttons, converted daily buyer digest, retained idempotent outcome history, and removed the four legacy routes plus three infrastructure files without altering stored tables. All six auth previews and order preview return 200; unsigned requests return 401; compilation OK and 24 tests pass. No new real sends tested. Shipping, show-reminder, and push-notification fallback senders remain on their separate existing provider, unchanged. Not published.

- [x] Real signup via the form returned HTTP 200 without a session, displayed Check your email, and the signup email was logged as sent to the user's Gmail test alias. The two older failures were placeholder-domain test addresses, not a sender outage; existing account unchanged.
- [x] Gmail signup test account activated through confirmation on 2026-11-12 at 02:41:50 UTC; hosted email_confirmed_at and last_sign_in_at both verified. No confirmation bypass used.

- [x] Fresh password sign-in passed with a disposable confirmed account; signup submitted through the form, created a real unconfirmed account, and correctly showed the confirmation screen without a session. Test accounts were removed.
- [x] Passkey registration and full sign-in passed with Chromium's virtual authenticator; challenges now persist across workers, expire after five minutes, and are consumed once. Real Face ID/Touch ID hardware remains untested.
- [x] Google and Apple reach their real account prompts on primary, published, and preview domains. Fixed web OAuth return to the public origin and preserved the intended destination until session validation.
- [ ] Complete Google/Apple account consent and return using the user's provider session: blocked by unavailable provider sessions. Signup email activation is verified separately; no credentials requested, no passwords changed, and confirmation remains enabled.

- [x] Check hosted authentication settings, login rendering, session redirect, and published OAuth handoff. Email/Google/Apple are enabled and email confirmation is required; current completion results are recorded above.
- [x] Check Cloudflare Calls session creation: provider returned 201. Cloudflare Stream inventory returned 403 authorization failure; its token-verification endpoint also reports invalid token.
- [x] Check Stripe test/live connections and go-live status: both respond and go-live is complete. App's separate legacy Stripe credential responds in live mode.
- [x] Restored managed Stripe confirmation webhook and checkout return page. Authenticated admin embedded $1 sandbox checkout completed with Stripe test card and server-verified paid status; signed notifications return 200 and unsigned requests 400. All 29 tests pass and compilation OK. No live charges or production-order mutations. Publish required for the live webhook repair.
- [x] Replaced actual cart PaymentElement/legacy-live payment creation with explicit-environment gateway Embedded Checkout. Real cart tested with temporary $10 order: success returned verified test confirmation; decline displayed Stripe error; order remained awaiting_payment with null payment ID/paid_at and temporary rows were removed. Preview rejects live checkout; sandbox omits Connect transfers and payment-field persistence. Preserved existing tax/fees and added database-derived buyer insurance. All 31 tests pass. Live seller transfers and settlement deliberately untested; publish required.
- [ ] Restore Cloudflare Stream access: blocked by account/token permissions; do not change Cloudflare account security without confirmation.

- [x] Finish identity action-log shortcuts and preserve filters across detail navigation; helper tests and apply/reload/clear checks pass.
- [x] Verify signed-in home, marketplace, vault, collection, wishlist, Arena, and identity audit; check mobile Arena. No crashes observed.
- [x] Apply the required package security update and confirm app health; app compilation and nine tests pass.
- [ ] Verify action-log row shortcuts with real entries: blocked by the current empty action log.
- [ ] Complete transaction, live-stream, and battle execution checks: not exercised during the page/navigation smoke checks.

Observed: audit reports one invalid language (`auto`) and zero duplicate groups; marketplace currently has zero active listings. No destructive data repairs or payment operations were performed.
- [x] Review 49 open-read + 8 storage warnings (already dismissed earlier as intended-public; no active findings)

- [x] PB Bazaar Phase 1: stores, applications, storefronts, /bazaar hub
- [x] PB Bazaar Phase 2: store dashboard (products, variants, photos, team), admin review screen
- [x] PB Bazaar approved shopping implemented: product detail/gallery/variants and separate browser-persistent multi-store cart. 18 targeted tests and compilation pass; real guest empty/unavailable checks pass; browser-only fixture interaction and desktop/mobile checks pass. Screenshots/report provided. No schema, policy, payment or publishing changes.
- [ ] PB Bazaar real populated shopping and signed-in verification: blocked by zero approved products and beta gate; no live fixtures or access bypass authorized in this phase. Fixture checks are not a full hosted-data verification.
- [x] PB Bazaar design refinement only: revised 20-table schema, guest/account merge, atomic reservations, supplier failures, partial accounting, permission matrix and migration/rollback/isolated test plans in docs/bazaar-schema-review.md. Documentation checks passed; proposed-schema tests remain unexecuted. No database, application, checkout, payment, supplier-ordering or deployment changes; review awaits user decision.
- [ ] PB Bazaar account cart, parent/store orders and supplier fulfillment implementation: blocked on separate explicit database authorization and verified test/live isolation; design approval is not execution approval.
- [ ] PB Bazaar later customer features and supplier Center: phased roadmap prepared; approved API access and separate schema review required before supplier integration.
- [ ] Real iPhone/Android photo-picker test: scheduled for physical-device testing stage; requires devices and operator.
- [x] PB Bazaar supplier Phase S1: suppliers, pricing rules, per-item approval, SOLD OUT/stale blocking, delivery windows, admin Suppliers screen
- [ ] Live supplier connections (blocked: official API approval; Wish application pending)
- [ ] Bazaar checkout/payments/supplier ordering (blocked: separate authorization)

## Stage 1 personal profile (preview)
- [x] Demo-data profile with owner + 4 simulated viewers at /preview/personal-profile; /profile is account settings only
- [x] Finish functional demonstration controls and audience tests while locking the final approved visual reference; 15 unit checks and browser edit/composer/comment/audience/tab/cover/follow/repost tests passed. Videos remain explicitly labeled storyboards, with no upload/playback or persisted customer activity.
- [ ] Prepare and implement the real-account Personal Profile release candidate in draft `drft_01m7db6e0vfp4bkk8c5sbx6xyz` without deployment: existing profile identity/media, posts/comments/reactions/activity, owner controls, audience enforcement, private Vault media, consistent profile links, integration inventory, security tests and migration/rollback readiness report. Draft is working; isolation setup must succeed before test data/schema/storage work. Shared database/storage/permission changes remain separately gated; no fictional production data, account-settings replacement or visual redesign.
  - [x] Visitor permissions + social profile links (server projection, tests); live-backend role matrix awaits isolated environment or approval
- [ ] Stages 2-4: planning only, awaiting approval

## PB Bazaar public catalog
- [x] Remove public "Open a store" button from /bazaar; stores section lists partner stores (multi-store ready)
- [ ] Show awaiting-verification CJ products publicly with "Checking availability" — blocked: needs approval of database visibility change
- [ ] Shopify importer (connected)

## Nov 16 batch
- [x] Public Upcoming show schedule on /shows (grouped by day, category filter)
- [x] Saved searches with automatic match alerts (Marketplace "Save search")
- [x] 3-step onboarding: interests → what brings you here → goals
- [x] Marketplace price/condition filters and host chat moderation (already built)
- [ ] Seller listing boosts: paid feature — needs pricing decision and payment approval
- [ ] PB Trade tracking release: staged code awaits separate release go-ahead

## Nov 17 2026
- [x] Listing boosts (approved plan: free weekly 4h, $2/$5/$10/$15, custom, 10% feed cap, admin screen)
- [x] Shopify shipping: real destination-based Shopify rates per cart, shown before payment, no double charge, per-supplier in mixed carts, admin rules/free-shipping promos later
- [x] PB Trade tracking: enable for all members after two-account test; parties-only access, admin oversight, notifications, Marketplace/Vault only
- [x] Published earlier tested preview; prod checked
- [ ] Publish boosts/shipping/trade after a real listing boost + Shopify-shipping checkout are exercised

- [x] Marketplace: combined Buy Now / Trade / Offer / Auction controls and initial database safeguards implemented (Nov 20).

## Mixed-option listing verification (Nov 20)
- [x] Isolated trade/listing correction applied with specific approval. Real temporary two-account trade acceptance closed the auction, rejected the $35 offer and retained the $6 bid; competing trades, stale actions and winner race passed in isolation.
- [x] Signed-in camera upload and all-four listing creation/readback passed on 390px/desktop; Buy Now shipping, offer, bid and linked trade proposal passed. Camera notifications no longer block capture; receipt errors appear inside the dialog. 44 unit regressions pass.
- [ ] Final real-account trade completion: both shipments and first receipt passed, but second receipt rolls back because unlock_achievement calls a nonexistent award_xp overload. Exact correction remains unapplied in release-candidates/marketplace-trade/receipt-reward.sql pending separate approval. Isolated test now includes achievement rows and passes completion, recipient XP and retry deduplication with the candidate.
- [x] Report scope and release gate; no publishing, Stripe changes, retail or Live Shows changes. Temporary transaction fixtures removed after verification; physical-device camera and payment completion remain outside this test.

## Fee & commission policy (Nov 2026)
- [x] $1.23 buyer fee removed (Marketplace + Live); live processing buyer-paid for payments 1–3 per stream, seller from 4th
- [x] Weekly ET tiered commission (5% / 8%) applied at checkout
- [ ] VIP $6,500 review queue + retroactive credits + Seller Hub progress card — waits on database approval and owner's review thresholds
- [ ] Sandbox end-to-end checkout check of new fees
- [x] Seller commission & VIP: atomic weekly allocator, delivery-verified VIP reviews (14-day window, dispute exclusions), admin VIP Reviews tab, Seller Hub card, append-only adjustments.
- [ ] VIP: live end-to-end check with a real paid sandbox order (not yet run); offers.functions.ts paid path still uses its own commission.

## Security batch status (Nov 29)
- 0072, 0074, 0075, 0076 all live. 12 historical break slots without an order kept untouched (excluded from 0075 preflight only).
- Open: deep scan (agent_security_v2) not re-runnable from agent tools; last saved deep results predate the migrations. Owner should rerun it from the Security view.

- Nov 30: user approved both. Applied private-show + battle-log safeguards (migration 0086). HELD: forged-sale guard — applying it now would block queue offer acceptance and auction-queue Buy Now, which still mark items sold before payment; it must ship together with the payment cutover (offers/counteroffers/auctions settle only from signed Stripe notifications). Waiting on user to confirm Buy Now joins that cutover.
- Nov 30: Live-show Buy Now now holds the item 30 min and is marked sold only when the order is paid (signed webhook); forged-sale guard live (0087–0089). Known pre-existing bug: cancelling an order (status='cancelled') errors in recalc_seller_trust (invalid dispute enum 'resolved_seller') — needs a fix. Offer/counteroffer/auction payment findings still open.
- Nov 30: All 11 scan findings fixed (0090–0092 + server code). Pre-existing bugs found, NOT fixed (await user): (1) shipping_scans trigger check_shipping_achievements references missing column scan_type, so every AI shipment scan insert fails; (2) live_streams_restrict_bidder_update references removed cf_live_input_id, so any non-owner live_streams update fails; (3) order cancel errors in recalc_seller_trust (bad dispute enum); (4) uq_orders_stream_winner_bid blocks same buyer buying two same-price items in one show.

## Bazaar feed and departments (Nov 30)
- [x] Feed loads: /bazaar now reads bounded batches of 24 published products with one bounded price lookup instead of a 1,000-row joined query that hit the database statement timeout; "Load more products" adds the next batch. Checked on a 420px screen: 24 cards, then 48 after Load more, no page errors; store page (60 cards, prices), product page and Discover hits still render.
- [x] New imports get a department: shared src/lib/bazaarDepartments.ts classifier (title/vendor/words) fills the Shopify import, the hosted CJ scan prefers the product's own words over a broad CJ category, and the CJ import panel preselects it. 20 tests pass.
- [ ] Fill the department blanks on the 891 published items that have none — script ready at scripts/bazaar-departments/run.ts (dry run by default, --apply writes only null departments). Held: waits on the owner's answer about touching live data.

## Staff + welcome bundle (approved Nov 30 2026)
- [x] Official @pullbidlive account + one-time welcome DM on signup
- [x] Staff Order Lookup by last 4 of order number (all staff roles, Marketplace/Live + Bazaar)
- [x] Instant payment confirmation receipt email

## Reactions, replies and Marketplace favorites (Nov 30, 2026)
- [x] Shared post/comment emoji reactions, photo hearts and counters on feed, communities and owner/authorized personal profiles; existing visitor release gate preserved.
- [x] Threaded replies and server-sent interaction notifications; identical reaction retries do not duplicate alerts.
- [x] Marketplace saved listings with retained SOLD cards and original detail links; private/other-division listings stay unavailable.
- [x] Shared-data approval received; exact applied protections passed isolated database tests and 72 focused tests. Real signed-in post/comment reactions, replies and refresh persistence checked using temporary private content, then cleaned up; favorites saved, read back, original listing opened and unsaved. Desktop/390px layouts checked without overflow. Sold retention tested in isolation (no real sold fixture or transaction altered); no publishing or payments.

## Trust & Safety system (Nov 30 2026)
- [x] Users tab: Activity drawer, clickable usernames, one search for username / order # / date / report or user ID
- [x] Fraud & Security tab: 0–100 risk queue (low/medium/high), open fraud flags, active holds — read-only, no auto bans
- [ ] Restriction appeals for members + staff appeal inbox — waits on owner approval of new database tables
- [ ] AI listing check before publishing (counterfeit, prohibited items, scam links) + review queue — waits on approval
- [ ] Duplicate photo/listing detection, tracking-number reuse checks — waits on approval
- [ ] Signup protections: disposable-email block, step-up phone/email verification for risky or high-value actions — waits on approval
- [ ] Automatic temporary holds at score 85+ with human review — waits on approval

## Shippo shipping (Nov 30, 2026)
- [x] Batch A: address check, $100+ insurance + signature, real package size, unused-label refunds, webhook dedupe/no backwards status
- [x] Batch B: admin All shipments + Shippo status
- [x] Batch C: trade labels (sender pays) + automatic trade tracking
- [~] Batch D: required insurance enforced in cart checkout; live-auction charges and fresh carrier quotes for offers/cart still open
- [ ] Buyer "skip signature" checkbox at checkout (server ready)
- [x] Shipping pricing rules: cards 1–2 free / 3+ from $0.80, $20+ tracked mailer, combined per seller, package rates for other goods, AI package estimate, server enforcement at checkout and live charges. Not browser-tested signed in; not published.

## Handbook v1.1 and legal disclosures (Dec 1, 2026)
- [x] Correct four legal pages without changing financial, shipping, dispute or database logic; nothing published.
- [x] Incorporate full per-party sequential appeal policy and multi-category positioning, with division-specific rules.
- [x] Generate and visually inspect the consolidated 59-page v1.1 PDF; 88 focused tests and eight desktop/phone legal checks passed; downloadable PDF and verification report delivered.
- [ ] Appeal filing/review screens, cross-track owner independence and staffing: require separate implementation approval.
- [ ] Automatic-cancellation refund execution: requires separately approved payment fix; existing cancellation logic preserved.
- [ ] Publish corrected disclosures/reacceptance version: requires explicit owner authorization.

## Bulk selling (Dec 1 2026)
- [x] Bulk lot: several items as one listing at one price (form, tile label, filter, package shipping)
- [x] Several identical items: seller sets how many are in stock (Buy Now only), buyer picks how many
- [ ] Owner to try the listing form signed in (bulk lot + stock fields) — preview sign-in blocks automated check

## Refund order fix and tax audit (Dec 1, 2026)
- [x] Refund after seller was paid: take back the seller's share first, confirm it, then refund the buyer; failed take-back keeps the refund pending with debt + admin review. Built and tested in Stripe test mode; not connected to the live refund button (real checkout still uses the old charge model).
- [x] Fake-money tests: partial, full, repeated, simultaneous retries, seller with no balance, over-refund, 5% reserve (12 Stripe test-mode scenarios, 16 automated tests)
- [ ] Table for pending refunds / seller debt / review flag — prepared and checked on a throwaway database; owner answered "Not yet"
- [ ] Connect reverse-first refunds to the app's refund actions and a staff review screen — waits on the table and the charge-model cutover approval
- [x] Tax system audit report (read-only)

## Financial safeguards, staged (approved Dec 1, 2026)
### Stage 1 — Tax accounting protection
- [x] Earnings, net profit and breakdowns on the owner finance pages leave sales tax out and show tax held on its own
- [x] Database change prepared with rollback; 39 of 39 throwaway-database checks pass (scripts/tax-accounting-isolated/run.sh)
- [x] Historical check: no tax entries, no platform payouts — nothing to correct
- [x] Refunded tax is now recorded against tax held (the old step failed silently)
- [x] Database change applied Dec 1 (0111, approved): withdrawal limit and trend leave tax out, owner-only tax report added; tested function versions matched before applying; ledger and payout rows unchanged (0 and 0)
- [x] Earnings-ledger entries restricted to the server (0112, approved and applied Dec 1): visitors and members are refused, confirmed with a real visitor request
- [ ] Look at the owner finance page signed in as owner (I cannot sign in as you)
### Stage 2 — Refund recovery (not started; begins after your Stage 1 sign-off)
### Stage 3 — Destination-based tax, product tax classes, seller tax notices, 1099-K setup (not started)

## Shipping Margin Revenue and shortfalls (Dec 1, 2026)
- [x] Rules, private label-cost recording, Owner Finance section — built and tested
- [x] Revised for the Permanent Shipping Responsibility Policy: seller covers shortfalls they cause, carrier adjustments/refunds/cancellations go to review, PullBid Live pays only verified own errors, no forgiveness allowance, disputes block deductions (136 isolated database checks)
- [x] PullBid Live picks the label: seller gets only the cheapest suitable label, server refuses any other
- [x] Seller Agreement wording updated to the new policy
- [ ] Apply the database change — owner answered "Not yet" (.lovable/reviews/shipping-margin-revenue.md)
- [ ] Staff screen to review shortfall cases and seller screen to view/dispute them — after the database change is approved
- [ ] Switch on deductions of a seller's share (seller-adjustment process) — needs separate approval
- [ ] After approval: buy a test-mode label through the seller screen and confirm Owner Finance with your sign-in
- [ ] Label re-issue fees to sellers never record today (silent failure) — needs your decision

## Persistent Live auction shipping (Dec 1, 2026)
- [x] Live room keeps the seller's shipping across sales and starts a new show with the last show's shipping (no database change needed)
- [x] Seller can set the shipping price in the Live room; Seller Hub shows Live auction shipping
- [x] Saved settings + unchangeable copy on every Live order prepared and tested (23 isolated database checks)
- [x] Database change applied Dec 1 (0114, approved): saved settings per seller, new shows start with them, every new Live order keeps a locked copy; existing orders and shows unchanged
- [ ] Try it signed in as a seller across two shows (I cannot sign in as a seller)

## Live Sale evidence and buyer receipts (Dec 1, 2026) — approved as one project
- [x] Database records, private storage and rules (0116), 58 isolated checks pass
- [x] Seller capture: F8, voice phrase (changeable mid-show), camera button, automatic backup, per-order clip
- [x] Server verification, private viewing for buyer/seller/staff
- [x] Buyer order evidence + show receipt; receipt email note
- [x] Staff evidence search, stored amounts, holds, two-approval video removal, audit trail
- [x] Staff (owner, admin, moderator, support) pass the private-beta screen without an invite code, decided on the server; ordinary members still see it — tested signed in as both (Dec 1)
- [x] OBS notice with required tick box on the show setup screen, OBS Hub and host room; auctions blocked until ticked — setup screen tested in the browser; OBS Hub and host room not yet tested with a real OBS connection
- [ ] OBS shows cannot save item photos or sale clips at all (camera never reaches the page) — decide whether to accept this or build a capture path for OBS
- [ ] BLOCKER: nobody can bid in a live show. A database rule on live shows (live_streams_restrict_bidder_update) still refers to stream-key and description fields that were removed, so every bid is refused; last successful bid was May 22, 2026. Needs a database change with your approval, tested on a throwaway database first
- [ ] Two-account live show rehearsal — ran Dec 1 with a temporary test seller and buyer up to the bid, which the blocker above refused; order, photo/clip verification and buyer receipt still untested. Re-run after the bidding fix (keep the test records, your choice)
- [x] An unsold round's photos are discarded so they can never attach to the next item's order (found in rehearsal, Dec 1)
- [ ] Record each seller's OBS acknowledgment permanently (today it is kept only in their browser tab) — needs database approval
- [ ] At launch (needs your approval): turn on the hourly retention job and the missing-evidence alerts

## Coordinated work cycle (Dec 4, 2026) — nothing published, shared database unchanged
- [x] Daily Buyer Digest scheduled: daily-buyer-digest-managed (id 38), 14:00 UTC = 9:00 AM New York in winter; live address refuses unsigned and wrong-credential calls (401)
- [ ] Digest daylight-saving gate is built in held code (body { timeZone, localHour }, 6 tests); after that code is released, replace job 38 with two jobs (13:00 and 14:00 UTC) carrying {"timeZone":"America/New_York","localHour":9} — must happen before Mar 14 2027
- [ ] Reconciliation jobs 35/36: first runs 03:15 / 04:00 UTC Dec 5 — confirm 200, then ask approval to retire old 14/15
- [x] Isolated re-runs Dec 4: shipping margin 137, tax Stage 1 40, reversal-first refunds 18, sale evidence 59, Guard V2 229, settlement fixes 166, close guard TOTAL FAILURES 0, final sequence 31, camera+auction combined 14 — 0 failures (stale L17 test repaired)
- [x] v1.3 privileges addendum REBUILT (the earlier v1.3 work and cancelUnstartedStreamSafe were never saved to the project): settlement_fixes_v1_3_privileges.sql + rollback, 13 isolated checks pass — awaiting approval
- [ ] Safe "cancel an unstarted show" routine (replacing browser deletes in sell.tsx, obs-hub.tsx, showoff.tsx) — must be rebuilt and race-tested; not done
- [x] Tax Stage 3 rules as unwired candidate: release-candidates/tax-stage3 (destination resolver, integer-cent jurisdiction split, 1099-K totals; 10 tests)
- [ ] Tax Stage 3 remaining: live rate source in Stripe Test Mode, seller tax identity (W-9/TIN) collection, per-order jurisdiction storage (database approval)
- [ ] Tax Stage 2 remaining: seller reserve-hold tables and refund-button wiring (database + payment approval); reversal-first SQL candidate passes 18 checks
- [x] Shopping/Seller Hub batch (no database change): /upcoming shortcut, /saved-searches manager, "You may also like" row, print labels together
- [ ] Needs database approval before building: push for outbid/follower/order updates (notification-to-push dispatcher), shipping-speed / seller-rating / location filters and department-aware saved-search alerts (search_marketplace), free-shipping coupons (store_coupons), views-to-bids analytics (no view counts are stored today)
- [ ] Pinned auction item inside live chat (component exists, not shown) — live show page is held with the auction work
- [ ] Apple Pay / Google Pay inside the phone apps — needs Apple Developer + Google Play accounts and Stripe wallet domain setup by the owner
- [ ] Two-user evidence rehearsal — blocked: live bidding fails on the shared database until the auction chain (Guard V2 → fixes) is approved and applied

## Remaining-work cycle 2 (Dec 4, 2026, evening) — all held, nothing published, shared database untouched
- [x] Safe cancellation of unstarted shows: routine prepared (v1.4/v1.4b, 42 isolated checks) and the three screens switched to it
- [x] Live-auction approval package written (release-candidates/live-auction-security/APPROVAL_PACKAGE.md) — waits on owner approval to apply
- [x] Tax Stage 2: seller reserve-hold records prepared (35 isolated checks); Refund/Cancel buttons route through reversal-first for separate-transfer payments (17 tests)
- [x] Tax Stage 3: per-order tax breakdown + seller tax ID storage prepared (53 isolated checks), Stripe Tax test-mode adapter (24 rule tests); Stripe test account has no tax registrations, so real rates are still $0
- [x] Shipping margin: 23 edge-case checks added (163 total pass)
- [x] Two-user rehearsal script written (docs/live-sale-rehearsal-script.md) — running it waits on the auction change set
- [x] Saved searches, related items, label printing checked in the browser signed out and signed in (scripts/browser-checks/new-features-check.py)
- [x] Daylight-saving digest schedule replacement prepared (docs/daily-digest-dst-schedule.md) — not released
- [ ] Reconciliation jobs 35/36: first runs are due 03:15 and 04:00 UTC Dec 5; verify within ~6 hours after, then ask approval to retire old 14/15
- [ ] Roadmap items that need database changes (shipping-speed/seller-rating/location filters, free-shipping coupons, views-to-bids analytics, extra push triggers) — prepare candidates, then approval
- [ ] Accountant answers for tax (states, shipping taxability, product tax codes, 1099-K thresholds); Stripe tax registrations in Test Mode

## Pre-release hardening cycle (Dec 4, 2026) — see docs/production-approval-package.md
- [x] Auction security chain rerun fresh, every suite + whole chain in apply order + full rollback: all pass
- [x] Stripe Test Mode refunds with fake money: 16 pass; "refund fails later" test card did not fail at Stripe (not reproduced)
- [x] Scheduled-job timeout review; scan pause + run history built (held); run-history table prepared (not applied)
- [x] Rehearsal script corrected (no charge is possible while sales are locked), readiness check + results sheet added
- [x] Tax: checkout tax decision + 1099-K owner export built and tested outside the app
- [x] Digest daylight-saving plan verified for every day of 2027–2028 (not released)
- [ ] Check reconciliation jobs 35/36 after their first runs (Dec 5, 03:15 and 04:00 UTC; readable until ~09:00 UTC); old 14/15 stay until owner approves
- [ ] Act on Stripe's signed "refund failed" notification — needs approval (payment notification change)
- [ ] Two-user rehearsal — waits on approval and application of the auction chain
- [ ] Owner approvals A–G in docs/production-approval-package.md

## Coordinated maintenance window (Dec 5, 2026) — owner-authorized
- [x] Preflight 1: server-credential rule resolved (verified token only); all auction suites re-run, pass
- [x] Preflight 2: auction steps 2–7 and 9 validated incl. rollback; live definitions still match the reviewed baseline
- [x] Preflight 3: refund-recovery steps validated; staff repayment screen passes against the real table layout
- [x] Preflight 4: CJ capacity limit documented; scan shares the allowance between listed products and drafts
- [x] Preflight 5: backup of Dec 4 12:20 UTC confirmed by owner; rollback files rehearsed
- [x] Phase 1: auction steps 2–7 and four refund-recovery steps applied (0117–0126), each byte-identical to its reviewed file; 18 live checks pass
- [x] Phase 2: tested app published (live Dec 5 01:32 UTC)
- [x] Phase 3: auction step 9 applied (0127); direct delete refused, safe removal works on the live database
- [ ] Phase 4: functional checks on the live site
- [ ] After 04:05 UTC: verify reconciliation jobs 35/36, then retire old jobs 14/15
- [ ] Two-user auction and evidence rehearsal (retention and alerts stay off until owner approves)
- [x] Phase 4: live checks passed (database rules, show creation + safe removal, public pages); show-creation fix published Dec 5 01:40 UTC
- [ ] Click through "go live" on screen as a real seller (test session cannot pass sign-in check in the browser)
- [ ] Verify jobs 35 (03:15 UTC) and 36 (04:00 UTC) first runs, then ask owner to approve retiring 14/15
- [ ] Two-user auction + evidence rehearsal (retention and alerts stay off until owner approves)
- [ ] Signed-out visitors: profile and Vault reads are refused (older has_role rule, not changed in this window) — needs owner go-ahead for a database fix

## Communications project (Dec 5 2026)
- [x] All 13 features built in preview: alerts (push/email/text choices), themes, emoji + reactions, receipts, edit/unsend/mute/block/report, attachments, voice, search, order/listing links, scam and link warnings, online status, typing/recording, live chat upgrades.
- [x] Database update prepared with rollback; 105 isolated checks pass; full suite 1,589 passed.
- [x] Codemagic install step fixed for iOS and Android (scripts/ci-install.sh).
- [x] Owner approved Dec 5 04:51 UTC: applied as 0129 (file identical to the tested apply.sql) and private message-attachments storage created; live grants, rules and triggers read back.
- [x] Two temporary test members against the live rules: 75 of 75 checks (requests, blocks both ways, receipts and privacy, reactions, edit, unsend, evidence unreadable, safety warnings, attachments, reports, status, mute, live-chat member rules) and 8 of 8 screen checks with both signed in. Test rows removed; evidence records stay by design; one 1-pixel test image remains in private storage.
- [x] Found and fixed in that check: "Read" and "Delivered" marks were never sent from the screen; message bubble held a button inside a button.
- [ ] Not yet exercised with real people: host and moderator actions in a running show (pin, remove, mute, ban, slow mode, photo sharing, moderation log), voice recording on a real microphone, push alerts on real phones.
- [ ] Publish the communication features — only when the owner authorizes it (database is ready; the published site still shows the old message screens).
- [x] After approval: applied, two-account preview test done, report given Dec 5.
- [ ] Needs owner: Twilio connection + sending number for text alerts; retention schedule approval; Codemagic run of both workflows.

## Messaging on desktop and phone (Dec 5, 2026, second pass)
- [x] Conversations you start now stay in Chats with a "Request sent" label (the @MeekM case)
- [x] Conversation fits wide screens; long unbroken text wraps; Unblock no longer hidden under the Help button on phones
- [x] Screen no longer restarts just after opening (wiped typed text; Send did nothing in the first second)
- [x] Message-request alerts (sent / accepted / declined) now reach the other person; they were refused before
- [x] "Read receipts & status privacy" in a conversation opens the right Settings section
- [x] Two test members, desktop + phone sizes: 15 on-screen checks pass (request, accept, live delivery, read receipt, reaction, typing, reply, photo, voice, edit, unsend, both searches, background, mute, block, privacy switches)
- [ ] Live-show chat on screen: no show was live and a test show needs a real camera; last checked Dec 5 (75 rule checks + host screen)
- [ ] DECISION NEEDED: other alerts created in the browser for another member (orders, offers, bids, follows, trades) are refused by the database for non-staff; move them to the server
- [ ] Text-message alerts stay off until Twilio is approved; push on real phones not checked
- [ ] Publish messaging — only when the owner authorizes it (pullbidlive.com still shows the old messaging screens)

## Selected security fixes, second pass (Dec 5, 19:05 UTC)
- [x] OBS status: a seller can only check broadcast inputs the provider says they created (preview code; hosted function not deployed)
- [x] Live-start push and email findings closed as intended behaviour (titles already stripped of links and markup)
- [x] Database candidate prepared and rehearsed on a throwaway database, 32 checks (release-candidates/security-selected)
- [x] Owner approved Dec 5 19:12 UTC: applied as 0134 (identical to the rehearsed candidate), read back live; the two admin screens now show view-only for administrators
- [x] Private Flex access after removal cut from 5 minutes to 1 (preview code; not checked on a real private stream)
- [x] Complete test suite after the fixes: 1,643 passed, 9 skipped
- [x] Similar gaps (sale live shows, reward definitions, boost settings): candidate prepared and rehearsed, 32 checks (release-candidates/security-similar)
- [ ] Needs owner approval: apply that candidate, then show view-only on the boost settings screen for administrators
- [ ] Deep security scan started Dec 5 19:16 UTC; report its result
- [ ] Publish these fixes — only when the owner authorizes it (until then administrators on the published site see a false "Saved" on the wheel and pricing screens)

## Owner decisions on remaining scan items (Dec 5, 20:03 UTC)
- [x] Tips: refuse fractions of a cent, keep $2–$500 (test added)
- [x] PB Trade: nothing removed; self-accept refused in four places (11 isolated checks pass)
- [x] Private Flex: one-minute access accepted; no longer-lived route found
- [x] Live-start alerts: both stay reviewed; owner-only, live-only, once per show
- [x] Deep security scan rerun finished 20:18 UTC — reported
- [x] Grading ownership swap + PSA lookup limits (10/hour, 30/day): fixed in preview code, tests added — takes effect only when the grading function is deployed (owner approval)
- [x] Database rules for certificates and cancelled-order addresses prepared and rehearsed (34 checks) in release-candidates/security-grading-address — NOT applied
- [ ] OWNER: approve deploying the grading function
- [ ] OWNER: approve the certificate database rule
- [ ] OWNER: decide on the cancelled-order address rule; if yes, rehearse on a full copy of orders and update buyer/admin/dispute screens to read the archive

## Buyer address privacy and certificates (Dec 5 2026)
- [x] Order screens (buyer orders, seller hub, packing queue, cart, admin orders and dispute actions) read addresses through the shared lookup helper; works before and after the database rules
- [x] Address rules rehearsed on a structure-only full copy (261 tables, 464 functions, 31 order triggers, 7 row rules): 52/52 checks; covers unpaid, failed, cancelled and refunded orders
- [x] Step 1 applied to the live database Dec 6 2026 (migration 0136, order_addresses lookup; owner-approved). Visitors refused (401), member order reads and the 7 order rules unchanged.
- [ ] WAITING ON OWNER ("step 1 only for now"): publish the updated order screens, then apply release-candidates/security-order-addresses/apply-2-column-lock.sql (in that order). Finding lov_finding_4961532c0ab4049a stays open until then.
- [ ] WAITING ON OWNER: certificate database rule (release-candidates/security-grading-address, 23/23 checks) — "not yet"
- [ ] WAITING ON OWNER: grading lookup deployment and its limits (10/hour, 30/day proposed) — held until the feature is ready
- [ ] DECISION NEEDED: admin screen's direct cancel / mark-refunded on orders changes nothing (no staff edit rule; "refunded" is not an allowed order status)

## Coordinated homepage / social / owner-monitoring repair (Dec 6)
- [x] Google hosted-broker diagnostic; safe diagnostic redaction, credentials untouched.
- [x] Fail-closed moderation retries and shared photo rendering; visible author pending state retained.
- [x] Caption/hashtag search, Latest/Following/relevance, 20-row deduplicated pages, automatic polling/manual refresh.
- [x] Ordered homepage discovery, real bid trending/live counts, shared social, public stores/schedule; preserved hero/navigation/tours.
- [x] Owner-authorized existing access-history screen/filter/page export; isolated append-only candidate and conservative time/DST tests.
- [ ] Google web restoration: requires separately approved broker/provider mapping correction; never remove iOS audience blindly.
- [ ] True realtime/search ranking and global profile pagination: authorized projection/index/doorbell approvals required.
- [ ] Recently Sold/top sellers: public-safe completed+paid/refund/dispute and seller aggregate projections require approval.
- [ ] Real photo upload/private storage/recovery: isolated test backend and durable approved recovery design needed; no live writes permitted.
- [ ] Staff collection/history: isolated candidate migration, trusted ingestion/session lifecycle and legal retention/backups require approval; live tracking stays off.
- [x] Relevant tests, initial full suite and desktop/mobile owner/photo fixture checks; final full regression/report saved in .lovable/reviews/coordinated-repair-report.md.

## Master additional requirements (Dec 6, 21:30 UTC) — preview only, not published
- [x] Top bar scrolls away with the page; phone bottom navigation kept
- [x] Profile: five shortcuts under Stories; Content Archive and duplicate links removed
- [x] Separate, unlocked profile picture and cover photo editors (real save not yet tried on a live account)
- [x] Content Archive in the Control Center (Owner/Admin only): removed posts, photos, videos, stories, edit history, restored content, moderation actions
- [x] Story ring segments; tap / swipe / arrow / keyboard navigation
- [x] Reel topics from hashtags
- [ ] Archive folders for removed comments, reels, messages, profile pictures and covers; export and permanent erasure — need your database approval
- [ ] Reels: Admin flag queue, deactivate / reactivate and rating-change history — need your database approval (rating, 18+ limit and immediate publishing are built)
- [ ] Reels editor (trim, filters, text, audio), saves and collections, creator analytics — need your database approval
- [ ] Free-form cover height and overlay stored as settings (today: three heights, shade baked into the picture)
- [ ] Check on tablet and installed iOS / Android apps

## Upload repair and universal Back navigation (Dec 6)
- [x] Fix unique avatar uploads without changing storage permissions; safe failure messages; temporary member upload saved and read back after refresh
- [x] Shared keyed in-app history, section fallbacks, existing router scroll restoration, nonduplicate 44px Back controls; 48 pages checked with no runtime errors
- [x] Android Back shares router history; desktop/phone/tablet, refresh, Back/Forward and simulated Android event verified; 34 affected tests passed
- [ ] Physical Android Back and iOS edge-swipe verification — installed devices/builds unavailable; page-local filters not already stored in URLs remain outside shared history restoration

## Background uploads and loading speed (Dec 6–7) — preview only, not published
- [x] One upload manager at the app root: progress, status, retry, cancel, completion and failure notices, files kept on the device (IndexedDB) and continued after a reload; resumable transfer for files over 6 MB
- [x] Runs fully in the background: profile picture, cover photo, Story, Community Feed photo post
- [x] Uses the same queue (progress, retries, cancel) while its form stays open: product photos, storefront logo/banner, PB Bazaar store and product pictures, profile post media, message attachments and voice messages, review photos, dispute and insurance evidence, Settings avatar
- [x] Checked in the browser on desktop, phone and tablet sizes with a temporary test member: page change during upload, lost connection, reload mid-upload, cancel, failure with Retry
- [x] Speed: one account read per page instead of several, shared first inbox load, profile header first, homepage/store sections loaded together, pictures and videos fetched only near the screen, downloads stopped on leaving, next Story photo fetched ahead
- [ ] Not exercised end to end: publishing a real Story or Feed photo (would put test content in front of real members); files over 6 MB on the resumable path; installed iOS / Android apps
- [ ] Listing, message and storefront forms still create their record on the page — leaving that page before the upload ends loses the association; making them full background tasks is the next step
- [ ] Native background transfer for the installed apps (needs a native plugin and new app builds)
- [ ] Push notification on completion when the app is closed (needs server-side processing; today: in-app notice, plus a system notification if already allowed and the tab is hidden)
- [x] Reels uploads: publishing is open (Dec 7 2026 owner policy), see the Reels section at the end
- [ ] Page-by-page lists still loaded whole (Vault, Seller Hub orders/listings, public store listings, inbox): paging them changes what those screens show and needs its own pass
- [ ] Server-made thumbnails and video transcoding: need storage/processing changes that require approval

## Six-deliverable preview implementation (Dec 7, 2026)
- [x] 1 Mobile Profile navigation: owner-profile target, signed-out return, desktop unchanged; 3 focused tests.
- [x] 2 Sharing interface, privacy-checked post cards/detail, message/link/device sharing; 13 focused tests. Repost/count persistence candidate: 23 isolated checks, not activated.
- [x] 3 Reels discovery tabs, extensible categories, device-private interests, bounded media/paged loading; 22 focused tests.
- [x] 4 Dedicated Add Reel screen and profile video grid/player. Ratings required in drafts; publishing remains server-closed. 8 creator + 2 viewer-draft isolation tests.
- [x] 5 Personal-code screens and isolated candidate: 5 focused tests, 117 isolated checks. Candidate NOT applied.
- [x] 6 Timesheet screens and isolated candidate: 8 focused tests, 96 isolated checks. Tracking NOT activated.
- [ ] SECURITY BLOCKER: personal codes currently gate the portal screen only, not every staff operation. Complete audited server/database enforcement and authoritative role/suspension checks before any activation; preserve Owner recovery.
- [ ] Timesheet release blockers: concurrency/overlap locking, reporting abuse/acknowledgment checks, background classification, retained export/backups and hosted isolated end-to-end validation.
- [x] Reels publishing opened Dec 7 2026 (owner policy: no approval step). Rating is kept with the video and R is adults-only; Admin flag queue and rating-change history still need a database addition.
- [ ] Hosted isolated end-to-end tests for persistent reposts, staff codes and timesheets; browser simulations and local SQL rehearsals are not release verification.
- [ ] Installed iOS/Android camera, gesture and background-transfer tests require devices/builds.
- [x] Consolidated evidence: docs/six-deliverables-preview-report.md; full suite 1,929 passed, 9 skipped; focused 61 passed; nothing published or deployed.

## Dec 6-7 2026 — content saving + Owner staff hours
- [ ] WAITING ON OWNER: keep or remove the staff time-tracking records applied to the live database (migration 0137, all empty). No further database change until answered. Review: `.lovable/reviews/staff-time-tracking-review.md`.
- [x] Post saving: one confirmed server-side save (history, update, readback) used by Feed, profile feed posts and the post page; author Edit on the post page; "Edit caption" for own Reels.
- [x] Owner-only Timesheets tab in Admin, staff hours summary and Timesheet buttons in Roles, header shortcuts.
- [ ] Not checked on screen: the new Admin tab and Roles summary (Admin needs the Owner's authenticator code). The same view was checked at /admin/owner/timesheets.
- [ ] Still locked by earlier safety decisions (need Owner approval): attaching, replacing or removing photos and videos on profile posts; profile post edit history.
- [ ] A change is lost if the member leaves in the same instant they tap Save (before the request is sent); the button shows "Saving…" until confirmed.
- Staff timekeeping: correction approval/rejection fails on live (notification type refused); fix prepared in release-candidates/staff-timesheets-v3, waits on Owner approval. After applying: approve the pending test correction as Owner in the UI and confirm.

## Dec 7 2026 — Reels publishing and automatic drafts (Preview only, not published)
- [x] Removed the closed switch; members publish immediately, no approval step (owner policy, saved to memory).
- [x] Publishing engine: video stored first, then checked (size, real video, picture check on a preview frame), then posted once; cancel and delete clean up.
- [x] PG-13 / R rating kept with the video; R and unrated videos only for the creator and verified adults, everywhere videos are shown.
- [x] MOV (phone recordings) accepted alongside MP4 and WebM.
- [x] Automatic drafts on the device (video, thumbnail, caption, hashtags, categories, rating, audience, comments, step) with Saving / Saved / Save failed; My Drafts with resume, preview, publish, delete with confirmation, last saved time.
- [x] Beta screen no longer throws a member off their page when the connection drops.
- [x] Tests: 40 focused checks, full suite; live check with a temporary test member (one private Reel published, then deleted).
- [ ] Needs your approval: raise the 20 MB video limit (a storage setting), Admin flag queue and rating-change history (database addition), publishing the site.
- [ ] Not checked: two real accounts watching each other's Reels (R-rated 18+ limit on screen), real phones (camera recording, iPhone MOV playback in other browsers), installed iOS / Android apps.
- [ ] Limits: drafts stay on the device they were made on; the automatic content check looks at one preview frame, not the whole video; no trimming or server-made thumbnails.

## Dec 7 2026 — Social fixes on desktop and phone (Preview only, not published)
- [x] Reactions save and stay (live function replaced with approval; rehearsal 42/42). Comment replies and reactions alert the author.
- [x] Reposts switched on (approved database addition, rehearsal 23/23): own Repost button, profile + feed display, credit to the author, undo.
- [x] Share menu: Copy Link, Text Message, Email, Send in Message, device share. Repost is no longer inside it.
- [x] Emoji picker in comment and reply boxes (desktop and phone).
- [x] Reels: floating Help and Messages buttons and (on phones) the upload status no longer cover Mute, Comments or Share.
- [x] Post videos use a dark, rounded player that fits narrow screens.
- [x] Found and fixed: photo posts failed to save; reposts did not show (name lookup); top-bar links slid under buttons at 1024-1279 px; alerts prompt covered the search box.
- [x] $1.23 Marketplace buyer fee removed in Preview (owner decision Dec 7); Buyer Terms and Important Notice text updated.
- [x] Checked with two temporary test members at 1440, 1280, 1024, 390 and 412 px: 21 social checks per size, Reel publish/play/share/delete at 1440 and 390, 13 pages walked at four sizes.
- [ ] Not checked: real Edge/Safari/Firefox, real phones, the installed apps, a third account watching a follower's repost, opening the device's text and email apps, a real checkout after the fee removal.
- [x] Handbook v1.2 regenerated without the $1.23 fee (Files: PullBid_Live_Master_Handbook_v1_2.pdf).
- [x] Owner decided: the feed composer accepts regular videos; Reels stay separate. Built (see next section).
- [x] Seller Hub Live shipping recalculation and cart "item sold" alert built (see next section).
- [ ] Not started, needs owner review first (payment logic or live database change): accepted-offer total ($2.00 became $11.25); item marked sold only after payment plus 30-minute relist of unpaid accepted offers (database function + a check every 5 minutes); staff personal passcodes with Owner-approved reset (database addition, security work).
- [x] Owner decided: no image-free public listings; 2-10 real photos stay required. A test-only method, if ever needed, must be isolated from real buyers (not built).

## Dec 7 2026 (later) — five approved Preview changes (not published, no live database or payment-setting changes)
- [x] Seller Hub Live shipping: price follows the package and weight, the seller's own price is kept, saving reports whether an open show took it; the Live room now accepts a Seller Hub change instead of writing its old price back.
- [x] Cart: sold items stay with a red SOLD badge, leave the items/shipping/total, block checkout until removed; rechecked on live updates, on return to the page and every 20 seconds; the payment step refuses a sold item on the server too.
- [x] Accepted offer total: cause of $2.00 -> $11.25 was a card stored under the display name "Pokémon" being shipped as a one-pound package ($9.25); card games are now recognised by name or key ($0.80). Item part locked to the offer; payment page lists Items / Shipping / Sales tax / Card processing fee and the lines must add up to the charge. No Marketplace platform fee.
- [x] Feed composer: Add video (MP4, MOV, WebM up to 20 MB) posts a regular video; shown on feed, profile, post page, shared-post card and staff archive; never a Reel.
- [x] Handbook v1.2 without the $1.23 fee.
- [x] Also fixed: Post button did nothing if tapped before the account finished loading; floating Help/Messages buttons covered cart totals on phones.
- [x] Checks: full suite 2,023 passed, 9 skipped; build OK; screen checks at 1440/1280/1024/412/390 (Chrome engine) and 1440/390 (Firefox engine).
- [ ] Not checked: a real test-mode checkout (owner chose to skip), so the itemized payment page has not been seen on screen or accepted by the payment provider; Safari engine (the beta screen could not be passed in the test browser); real phones and installed apps; device text/email apps; Live room taking a Seller Hub change during an open show; pressing Save in the Seller Hub card; H.264 MP4 playback in the test browser.
- [ ] 17 small test files (test-pattern photos and clips) remain in storage: 15 from this session's temporary test member, 2 from the earlier session. Their posts are deleted. Removing them needs the owner's approval (a live storage change).
- [ ] Finding, needs owner decision: members cannot remove their own files in the pictures storage area (no read rule), so the app's "remove unfinished upload" step does nothing there; fixing it is a live storage-rule change.
- [ ] Next, review documents only (nothing applied): (6) sold-only-after-payment + 30-minute relist: exact SQL, payment-confirmation changes, scheduled check, expiry and race protections; (7) staff personal passcodes with Owner-approved recovery: schema, hashing, lockout, authorization, reset, audit log.

## Dec 8 2026 — accepted-offer checkout completed in Preview (not published; no live database, payment-setting or real-order change)
- [x] Payment page lines, order record and receipt all use the accepted offer; verified with a real test-mode payment ($2.00 offer on a $94.33 listing: $2.00 + $0.80 + $0.11 tax + $0.40 processing = $3.31 charged and receipted).
- [x] Server refuses to start a payment that would charge an accepted-offer item above the offer.
- [x] Receipts list item, shipping, tax and processing fee from the order record (before: one combined amount without tax and fee).
- [x] Cancel offer button in the cart and the server cancel flow (closes open payment pages first). Waits on the database change below.
- [x] 30-minute unpaid release inside the existing 5-minute check, off until switched on; never applies to offers accepted earlier.
- [x] Carrier and service choice before payment (test checkout): real carrier rates confirmed in isolation.
- [x] Isolated checks: database rehearsal 49/49, payment 18/18, carrier choices 10/10, full suite 2,050 passed / 9 skipped, build OK.
- [x] Owner approved and applied Dec 8 12:24 UTC: migration 0143_accepted_offer_release (offers may be cancelled/expired; server-only release function, browsers refused). Buyer cancel is on.
- [ ] Waiting for owner approval: set ACCEPTED_OFFER_EXPIRY_FROM to start the 30-minute release (still off); publish.
- [x] Real order PB-001069: owner chose "Correct it now"; on reading it the order already stored $2.80 with $0.80 shipping (the cart's own correction had run), so no manual change was made. Owner chose to KEEP all agreement records left by deleted test accounts — do not delete.
- [ ] Not checked: Cancel offer pressed by a real signed-in buyer on screen (would release a real offer).
- [ ] Not built, needs approval (payment/fulfilment change): carrier choice for real payments, and making the seller's label follow the buyer's chosen service.


## Dec 8 2026 (22:10 UTC) — listing availability, stored Reel pictures, Your Activity (Preview only; live database unchanged)
- [x] Cause of closed listings showing as buyable found and corrected platform-wide in the app; database correction rehearsed 37/37 in release-candidates/listing-availability (awaiting approval).
- [x] New Reels store their preview picture; homepage shows it first.
- [x] Your Activity page (first part).
- [ ] Next: Saved Items "sale pending" wording; Reel picture backfill for older Reels; rest of Your Activity (Vault views, Post/Listing/Vault drafts, shows, video continuation); Universal Saved Center; Settings & Privacy Center; Smart Search remainder; Community, Notification Center, messaging, Group Flex Live, Universal Create, personalization; logo request at #20.
- [ ] Waiting on owner: approval card for Break Wheel inside the isolated draft; approval of entries 1 and 2 in release-candidates/phase-2-platform/APPROVAL_PACKAGE.md.

- Dec 8 23:55 UTC (owner 23:42: finish partial requirements, seven languages, no temporary builds)
  - [x] Entry 1 applied after the six safeguards; account saving verified in two signed-in browsers (pins, PB Bazaar saves)
  - [x] Private Save button (PB Bazaar, Community posts, Reels) and Saved Center division lists; Create menu and Save texts in seven languages
  - [ ] Verify post and Reel saves in a browser; Save for PB Hub, Vault, PB Trade
  - [ ] Seven languages for Settings & Privacy, Notification Center, Saved Center frame, Your Activity, Pinned, Appearance, Bids & Offers, Protection, Home titles
  - [ ] Test P1-12 and P1-13; signed-in runs for the 8 awaiting approval; then the 9 unstarted (Group Messaging first)
  - [ ] Native iOS/Android check of account saving (needed before P2-4 counts as fully verified)

- [x] Security package parts 1, 2, 4, 5, 8, 9 applied live (Dec 9).
- [x] Security package parts 3, 10, 6, 7, 11 applied live (Dec 9, owner chose apply now, publish later).
- [ ] Waits on the owner publishing: public Giveaway Draw and Break reveal work again; then signed-in giveaway, wheel and Break check on a private test show.

## Dec 9 00:46 UTC — final implementation directive (39 requirements; resume here)
- [x] A-1 Level and XP moved to Discover; A-2 PB Hub / PB Bazaar / Community header labels and icons (verified signed in on the website)
- [x] 11 live protections: 21/21 forbidden attempts refused on the live database (self-undoing test); Preview screens read against each rule; old in-browser draw/spin code removed
- [ ] Legitimate offer, bid, tip, giveaway, wheel and Break runs on screen with test members in a private test show (beta invite screen blocks new test members: needs an invite code for the test member)
- [x] Group Messaging (P2-8) database candidate (131 checks) + screens + Create Group Chat built Dec 9 01:45; off-state verified on screen
- [ ] Group Messaging remaining: group picture, Share-to-group from the Share sheet, photo/video/voice messages, GIF library (provider decision), @mention alert on-screen check with ordinary usernames
- [ ] Remaining Settings entries (login alerts, Flex Live preferences, deactivation)
- [ ] P2-9, P2-11, P2-13, P2-16 drafts, P2-17, P2-18, P2-19; Phase 1 leftovers (P1-1, 6, 9, 10, 14, 15)
- [ ] Black-and-gold pass (gold prices/headings/selected navigation, green transactional), then seven languages
- [ ] Ask for the official logo at P2-20; full beta test pass; request publication


- [x] Dec 9 01:57: real offers, Marketplace bids, giveaway draw and prize wheel spin run as two test members (40/40); everything removed, invite code switched off.
- [ ] Still to run with test payments: Live tips, Break Wheel reveal, insurance claim, Live sale receipt, cancellation request on a paid order; and click-through of Offer/Bid/Draw/Spin buttons on screen.
- [x] Dec 9 01:48–02:00: Group Messaging database step applied (0152, identical to rehearsal, existing records unchanged) and group chats run on screen with two test members (12 checks pass; test groups removed).

## Authorized continuation — profile, collections and layout recovery
- [x] P2-13: real-account profile section organization and owner QR/link sharing; desktop/phone navigation and seven language displays verified. Requirement remains partial; remaining profile content/privacy/customization acceptance stays open.
- [x] P2-12: existing private collection creation/removal synchronized across two test devices. Extend collection identifiers/selectors to all existing saved divisions; real eligible-item acceptance remains open where public inventory is unavailable.
- [x] P2-04: Home reorder/hide and desktop-link order verified across two test devices; failed-save retry preserves local edits and confirms the recovery on the other device. Native acceptance and remaining customization remain open.
- [x] P2-06 automatic Community activity: approved database update live as 0156 plus deleted-post fix 0157; newest daily backup confirmed Dec 9 12:20:48 UTC. 54 isolated checks and real two-member feed/link/reaction/comment/repost/share/opt-out/privacy/deletion/duplicate checks passed. Test records cleaned, invitation off; native verification remains. Do not publish.
- [ ] Continue all authorized A–E leftovers and isolated draft/media/call preparation; no production release, financial activation or publication without separate approval. Reconcile finalized request costs before continuing; stop at 150 cumulative credits.

## Dec 9 2026, 16:50 UTC — Package 1 results and corrections
- Fixed: a conversation whose messages the database let through without a request (staff, order partners) was hidden from the Chats list; now listed (rule tested, seen on screen).
- Added: owner control for who sees each Vault item (Vault page). Root cause of "my public Vault does not appear": every real item is still set to Only me; no database rule was changed.
- Added: GIFs in Live Chat (not yet tried in a running show).
- Verified already working (earlier reports were wrong): Create Group Chat in Create menu; all six Saved Center sections (PB Hub, PB Bazaar, Vault, PB Trade, Community posts, Reels); account-saved layout; Sign out of other devices; Muted accounts.
- Isolated draft "Offer and payment screen runs": 7 of 8 runs passed; test payment cannot mark a Marketplace order paid by design. Report lives in the draft (docs/development/commerce-screen-runs.md), not yet accepted into the main project.
- Still open: shipping shortfall recovery at payout (database rehearsal + approval), Settings entries Unfamiliar login alerts / Flex Live preferences / Account deactivation, mid-call Flex audience change, catalogue-wide typo search, Saved alerts for price drops and restocks, international address check, Live Smart Checkout full run, native app acceptance, final regression pass.

## Dec 9 2026, 17:15 UTC — owner follow-up (commerce wording, Vault confirmation)
- [x] Making Vault items Public always asks first (single item and select-all); checked on screen with the save stubbed, owner's 34 items untouched.
- [x] Vault offers show an Offer history for the buyer and the owner (same permanent record as Marketplace offers).
- [x] A held Marketplace item says "Reserved — sale pending" instead of "1 available".
- [x] Offer history names why a hold ended: buyer cancelled, or not paid in time (rule tested). The permanent record keeps one "released" step; the reason is the offer's final status.
- [ ] Not verified with real records: Vault visibility save across two accounts (needs a test member with Vault items); Vault offer history with a real offer.
- [ ] Still to run in the isolated copy "Offer and payment screen runs" (owner must send the instruction in that draft's chat): automatic 30-minute release unwatched, full test-payment lifecycle, whole-Vault and bulk offers, Vault counteroffers and checkout, auction settlement. Then review and accept the draft in a turn of its own.
- [ ] Still open: shared-post check with two ordinary members, GIF in a running test show, Saved Center save/remove/reload per section, shipping shortfall rehearsal, login alerts, Flex Live preferences, deactivation.

## Dec 9 2026 17:30 UTC — independent work while the isolated draft runs
- DONE: unfamiliar login alerts. A member is told in their notifications when a device not seen before signs in (never on the first sign-in); Settings entry opens Sessions. Also repaired staff sign-in alerts to the Owner, which were silently refused (0 ever delivered). Not yet watched on a real new-device sign-in.
- REHEARSED, NOT LIVE: shipping shortfall recovery. scripts/shipping-margin-isolated/run.sh passed all 164 checks again, but its shortfall functions do not exist in the live database (release-candidates/shipping-margin-revenue was never applied). Financial change: needs the owner's separate approval.
- WAITING: Flex Live preferences and account deactivation both need somewhere in the database to keep the choice (member_synced_state accepts only five kinds; profiles has no deactivation field). Not started; each needs a prepared, rehearsed change and approval.

## Dec 9 2026 19:16 UTC — unified platform correction project (owner-authorized)
- [ ] Owner answered: switch on the automatic 30-minute release of unpaid accepted offers from today (Dec 7 Dark Dugtrio order untouched).
- [x] 30-minute release switched on (setting saved 19:17 UTC). It runs from the published site, so today's Jolteon hold is released at the next publish; the preview run stopped at an earlier live-show step by design.
- [x] Reels is its own Home section; profile videos no longer show as Community posts (seen on screen, desktop and phone width).
- [x] One compact announcement per member for Public Vault activity in the Feed and on Home (33 posts folded into one; nothing deleted).
- [x] Compact Public Vault entries on Home; Explore Vault opens that member's Vault.
- [x] Trending: one grouped announcement per seller for promotions (rule tested; not seen on screen because both boosted listings are currently held or unavailable).
- [x] Home listing sections avoid repeating each other (rule tested).
- [x] Seller Hub: Awaiting Payment, Needs Shipping, Shipped, Delivered, Cancelled or Expired, Refunded, Failed; totals show cents (seen on screen).
- [x] Counteroffer button on the listing page for sellers; buyers can answer a counter with their own price (database step 0176 live after 33 rehearsal checks; buttons not yet clicked with two real members).
- [x] Cancel accepted offer in My Offers (button added; not clicked).
- [x] Vault: Select items, Select all, Deselect all, Make Public (asks first), Make Private, Show all items; new items follow the Vault setting.
- [x] Vault announcements exist and show only while the Vault is public (database step 0177 live after 26 rehearsal checks).
- [x] Saved Center: saved posts and Reels show caption, author and picture and open the exact post or Reel; saved Vault items open the exact item (rules tested; owner has no saved posts to see on screen).
- [x] Offer and order notices open Offers & Sales, My Offers or the seller's orders.
- [ ] NOT BUILT: automatic Vault ownership after a purchase (awaiting delivery, received, refund reconciliation) for every sale type. Needs its own database step on the payment path and a rehearsal.
- [ ] NOT BUILT: reminder when five minutes of the payment window remain; exact-offer scroll from a notice; price and availability on every saved entry type; Saved searches reopening with filters; investigation of old orders showing two statuses.
- [ ] NOT VERIFIED: buyer and seller counter exchange on screen with two members; competing selling-method combinations run end to end; Trending announcement with a live boost; iPhone and Android devices.

## Unified emergency project (Dec 9 2026, approved 21:02 UTC)
- [x] Vault in the top bar; Trending promotions only; Upcoming Shows, PB Bazaar and PB Trade rows on Home; larger Community cards and thumbnails.
- [x] Dedicated pages: /trending, /sold; Public Vault collections; PB Hub banner; Live page actions under the tabs.
- [x] Negotiation rules live (migration 0179) with shared negotiation and payment views.
- [x] Recently Sold: owner confirmed paid-and-verified (Dec 9 2026 22:40 UTC); no change needed.
- [x] Dark Dugtrio: owner chose to put it back on sale (Dec 9 2026 22:42 UTC). Done by hand because the old failed order blocks the automatic release: offer marked expired, open unpaid order PB-001072 marked cancelled (kept), listing reopened at $94.33, both members told; payment provider showed no payment page for the buyer. PB-001069 untouched.
- [ ] Old contradictory orders (PB-001000, 001005, 001015, 001045, 001069): waiting for the owner's decision before any record is changed.
- [ ] Live show ranking by paid, free, then organic: no live-show promotion exists yet to rank by; needs the owner's promotion rules.
- [ ] Vault ownership for PB Bazaar orders, untracked and local-pickup receipt, and return-based reconciliation: not built.
- [ ] GIFs in the post composer; shared-message sync and staff code recovery need the exact fault the owner saw (existing parts found working in code, not re-tested on screen).
- [ ] On-screen run of a full negotiation and payment with two test accounts; phone app testing on devices.

## Approved unified emergency continuation — Dec 9 23:07 UTC
Original approved scope retained verbatim in docs/development/emergency-continuation-approved.md and emergency-remaining-corrections.md. Progress is separate; no original requirement is removed.
- [ ] Desktop/mobile rich Community cards and proportional content; every engagement control, stationary desktop arrows, swipe and both View All forms retained.
- [ ] Canonical My Store/My Storefront navigation; trade details/actions for eligible Marketplace and Vault assets using category-specific attributes.
- [ ] Labelled AI presentation reuse with two authentic photographs retained; no new generation assumed.
- [ ] Genuine private group multiparty calls with group authorization, invitation lifecycle, media and teardown; Flex security untouched.
- [ ] Community composer GIPHY and private-message shared-content synchronization verified across two accounts.
- [ ] Live-show paid/free/organic ranking without new prices; all-channel Vault acquisition, verified receipt/possession/returns with permanent history.
- [ ] Evidence-gated audited historical orders PB-001000/001005/001015/001045/001069; no refunds unless captured payment proven.
- [ ] Recently Sold latest delivery/receipt eligibility correction rehearsed without private field leakage.
- [ ] Two-account negotiation/payment expiry/inventory end-to-end sandbox verification; desktop/mobile browser evidence; native/physical device status separate.
- [ ] Preserve and complete every earlier open emergency requirement; no publication or real financial activation.

### Current continuation evidence (not final completion)
- Home desktop 560×320 and phone 94%-rail rich cards checked; canonical My Store links and exact trade details implemented. Marketplace-only preselection remains incomplete.
- GIPHY composer posted successfully; two test members verified private shared feed post delivery, edit synchronization and deletion revocation. 85 tests pass; no native/physical device proof.
- Historical status changes blocked: PB-001000 paid/shipment/event evidence and PB-001045 captured sandbox charge contradict prior uncaptured claims. All records unchanged. See docs/development/emergency-continuation-status.md for every open requirement and limits.

## Complete consolidated emergency work list — approved Dec 9 23:47 UTC
Scope kept verbatim in docs/development/emergency-complete-work-list.md. Nothing is removed from earlier lists.
- [x] No visible sideways scrollbars on browsing rows; Home announcement pictures fit on desktop (checked on screen at 1280px).
- [x] Automatic loading replaces every Load More button found (Community, Reels, PB Bazaar, notices, follower lists, profile posts). Marketplace, Vault, storefront and Saved load their full result in one go and had no button.
- [x] Cart redesign: 96–112px pictures, seller picture and name linked to the store, one Back, order summary with the exact total the payment page charges (checked on screen at 1280px and 390px with a temporary test order, then removed).
- [x] Accepted offers in the cart: asking price, agreed price, savings, reserved badge, live countdown with bar, Pay Now, Cancel Offer (built; not seen on screen with a real accepted offer).
- [x] Reposts: top of the profile Posts tab and in Community with the reposter's picture, full original, undo (checked on screen with a test member).
- [x] Historical orders PB-001005, PB-001015, PB-001069 corrected to cancelled/failed with audit entries; PB-001000 and PB-001045 untouched.
- [ ] Sales tax by destination: BLOCKED — Stripe Tax answers "not collecting" in every state because no tax registrations are entered in Stripe; switching now would charge $0 tax. Needs the owner's registrations (with their accountant), then the test checkout can switch.
- [ ] Shared Admin/Owner codes: none found in the app or database; personal staff codes are built but their database step was never turned on. Needs the owner to say where the shared code appears, and whether to turn personal codes on.
- [ ] Persistent Stories, profile Stories tab and Story Collections (needs a rehearsed database step).
- [ ] Private multiparty group video calls (needs a rehearsed security step for group membership).
- [ ] Automatic Vault ownership for PB Hub and PB Bazaar, untracked and local-pickup receipt, possession-based reconciliation.
- [ ] Live show ranking paid, free, organic; AI presentation covers on listings; Recently Sold delivery-or-receipt rule.
- [ ] Two-account negotiation and payment run on screen; real phone testing.

## Controlled real-money testing and continuation — Dec 10 2026 00:06 UTC
- [x] Prepared, not switched on: real Marketplace checkout only between listed test accounts (owner approval setting + account list, $25 limit per payment), tax only from Stripe's destination answer or the payment stops; Owner read-out on the Tax page. Rule tests pass; no real charge was attempted.
- [ ] WAITS ON OWNER: add tax registrations to the real Stripe account (none today; test account has New York), confirm the product tax code with the accountant, then approve switching on. Test accounts selected below.
- [x] Live show order: running paid promotions, then free, then the rest, on the Live page and Home; an ended promotion no longer keeps a show on top. Rule tests pass; not seen with a real promoted show (none is running). No free show promotion exists yet.
- [x] $9.25 shipping on the "charizard 40" test order explained: the listing has no card game set, so it was priced as a general package, not a single card. Rule left unchanged.
- [x] Personal six-digit staff access codes: APPLIED LIVE Dec 10 2026 00:30 UTC as migration 0180 with the Owner's approval (150-check private rehearsal incl. notices and a record-keeping switch-off; applied body identical). Updated Dec 10 00:45 UTC per Owner clarification: direct personal-code entry. Owner's actual creation form seen without authenticator prompt; no code was saved. Entering a saved code, reset requests and Owner approve/decline remain privately rehearsed but not exercised on real staff accounts.
- [x] Owner chose personal-code-only portal entry Dec 10 00:45 UTC. Account MFA and Owner authenticator recovery remain unchanged; no extra portal authenticator step while personal codes are installed.
- [x] Controlled test accounts (Owner answer Dec 10 00:44 UTC): Owner = seller; both @TheOnePieceShop and @MeekM = authorized test buyers. Verified account IDs against user_roles and saved the three-account server allowlist. Test verifies both buyers remain blocked without separate activation approval and outsiders remain blocked after approval.
- [ ] Controlled testing activation still BLOCKED: neither Admin has a delivery address yet; live Stripe tax registration, product tax code confirmation and explicit configuration approval remain required. LIVE_CONTROLLED_TESTING_APPROVED and LIVE_SELLER_SALES_RELEASED remain unset; no charge attempted, no publication.
- [x] Verified /admin signed in as Owner: personal-code creation form visible, zero authenticator inputs, no page errors; no code submitted. 34 targeted tests passed; build OK. Account MFA, Owner authenticator recovery, staff Owner-approved resets and server code enforcement unchanged.

## Emergency continuation — Dec 10 2026 01:00 UTC (owner upload "Continue the entire consolidated emergency")
Owner list kept in docs/development/emergency-continuation-dec10.md. Still one assignment; nothing earlier is removed.
- [x] Saved Stories: Save to profile and private-archive switches in the Story composer and in My Story Archive, Story collections (name, cover, reorder, hide, delete), Stories tab on profiles. Database step 0181 live after a 38-check rehearsal. Seen on screen with a test member (post, archive switches, hide/show, owner profile tab) and as a signed-out visitor on a public profile at phone width. Not seen: a follower or close friend opening a saved Story after its 24 hours (rehearsed in the database only).
- [x] Test accounts screen for the Owner and Admins (/admin/test-accounts): list, add by username, remove, history; Owner notified when an Admin changes it. Database step 0182 live after a 32-check rehearsal; payment gate now reads this list and stays closed without the Owner's approval. Seen as the Owner (three accounts, testing off) and refused for an ordinary member. Add/remove not clicked on the real list; an Admin's view not seen.
- [x] Recently Sold: owner confirmed again (Dec 10 01:19 UTC) "as soon as paid"; no change.
- [x] $25 limit recorded as a temporary testing restriction, not a platform rule.
- [ ] Correction to earlier notes: automatic Vault ownership after a paid purchase IS live (step 0178, Marketplace, offers, PB Hub, live shows). Still open: PB Bazaar orders, untracked delivery and local-pickup receipt confirmation, return-based reconciliation.
- [ ] Private multiparty group video calls.
- [ ] Free live-show promotion (paid and organic ordering exist; no free promotion feature yet).
- [ ] Catalog-matched presentation covers on listings.
- [ ] On-screen two-account run: accepted offer in the cart, counteroffers, countdown, cancel, reservation; itemized totals against a real test payment.
- [ ] Staff code: create a code, reset request, Owner approve/decline on real staff accounts (needs staff to do it, or the owner's go-ahead to use a temporary staff test account).
- [ ] Browsing speed on pages that load everything at once (Marketplace, Vault, storefront, Saved).
- [ ] Controlled real-money testing still waits on: Admin delivery addresses, real Stripe tax registration and product tax code, the Owner's explicit approval.
- [ ] Physical phone app checks (cannot be done from here).

## Owner clarification — Dec 10 2026 01:45 UTC
- [x] Live shows: each approved seller gets one free one-hour boost weekly, separate from Marketplace listings; reset Monday midnight Eastern, no carryover, no duplicate claims or automatic renewal; paid then free then organic, real-time countdown, expiry changes rank only and never interrupts video; Owner Dashboard can adjust allowance/duration. Preserve paid prices and all safeguards.
- [x] Recently Sold clarified again: successful payment only, including awaiting shipment/shipped/delivered; delivery confirmation is not required. Existing live v2 projection already follows this rule.
- [x] Dec 10 02:00 UTC: PB Bazaar Vault ownership applied (0183; 34 isolated checks) with multi-line quantities, restricted incoming items, delivery, cancellation-before-receipt and service-only retry. Existing paid Bazaar orders were not backfilled; no order was changed.
- [x] Existing catalog-matched presentation covers applied (0184/0187; 9 isolated checks + 6 app tests). Only genuinely AI-generated, confirmed-match images are labelled as AI; official catalog pictures are never mislabeled. Current public listings have no eligible generated cover, so their authentic photos remain unchanged. Marketplace, departments, Home, quick view and detail gallery share the rule.
- [x] Weekly free live-show boost applied (0185/0186; 27 isolated checks): approved seller, 1 hour/week, Monday Eastern reset, no carryover/renewal, concurrency and tamper protections, paid/free/organic ranking, live countdown, Owner Dashboard settings and permanent history. Preview Owner screen verified at 1/60 with zero claims; no real claim, setting save or stream change made.
- [ ] Still open: genuine private multiparty calls need the reviewed remote-track authorization boundary; local-pickup creation/handoff and receipt flow is not live (only untracked envelope receipt already exists); possession/return reconciliation beyond the existing reviewed Vault-restore cases; two-account payment/negotiation and physical-device checks.

# Dec 10 2026 — new official logo
- [x] Replaced public web logos, email/share files, favicons, installed-web-app icons, native icon/splash inputs and loading-screen artwork from the exact new master. Checked Home/Marketplace/sign-in at 1582px and 390px: square, loaded, no overflow or runtime errors; four slogan tests pass. PB Shield and financial settings untouched. Not published; installed native-app icons require a new distributed app build (not started).

## Honest repairs — Dec 10 2026 04:57 UTC
The full profile/community corrections and private-calling roadmap remain authoritative; completed work above is preserved.
- [ ] Repair remaining private-call entry points, incoming alerts and expiry cleanup; preserve server limits and public broadcasting separation.
- [ ] Unified profile/Community publishing: caption-free photos, regular video and GIPHY; preserve audience and one-source reads.
- [ ] Safe media editing and restricted retained deletion; verify synchronization and archive access.
- [ ] Verify follower lists and answered requests without replacing completed fixes.
- [ ] Verify targeted tests and real browser flows; document outstanding native/device and financial prerequisites honestly.
- [ ] Continue previously open authorized emergency items; no publication, real charges, Reserve or Rewards activation.

### Repair evidence within the additional 15-credit authorization
- [x] Call reliability repairs: latest-account/latest-read guard, five-second visible-page fallback, participant refresh during calls, accurate leave/decline failures, camera-switch failure preserves the current camera. Server limits remain unchanged.
- [x] Call alert expiry: server rejects ended/expired invitations and departed inviters; web push has the remaining TTL; the worker refuses expired pushes and the open app closes stale call notifications. Native delivery/locked-screen behavior and genuine two-person media are NOT VERIFIED.
- [x] Photo edit failure removes only newly attached media after confirmed rollback; failed pre-publish preparation cleans earlier uploads. Chosen photos now have individual remove controls. Saved profile changes invalidate Community/shared/repost caches.
- [x] Real browser test with a test account: discovered and fixed the same-file reselect bug after removing a chosen photo (file input remounts when selection size changes). Exact photo post fcee6484-2852-410e-93ea-45c9bd459310 rendered its real image in Timeline and Photos, then disappeared after retained deletion and reload. Readback confirms one retained image and no live post. No runtime errors. Earlier test attempts created words-only posts, not verified photo posts; their retained records and this photo record remain permanent under the existing policy.
- [x] Owner browser verification at 1280px and 420px: both profile follower lists open (17 visible followers, 4 following); the @timmy013120 chat has voice/video controls and no request notice. Community sidebar Followers verified on desktop; the sidebar is absent on phones. Recipient-side/cross-device request synchronization is NOT VERIFIED.
- [ ] Photo-only posts still need the existing caption constraint updated and rehearsed; unified regular-video/GIPHY publishing and individual removal/replacement of already-published photos remain open, not hidden by the chosen-photo removal control.
- [ ] Outstanding call remote-track authorization, physical iOS/Android tests, two-account calls and negotiations, and earlier financial/receipt prerequisites remain open. No publication or payment activation.
- [x] Final verification: 71 targeted tests passed across eight files; current preview build OK, no whitespace errors. Reported balance 21.26, down 9.24 from the 30.50 authorization baseline; this is workspace balance movement, not an exact per-request invoice. No shared schema/policy change, public release, real charge or new paid service.

### Continued repairs — Dec 10 2026 10:16 UTC (owner approved using all remaining credits, 17.42)
- [x] Photo-only profile posts: words are optional when a post has a photo (database step 0190 relaxes the caption rule only; words-only posts still need words). Seen as the Owner: empty post refused, photo-only private post 68df85e7 published, shown with its photo, then deleted through the retained-delete path.
- [x] Profile post box: GIF picker and regular video for new posts, published through the existing Community GIF/video paths (public, shown in Community and on the profile); profile feed posts now draw GIFs instead of raw text. Controls seen on screen; an actual GIF post and video post from the profile were NOT published in a check.
- [x] My Vault draws 48 items at a time with Show more; value, cost and the daily snapshot still use every item. Owner's Vault (34 items) loads without errors; the Show more button itself not seen (needs more than 48 items).
- [x] Removing one photo from a published post (Remove this photo in the edit box): staff-only copy and a history record are made first; the last photo of a post without words is refused. Replace = remove, then add. Six rule tests pass; seen as the Owner on a private test post (photo removed, words stayed, post then deleted). No one-step Replace button.
- [x] Dec 10 10:34 UTC: pickup-code database step APPLIED LIVE as 0191 with the Owner's approval (identical to the 36-check rehearsal; zero pickup records, members and visitors refused). Earlier note follows.
- [ ] Local pickup codes — handover part built and rehearsed, NOT live: buyer code panel and seller code entry are on both order screens but stay empty until the database step is applied (release-candidates/local-pickup, 36 isolated checks, four-hour payout countdown per the Owner; not applied, and must be extended for the Owner's Dec 10 Local Pickup Center roadmap — Accept Item, identity checks, appointments — which waits on approval). Order screens not re-checked signed in after this change (build OK only).
- [ ] Local pickup — still unbuilt: sellers cannot offer pickup on a listing and checkout has no pickup choice (skip shipping, register the pickup), so no order can become a pickup yet.
- [ ] Two-account call and negotiation runs, Marketplace/storefront batching, phone app builds: not started.

### Continued repairs — Dec 10 2026 10:36 UTC (owner approved up to 50 of the added 150 credits)
- [x] Order screens re-checked signed in as the Owner after the pickup change: My Orders and Seller Hub orders open, no pickup panel, no errors or failed server calls.
- [x] One-tap Replace photo in the edit box (new photo attached first when there is room, old one goes through the kept-copy removal). Seen as the Owner on private test post 'Photo replace check 9f0b287ba5': one photo before, one different photo after, words kept, post then deleted. The new photo is added at the end, not in the old position.
- [x] Two-person negotiation in real browsers (Owner as seller, authorized test buyer @TheOnePieceShop, listing Dark Dugtrio): offer 5c5518dd — $50 offer, seller $90, three buyer counteroffers ($55/$60/$65) each answered, fourth not possible, buyer declined; the recorded deadline stayed exactly 30 minutes after the first seller counteroffer through every step. Offer 7c75c318 — $52, seller $88, buyer accepted: agreed price and pay countdown shown, a signed-out visitor saw Reserved (not sold), buyer cancelled unpaid, item back on sale, no order or payment left. Both offers and their history remain as permanent records. Paying an accepted offer was NOT tested (real sales stay off).
- [ ] Two-person call: PARTLY verified. Call 8aa1fea7 (Owner to @TheOnePieceShop, voice): started, rang on the other account on a different page, accepted, both screens showed two people, recorded as connected, Owner ended it and it closed. Sound could NOT be verified: this test environment cannot open the media connection (calling service answered 201/200, connection failed on blocked UDP), so hearing each other still needs two real devices. The pair now has the normal 4-hour call pause. Finding: calls use no relay fallback, so members on networks that block UDP cannot connect; adding one (Cloudflare TURN, a paid service) needs the Owner's approval.
- [x] Storefront Shop draws 24 items at a time and My Vault 48, both loading more by themselves while scrolling (the Vault's Show more button is gone, per the no-Load-More rule); search and filters still cover every item. Seen in a browser with 60 stand-in storefront items served to that browser only (24, 48, 60; search found 10 of 60); My Vault re-opened as the Owner with no errors (34 items, so its automatic loading was not triggered).
- [ ] Remaining open emergency items wait on the Owner: sound on calls needs two real devices; a call relay for blocked networks; Local Pickup decisions; publishing a real GIF/video post from the profile (public) as a check; phone app builds.
- [ ] Local Pickup Center roadmap (memory business/local-pickup.md): waits on the Owner's policy decisions and approval; not part of this budget.

### Post timestamps — Dec 10 2026
- [x] Every post shows date and clock time (profile owner and visitor views, Community Feed, community pages, Home, reposts, shared-post cards, Reel player and profile video tiles). Seen in a browser: owner profile, visitor profile, feed on computer and phone width, Home. Community page, repost and Reel views were changed but not opened.

- [x] @timmy013120: Admin role added (recorded), already an approved seller with onboarding done, added to the designated test accounts list with history. Checked signed in: feed, profiles and Home open. Seller Hub was captured before sign-in finished loading, so it is NOT confirmed. The staff portal asks this account to choose its own private six-digit code, which only the Owner may set, so staff pages were not opened.
- [x] Profile post layout corrections (Owner, Dec 10 11:19 UTC; memory features/profile-post-layout.md): same width, real picture, compact merchandise/achievement/Vault announcements with exact item links, shared header and controls; checked as owner and signed-out visitor at 1122px and 390px.
  - [ ] Open: pin for Community Feed posts (no pin field exists; needs a database addition and approval); post video proportions not confirmable in the sandbox browser; Community Feed page itself still draws single merchandise posts its own way

## Owner and team acceptance testing (requested Dec 11 2026)
- [ ] Report first: what already supports full team testing, what is missing, outside services and costs, credits needed (no spending past the checkpoint)
- [ ] One access-restricted test environment for the Owner and team with separate test accounts: every division (Marketplace Buy Now/offers/auctions, Live, Vault offers, PB Hub, PB Bazaar, PB Trade, Local Pickup), buyer + seller + shipping + Owner/staff flows, Stripe test mode, Shippo test labels, simulated carrier events clearly marked
- [ ] Team testing guide and shared pass/fail checklist
- [x] Local Pickup checkout in isolation: Stripe Tax at the pickup place, itemized price, tax kept apart, refunds, receipts, real Test Mode payment (320 checks, checkout-e2e.sh, Dec 11 2026)
- [ ] Pickup checkout still to connect: Marketplace commission + card-processing line, Vault ownership on completion, main Owner tax report, multi-quantity stock, staff refund button, re-run regression.sh with the checkout steps; live Stripe Tax needs the Owner's NY registration added and the default product type corrected (waits on Owner approval)
- [x] Explore Nearby by city or ZIP: built with the free public-domain Census list in the isolated pickup package (277 checks); results on screen wait for the team test copy
- [x] Dec 11 12:55 UTC: payment confirmation "does not belong to your account" fixed (direct read instead of Stripe search; proven in test mode); guarded team-test switch added so test payments settle orders only in a separate copy
- [ ] WAITING ON OWNER: create the separate team test copy (remix); then follow docs/development/team-test-setup.md there
- [ ] After the copy exists: settlement runs for Marketplace, Vault offers, auctions, Live Smart Checkout; shipping/label runs; team guide + checklist
- [ ] Meanwhile in the main project (isolated): pickup checkout commission + processing line, Vault ownership on pickup completion, multi-quantity stock, staff refund button, pickup tax in the Owner tax report, re-run regression.sh

## Priority completion directive (Dec 11 2026, docs/development/priority-completion-directive.md)
- [x] Pickup: commission + card-processing line, shared stock incl. multi-quantity, Vault ownership at handover, staff refund form, Owner sales and tax view, timed safety check-ins (isolated, 347 checks; full sale passes on the live-rules copy)
- [ ] Pickup still open: wallet credit at checkout and Live bids, $5 seller verification fee page, map, seven languages; liveness provider and live tax registration wait on the Owner
- [ ] Account deactivation, Flex Live preferences, Saved Center price-drop/restock alerts, typo-tolerant search (each needs an isolated database package)
- [ ] Shipping Reserve reconciliation + Owner page; over-recovered shipping return
- [ ] WAITING ON OWNER: team test project
- [x] Pickup second pass (isolated, 366 checks, Dec 11 2026): protection fee apart from commission by database rule, wallet credit at pickup checkout with split refunds, automatic one-time seller fee, More menu and listing entry points, Owner shipping recovery controls
- [ ] Next: account deactivation, Flex Live preferences, Saved Center price-drop and restock alerts, typo-tolerant search, pickup pages in seven languages, Home row of nearby pickups
- [x] Shipping shortfall: automatic return of an over-recovered amount — offset other amounts owed first, rest to the seller's next earnings release (Owner's rule Dec 11 14:47 UTC); isolated package + rehearsal
- [x] Dec 11 third pass: Flex Live preferences (live, account-synced); account deactivation, Saved Center alerts, typo-tolerant search packages (isolated, awaiting approval)
- [ ] Wire the earnings-release code to recover_seller_debt (debts + credits) on the team test project; deactivated notice on public profile; trade/auction saved alerts; trigram index before the catalogue grows

## Management Center and Universal Search (Dec 11 2026)
- [x] Marketplace category scroll behaviour (WP2-10)
- [x] Category-name search without accents in Marketplace (WP2-1, app side)
- [x] Marketplace: seller listings, PB Hub, PB Bazaar sections always shown
- [x] Universal search page: working top search, twelve Home sections, relevance, compact empty notes (WP2-4..9)
- [x] Required listing classification and search tags (WP2-2); Vault subcategory/brand/tags need new columns
- [ ] Existing listing category correction (WP2-3) — prepared in release-candidates/listing-searchability, needs approval
- [x] Management Center frame, 17 departments, dashboard, Finance workspaces, security alerts by account, Training Center (WP1-1/2/5/8/10) — dashboard, training and security alerts still to be seen by the Owner behind the personal code
- [ ] Case workspace with assignment and statuses (WP1-3), member profile sections (WP1-4), guided Add Staff (WP1-6), attendance improvements (WP1-7), Performance measurements (WP1-9)
- [x] Management access protection, Owner-only staff roles/suspensions and automatic management following — applied live Dec 11 2026 (0192, 80 checks).
- [x] Category correction (0193), corrected blocking rules (0194, 29 checks), Bazaar speed lookups (0195) — applied live Dec 11 2026.
- [x] Portal named by role; device alert grouping; attendance reminders and shifts to check; page-change connections 34 → 11, requests 66 → 33.
- [x] Support ticket case workspace, dispute conflict rule and written reasons, member activity summary, per-staff case counts — built and rule-tested; signed-in screen check behind the staff code still to do.
- [x] Staff Activity and Idle Time Tracking — applied live Dec 11 (migrations 0196, 0197); signed-in screen check behind the staff code still to do.
- [ ] Trace slow first loads on /vault/discover, /market, /my-listings; Bazaar title search lookup; production figures after publishing.
- [ ] Owner decision: may members block a staff member's personal account (live rule today: never)
- [x] Temporary Automotive Vehicle Lock — screens locked (Automotive page, listing form, item page, search, bulk, Vault sale, live queue), Owner control panel on /admin/vehicles, seven languages; 41 rule tests, checked on desktop and phone.
- [x] Vehicle lock database protection applied live Dec 11 2026 (migration 0198, 107 checks); Owner switch is off. Owner panel not yet seen on screen (behind the staff code).
- [x] Professional Storefront Customization Editor V2 — full-page editor at /store-editor (nine sections, live desktop/tablet/mobile preview, Save/Preview/Reset/Exit), colours/palettes/HEX, backgrounds, fonts, button and card styles, logo and banner tools, section order and visibility, featured products, collections, templates, private drafts, publish; database applied live (0199, 45 checks); 11 rule tests; 16 on-screen checks as @timmy013120 on desktop and phone; seven languages.
- [ ] Storefront editor follow-ups: featured products and collections were not seen on screen with real listings (test store has none); per-store Recently sold for shoppers needs its own reviewed public list (not built).
- [x] Account saving: a refresh now always asks the account again (the 20-second shared answer added for speed could hide another device's change); the 3 failing tests pass.
- [x] Home default order updated Dec 11 2026 (ten listed sections visible; Upcoming Shows and PB Trade available but hidden by default); members' own layouts kept.
- [x] Home Quick Access: department-category rail above Stories, all 11 departments plus All, real department pages, personalized ordering without hiding choices; verified on desktop and phone.
- [x] Personalization window extended with departments, card categories, sports leagues, franchises and buy/sell/trade intent; existing account fields synchronize choices, unrelated interests survive, and title-led interests guide Recommended For You. Signed-in save/readback checked on the authorized test account, then its original choices were restored.
- [ ] Platform-wide launch readiness audit (docs/development/launch-readiness-audit-directive.md) — waits on the Owner's go-ahead.

## Critical Launch Readiness (isolated draft, Dec 12 2026)
- [x] Seller approval notice fault reproduced, repaired and regression-tested in the draft (40 checks)
- [ ] Apply the seller approval repair to the live app — waits on Owner approval
- [ ] Scenarios for the six repaired-but-untested notice steps
- [x] Stripe test settlement on the draft's own data: live-show and Marketplace cart orders settled by genuine signed provider events, label, simulated carrier scans, delivery +4h and app refund verified (scripts/live-sale-test)
- [ ] Phases 1-6 and the Owner-only Launch Readiness page — wait on credit authorization (balance below the pause point)
- [x] Dec 12: repaired — label purchase for unpaid orders, duplicate refund notice, test checkout not recognising test sellers, test orders missing seller-paid processing, test payments not refundable
- [ ] Refunding one item of a multi-item payment refunds the whole payment (reproduced in test mode) — needs Owner go-ahead for per-order refund allocation; commission also stays recorded after a full refund
- [ ] Owner steps: store STRIPE_TEST_PUBLISHABLE_KEY; replace the Shippo test key with the live key when real labels should start; set the Stripe public business name and statement name to PullBid Live (buyers currently see the Owner's personal name)
- [ ] Still untested: Buy Now from a listing, offers, live bidding to automatic charge, PB Hub, PB Bazaar, PB Trade, Local Pickup paid run, sign-in emails, native apps, live video, load

- Dec 12 evening: fee rule corrected (no counter); Live Smart Checkout wired to real test holds (off for real payments); dispute 48-hour periods; VIP automatic take-back; address-protection bridge. Open: live CJ quotes in a Bazaar cart, sold-item cart update on screen, remaining translations, real media, provider-delivered notices (needs team copy).

## Main version changes brought into this draft (Dec 15 2026)
- [x] Profile/Home release: exact seven-file repair applied to main; 2,805 regression tests passed (9 skipped), plus signed-in desktop/phone checks (large-camera preparation, invalid-file rejection, identity validation, Home order, Quick Access and personalization). Published Dec 12 2026 at 20:47 UTC (b89a0311); public site returned HTTP 200 and Home order/Quick Access passed desktop and phone checks. Published commit confirmed by platform; all ten drafts preserved.

## Team Testing consolidation (Dec 15 2026, this draft only)
- [x] 78 Team Testing database changes reviewed one by one; 69 brought in as one proven change (0232), 9 test-only left out
- [x] PB Hub launch switch starts closed (Owner answer Dec 15)
- [x] App files brought in and building; full test run (3,299 passed); nine signed-in screens opened
- [ ] Owner inspects the draft preview before anything is accepted or published
- [x] Draft (Dec 11 2026): seller launch promotion strip above the navigation and its terms page; hidden until the promotion and real seller sales are both on. Open (needs Owner approval): Owner Portal control for wording, schedule and on/off, which needs a new database record.
- [x] Draft (Dec 12 2026): launch promotion items 2-8 (migrations 0201-0202): eligibility at activation, linked-account history, hold-then-use on payment, payment-time 14-day test, scope incl. Vault offers (Owner answer), proportional refunds. Offer stays off.
- [ ] Founding Member campaign (Dec 12 2026): rules + 17 tests built (src/lib/foundingMember.ts); plan in docs/development/founding-member-plan.md waits on the Owner's approval of records, attribution order, verification level, cap handling and budget before any database or money work; then rehearsal, dashboard, counter, terms, badge, Owner controls.
- [x] Smart Welcome and Daily Inspiration brought into the consolidated draft's Home heading (Dec 15 2026). The premium draft's separate Light/Dark setting was NOT brought in: this draft already has the newer Dark/Light/Auto theme in Appearance, and two theme systems would conflict; Owner informed.
- [ ] At the approved release, after publishing: create the five-minute schedule for /api/public/hooks/live-tracking-sync (288 runs a day) and confirm the carrier service is in live mode on pullbidlive.com/admin/shipping-health.
- [ ] Owner decision: PB Bazaar "CJ only" versus the Shopify catalogue sync (every 3 hours) and Shopify items at checkout that exist today.

## Dec 16 additions
- [x] Founder Account statement (balances, running balance, search, filters, details, PDF) — built; on-screen check behind the Owner staff code still to do by the Owner.
- [x] Editing windows and pop-ups stay inside the screen (shared fix) — verified in a phone-sized browser; real iPhone/Android check by the Owner after publishing.
- [x] Marketplace previous/next listing — verified in the browser on phone and desktop sizes.
- [x] Early Member badges: applied live with Owner approval Dec 16 2026; nine exclusions recorded and Original 50 #1-#8 assigned in exact registration order. Live badge reads verified; all 57 isolated checks and five app tests passed.

## Management Center and company identity (Dec 16 2026)
- [x] Management Center: eight expandable categories, path, Quick Access, recently visited, Action Center, compact timesheet reminder (browser-checked desktop and phone).
- [x] Management search: tools plus members, staff, founders, orders, tracking numbers, tickets, reports, listings, live shows by role (real-data read check; on-screen record results not seen behind the staff code).
- [x] Restrictions: account chosen by search or from a search result, with current restrictions and open orders; no member ID typing.
- [x] Footer (five sections), 27 company pages at /info, announcement bar, seven languages.
- [x] Customize PullBid Live editor (/customize): drafts, preview sizes, publish, reset, version history, restore; records live as migration 0249 (62 checks).
- [ ] Social links: waiting for the Owner's "social update".
- [ ] Original Dec 15 18-section identity text: not found in the project; waiting for the Owner to supply it.
- [ ] Awaiting Owner check with the real staff code: editor save/publish against the live records, search record results, restriction form account card.
- [ ] Not built: cookie-preference switches (no optional cookies exist), newsletter sign-up, Quick Access sync across devices, transactions/withdrawals in search, opening a specific ticket or report from a search result.

## Dec 17 2026 — Sales tax compliance (in progress)
- [x] Every shipped purchase asks Stripe Tax for the delivery address; flat state table removed
- [x] Owner Tax Center: jurisdictions, taxable/untaxed sales, refunds, liability, registrations, downloads (not yet seen signed in as the Owner)
- [x] PB-001002 and historical audit report (docs/verification/sales-tax-compliance-2026-12-17.md)
- [ ] Paid end-to-end test per sales channel showing tax collected, recorded and reconciled
- [ ] Waits on Owner approval: storage for per-county/city tax lines and recording each sale in Stripe's tax reports
- [ ] Waits on Owner/accountant: state registrations in Stripe, product tax codes per department

## Dec 17 2026 — Seller Fees and pricing policy audit (queued after sales tax)
- [x] Side-by-side report (docs/verification/seller-fees-audit-2026-12-17.md)
- [x] Seller Fees page and legal pages corrected; 2% Live buyer fee removed from pages and calculation
- [ ] Line-by-line sweep of translated help/FAQ text, onboarding, receipts and banners (page files already guarded by a test)
- [ ] Waits on Owner: Live processing rule (first 3 vs the Dec 12 no-counter rule), PB Store rename everywhere, promotion counted on delivered sales
- [x] One versioned approved fee schedule used by pages and payment calculations (src/lib/approvedFeeSchedule.ts)

## Dec 17 2026 — State-by-state tax obligations (Owner answer 14:02 UTC)
- [ ] Per-state register (50 states, DC, territories): registered / registration required but incomplete / no obligation (with recorded reason) / unknown — needs a database change and Owner approval
- [ ] Checkout rule per state: registered = collect; required-incomplete = block + alert Owner; no obligation = allow, $0, reason recorded; unknown or failure = block (today every unregistered state is treated as unknown and blocked)
- [ ] Economic nexus monitoring: sales and transaction totals by state against Owner/accountant-confirmed thresholds, alert before registration is needed
- [ ] Stripe registration sync into the Tax Center; filing deadlines and remitted amounts recorded by the Owner
- [ ] Per-county/city/district amounts stored per order (prepared package release-candidates/tax-stage3)

## PB Store / PB Hub separation (Owner, Dec 17 2026)
- [x] Restore the name "PB Store" everywhere the company trading card retail store is referenced (menus, policies, emails, receipts, six languages)
- [x] PB Hub tab stays visible and clickable for all members and opens a Coming Soon / Under Construction page
- [x] Take unfinished PB Hub functionality out of active homepage sections and purchase flows until Phase 2 (keep all code, tables, inventory, orders and financial records; no delete, rename or merge)
- [x] Live processing: counters removed everywhere (code, pages, six languages)
- [ ] "Buyer Platform Fee" wording: waits on the Owner's legal confirmation (card rules treat a credit-only pass-through as a surcharge whatever it is called)
- [x] State tax register applied live (migration 0256, Dec 17, Owner-approved); every line starts Unknown
- [x] Checkout connected to the register (quoteTax → tax_checkout_decision, fails closed); not yet exercised with a real test payment
- [x] Tax Center: Owner register screen (status, thresholds, filing dates, remitted, alerts, blocked payments); not yet viewed as the Owner
- [ ] Tax Center: Owner notifications for alerts, Stripe registration sync, per-jurisdiction amounts per order
- [ ] PB Store emails/receipts: confirm wording on a real PB Store order once the store opens
- [x] State-by-state tax register: prepare and rehearse in isolation (Owner approved preparing it Dec 17); show the exact database change before applying
- [x] PB Store: its own top-bar tab beside PB Hub and PB Bazaar, plus its Home and Marketplace sections once the Owner opens it (Owner answer "Both", Dec 17)
- [x] Fee name setting applied live (migration 0257, Dec 17, Owner-approved); stays "Card processing". Owner control in Finance → Platform; cart, offer, Smart Checkout and payment screens read the name.
- [ ] Fee name: emailed receipts, order receipt pages and legal/pricing pages still say "Card processing" in fixed text; update them before the Owner ever switches the name (needs Stripe and counsel confirmation first)
- [x] Tax review fixes: Live offer holds and Smart Checkout holds reach the Owner's tax record; territories saved as their own country follow the register; PB Store shortcut shows "opens later"
- [x] Processing Reserve prepared and rehearsed in isolation (release-candidates/processing-reserve, 14 checks); applied live as migration 0258 (see below)

## Staff Portal and member privacy separation (Owner, Dec 17 2026)
- [x] Private profiles open for staff only in the Staff Portal (/admin/member-profile): staff code, recorded reason, 30-minute expiry, audit record
- [x] Regular /@username treats staff as members: no form, same view; photos need the portal's named access (server-checked), so nothing carries over
- [x] Automated checks for Owner, Admin, Moderator and Support; Admin checked on screen (regular page and portal up to the staff code step)
- [ ] Not exercised with a real staff code: reason form, granted view and photos in the portal (needs the Owner or a staff member to try it)
- [x] (applied live Dec 18 2026 as 0259) Audit findings needing a database change and Owner approval: (1) Admin/Owner see posts and Stories of deactivated accounts everywhere; (2) Admin/Owner with the staff code unlocked can read full member account rows from any page; (3) the database step that opens a private profile does not itself require the staff code (the server does)
- [x] Processing Reserve applied live (migration 0258, Dec 17, Owner-approved)
- [x] Processing Reserve screen in Finance → Platform (figures, Owner funding and adjustments, history); not yet viewed as the Owner
- [ ] Processing Reserve: connect payments (collected lines, Stripe deductions, refunds) — needs separate Owner approval

## Seller pricing and platform advantage (Dec 17 2026)
- [x] Seven tiers, rolling 30-day qualification and 30-day rate protection prepared (replaces the monthly package, removed): rules, database package (35-check rehearsal), switch off; real sales unchanged.
- [x] First-time seller promotion 5% prepared with the tiers; lower valid rate applies; today's enrollments stay 3% until activation.
- [x] Seller Growth Dashboard on the Seller Hub Overview (rate, tier, rolling sales, protection countdown, expiring sales, projected tier, graph, forecast, goals, achievements, community growth).
- [x] My Selling Rate, Seller Tiers & Benefits, calculator, Home strip, Become a Seller, Seller Fees and Owner Finance updated to the new rules.
- [x] Personal notices (close to the next tier, protection ending, upgrade, renewal, change) built; switched off until the tiers start.
- [x] All page texts, comparison rows, tier names and diagram labels in seven languages (machine-translated).
- [x] Processing Reserve daily run skips fully recorded payments (tested with 500 payments).
- [x] Owner approved Dec 22 2026 (Option B): tier package applied live (0281), real sales switched to the tiers, hourly upkeep job started.
- [x] Seller Hub weekly commission card no longer shown under the tiers (the Growth Dashboard shows the rate).
- [ ] Owner screens for personal agreements and the fraud review (database steps exist and are tested; no screen yet).
- [ ] Waits on the Owner (unchanged): email test, Codemagic builds, Apple Developer credentials, Stripe "Sellers" test destination, release approval.

## Live video failure in the Owner's real-device test (Dec 17 2026, 20:24 UTC)
- Root cause (confirmed with Cloudflare's own records): the seller's broadcast reached Cloudflare ("connected" over WebRTC from 20:25 UTC), but the viewer address saved on every show was built from the account ID instead of the address Cloudflare returns. That address answers "not found", so every viewer waited for the host's video. Every show since the first one carries this.
- Fixed: `create-stream-input` now takes the viewer address from Cloudflare's response (deployed; a new channel was created, checked and switched off). The app also corrects saved setups from the broadcast's own address. Test: `src/test/livePlaybackAddress.test.ts`.
- Also changed in preview (needs a release to reach pullbidlive.com): no auction round starts before the broadcast has connected; "Tap to unmute" no longer sits on top of the waiting message; "Ready" reads "Next item ready"; signed-out viewers no longer make failing co-host video requests.
- NOT verified: real video frames, sound, chat, bidding and reconnection across separate devices (the sandbox cannot receive live video). Live auctions stay not complete until the Owner's next real-device test. Shows created before the fix (the Dec 17 test show and one scheduled show) still carry the wrong address: start a new show.

## Live streaming corrections and viewing upgrade (Dec 17 2026, evening)
- [x] Independent review: scan auto-start checks the broadcast and start lock; refused voice starts leave queue cards queued (11 targeted checks passed; not real-device evidence)
- [x] Searchable Go Live categories (own categories, primary, popular, recent) — sell, stream-type dialog, OBS defaults
- [x] Buyer screen in sections; video control bar; compact bounded chat; join notices local; auction section with countdown and fee figures
- [x] Buyer camera enlarge / all cameras from the published layout; seller camera names only
- [x] Server check of the broadcast before a round starts
- [x] Shared player and floating mini-player; background sound setting; lock-screen controls; iPhone background-audio build flag
- [ ] Real-device verification (checklist in docs/verification/live-streaming-corrections-2026-12-17.md) — waits on the Owner's devices
- [ ] Database-level refusal of a round start without a connected broadcast — needs Owner approval of a database change
- [ ] Android in-app picture-in-picture (native code + test build); separate full-quality camera feeds (cost decision)
- [ ] Flex rooms and the host's own screen keep the previous layout

## Controlled production release of four database upgrades (Dec 18 2026, 04:31-04:50 UTC, Owner-approved)
- [x] Before starting: live steps matched every recorded fingerprint; none of the new parts existed; record fingerprints saved (docs/verification/production-release-2026-12-18.md)
- [x] 1. Staff privilege separation: migration 0259, verified
- [x] 2. Member activity status: migration 0260, verified (a signed-in beat and a batched read answered against the live database)
- [x] 3. 100% payout eligibility (0261) and seller protection (0262), verified: four seller records at 100%, orders and the payout request unchanged
- [x] 4. Seller Agreement 1.1 and listing pause (0263), verified on pullbidlive.com: 3 sellers asked once, bid/offer/purchase refused on a paused listing, an unpaused listing unaffected
- [x] Account deletion now also removes the two activity record tables
- [ ] Owner: accept Agreement 1.1 on the seller account (Sales & Wallet -> Review and accept) so its 10 listings return to sale; enter the staff code once in the Owner Portal and confirm it opens
- [ ] Two-physical-device proof of activity status and live video; payouts on request, the nine real Stripe notices, account rlav to Manual and the $9.50 correction remain separate approvals
- [ ] Dec 18 14:10 UTC: payout control in force after publish; 7npx on request; seller notices verified. rlav waits on the next publish (corrected "payout on its way" check), then read back. Still open: first unattended hourly run, withdrawal sender (approval), $9.50 (Owner button), Tax Center states (Owner), Smart Disputes check (Owner), job-history table (approval).

- [x] Dec 18 16:20 UTC: all three seller accounts on request; onboarding prefill and readiness sync built (publish pending). Seller payouts partial; 11/18, 67/79.
- [x] Dec 18 17:25 UTC: $9.50 closure verified; Tax Center Stripe match, bulk change and threshold notices built (publish pending). New York registered in Stripe; register still 56 Not reviewed (Owner step). 11/18, 67/79.
- [x] Dec 18 18:05 UTC: tax thresholds recorded per jurisdiction (47), four no-tax states recorded, territories blocked; withdrawal sender limited to test accounts with job 40 (publish pending). 11/18, 68/79.
- [x] Dec 18 18:46 UTC: Owner confirmed New York-only office, staff and stock; 47 below-threshold jurisdictions recorded as no current obligation with individual thresholds and 47 history lines; four unresolved territories remain blocked. 11/18, 68/79.
- [ ] Owner: publish the controlled-testing fixes; switch production testing on; real New York purchase, delivery and withdrawal; two-device live test; then switch testing off.

## Live streaming, camera and responsive upgrade (Owner directive Dec 19 2026)
Built in preview, not published. Real-device tests are still open.
- [x] Review findings 1, 2 and 5: one database recovery step prepared and rehearsed (41 checks); findings 3 and 4 fixed earlier.
- [x] Own sections for video, chat, auction controls and seller tools on phone, tablet and computer, for buyers and sellers.
- [x] Chat: compact, expanded and hidden; message box attached; resizable column; join and leave lines with a hide switch.
- [x] Camera Manager with Reconnect, Replace, Remove, Add; camera left open after removal fixed; all cameras down pauses new bids.
- [x] Buyer view: one camera, side by side, small movable window, zoom, pin, reset.
- [x] Live shipping figure matches the charge ($0.78 no longer shown).
- [ ] Waits on real devices: iPhone, Android, tablet, USB camera unplug and replug, several cameras, OBS, Companion Mode on two devices, buyer and seller at the same time.
- [ ] Waits on the Owner: apply the unpaid-win recovery package; approve a card-processor check tested in the payment test environment; then the expiry setting.
- [ ] Not built: camera transfer between seller devices, extending a round when cameras fail, pinch zoom, Companion camera management from the second device, saved shipping profiles in the live picker (needs the Smart Shipping database change).

## Live streaming retest after publishing (Owner report Dec 20 2026, 13:12 and 13:16 UTC)
- [x] Viewer picture off-screen on phones: the first camera now fills the picture sent to viewers (it was a small window in the upper-left of a black picture), the automatic crop applies only to outside encoders, and zoom and camera choice reset on joining and on switching camera. Checked with a test camera in the auction room and by tests; not yet seen on a real phone.
- [x] Regular Live Auction camera: the auction room and Flex Live use the same camera code; the auction room opened a test camera here. The failed attempts were Edge on pullbidlive.com, the working Flex one was a phone in the preview. Camera Manager now shows the browser's own answer (error, permission, cameras offered) under the message.
- [x] Live Now: a show appears only after video is confirmed, by design; the two failed shows never sent video. Round start is still refused without a working broadcast (checked).
- [ ] Waits on the Owner: publish, then the real two-device test (seller on computer in Edge, buyer on phone); if the camera fails, send the "Details from your browser" line.

## Four recurring repairs — Dec 20 2026 final review
- [x] Account-backed tour dismissal and reset; tour merge tests pass. Real second-device persistence is still an acceptance check.
- [x] Picture activity migration 0270 and tour preference migration 0271 applied; historical backfill added 15 posts without notifications; isolated picture rehearsal passed 57 checks.
- [x] Independent review corrected: profile Posts and picture engagement now use the existing anonymous, policy-enforced public projection for automatic post IDs; hidden/deleted/opted-out activity fails closed. Ordinary posts remain untouched. Two focused tests pass.
- [x] Store About and Sold no longer represent pending/failed reads as zero sales or an empty order history. Checked on desktop and phone layouts.
- [x] Camera selection, additional-camera retries, last-frame preservation and camera-safe viewer Fill implemented and regression-tested; no bidding safeguards bypassed.
- [x] Content measurements in local preview: MeekM visitor identity 5.44s desktop / 5.31s phone, owner identity 1.26s / 1.21s, actual store tabs 3.31s / 3.18s. Earlier visitor baseline was about 7.4s; not a controlled benchmark or a measurement of all images loading. No instant-loading claim.
- [ ] Acceptance: close a tour and verify another real device; verify public picture change, shared engagement and hide/delete revocation with separate accounts.
- [ ] Real cameras and separate buyer device: Regular Live and Flex, USB removal/reconnection, front/rear selection and discovery without refresh. Not production-ready until this passes.
- [ ] Store redesign announcements retain the existing 24-hour limit; cover updates are text-only announcements. These limitations are not represented as fully completed visual redesign sharing.
- [ ] Independent full-quality camera tracks remain unapproved: existing publishing is one composite; architecture and actual provider-cost decision required before separate streams.
- [ ] Publication remains Owner-controlled. Orders, financial transactions, shipping and email were not modified by these final review fixes.
- [x] Final regression suite Dec 20 14:55 UTC: 4,091 passed, 0 failed, 9 previously skipped; 484 test files passed, one skipped. The existing playback test now flips a full signature byte instead of potentially changing only unused base64 bits; security expectations unchanged. Latest compilation entry build OK.

- Dec 20 2026 evening: PB Bazaar search applied live (0272); Audio-Only built for OBS-style public shows (provider refuses sound-only on browser-camera shows); provider low-delay mode measured and NOT switched on (stalls, per-input change, beta) — waits on a real OBS test and the Owner; smaller pictures preview-only until the resizing cost is confirmed. Report: docs/verification/production-readiness-2026-12-20.md.

## Live moderators — Owner request Dec 21 2026 00:17 UTC
- [x] Promotion now saves (it was refused by the database while the screen said "promoted"); adding by name finds members again. @timmy013120 promoted on the Owner's show from the preview.
- [x] MOD and HOST badges on messages; red new-message alerts between Public Chat and Private Team Chat; "Send warning" in the member menu (posted in Public Chat).
- [ ] Waits on a second device: the promoted moderator's own screen (Private Team Chat tab, ban, warning, announcement) signed in as that member.
- [ ] Needs the Owner's approval (database change): a private warning only that member sees, and a recorded warning history.

## K.O., moderator tile and timed chat notes (Dec 21 2026)
- [x] K.O. descriptions for host/viewer; all-member request dialog in Live list and accepting show; host keeps not-live requests pending and resolves a current live destination when accepting. Browser checked with simulated requests; not deployed.
- [x] Preserve existing dashboard tiles and add MOD with count and one-tap management; fixed timed notes outside message scrolling, every duration 1–10 minutes, countdown, expiry and clear. Regular Live and simulated Flex checked at desktop, short desktop, tablet and phone sizes.
- [x] Review findings fixed: alert settings preserve latest K.O./Live choices; floating chat controls accept taps. 229 focused tests pass.
- [x] Protected database candidate rehearsed: 53 checks, including concurrent retries/replacements, role revocation, private audience, rate limits and record-preserving recovery. No shared schema changes.
- [ ] Owner approval of release-candidates/live-ko-notes/schema.sql, then final live safety check and application. Until then request/note writes explain that the update is pending instead of claiming success.
- [ ] Real host/member/moderator devices: request without watching/live, go live then accept, countdown across devices, revocation, Regular/Flex. Physical camera and buyer viewing verification remains open separately.

## K.O. offline destination search (Dec 21 2026)
- [x] Search privacy-approved member identities and live show titles; followed-member suggestions prepared behind the approved-update boundary; explicit Live / Not live yet labels. Actual search finds @timmy013120.
- [x] Offline selections retained; protected handoff rechecks current public show or ordinary profile. Simulated Regular/Flex buyers reached the profile. Real handoffs await the database update.
- [x] Protected offline handoff/recipient notices prepared and rehearsed: 22 isolated checks pass; recovery keeps records; no shared migration.
- [ ] Owner approval of release-candidates/ko-offline-destinations/schema.sql; exact live-dependency safety check, application, then real cross-account handoff/notices. Earlier live-ko-notes approval remains separate.
- [x] 18 focused tests, eight simulated Regular/Flex screen-size checks, two viewer profile redirects, actual member-search check, review fixes and compilation pass. Physical-device and actual recipient-notice verification remain open.

## Live room package + featured picture (Dec 21 2026 02:30 UTC)
- [x] Owner-approved K.O. database updates applied after the final safety check (rehearsals 53/53 and 22/22 re-run; live dependencies matched): migrations 0274 (all-member requests, timed notes) and 0275 (offline destinations). Real cross-account requests, notes and handoffs still need separate devices.
- [x] Removal from one live: the dashboard never named who acted, so the database refused every removal while the screen said "banned". Now saved through one shared step, reversible ("Let back in"), removed members listed for the host, blurred removed screen now and on rejoin, chat refused by the server, removed member leaves Watchers. Permanent removal is the host's Block. Browser-checked as host with a made-up watcher (ban and let-back-in rows confirmed in the database) and as a simulated viewer at 1504x851 and 390x844.
- [ ] Removal on real devices with a real non-staff member (staff accounts such as @timmy013120, an Admin, are refused by an existing protection rule). Bids by a removed member are blocked on screen only; a server-side bid refusal would need its own reviewed database change.
- [x] Removed moderator loses badge, tools and Private Team Chat at once (room-wide refresh signal plus 15-second backstop); removing a moderator from the live ends the role on every path. Two-device confirmation still open.
- [x] Viewer chat photos: approval screens and the server check on photo delivery are built; database change rehearsed 31/31 in release-candidates/live-photo-approval. [x] Applied live Dec 21 2026 (migration 0276, owner-approved, identical to the rehearsed file). [ ] Two-account check on a real show: viewer photo waits, host/moderator approves or declines.
- [x] Watcher list: one reporter per page, no removal on re-draw, failed reads keep the list, watchers judged by when this device last heard from them (2.5-minute allowance for background tabs). Unit-tested; real multi-device confirmation open.
- [x] Comment names: looked up as the signed-in member, so members no longer show as "Collector" (checked on the team post: @kia_mercedes21).
- [x] Dashboard: the 8 tiles always in view, Mods tab second, weekly boost in its own tab when space is short.
- [x] Team picture post first in the Home Community section and the Community Feed until Jan 4 2027 02:32 UTC. The post's audience is Followers, so only followers see it; making it Public is the Owner's choice.
- [x] Poster-only "Who reacted" list; profile-picture announcements show the current name, link to the current profile and open the picture with reactions, comments and sharing.
- [ ] The enlarged profile picture on a member's page has reactions only when the picture's own Community post is found; @kia_mercedes21's is not matched yet (see notes).
- [x] Code review: 2 medium findings fixed (moderator role ends on every removal path; a later mute never lifts a removal).

## Mobile host layout — Dec 21 2026
- [x] Compact phone auction dock: Item Setup beside Bid #, equal-width actions, detailed settings on demand.
- [x] Preserve readable chat, camera capture and existing host controls; tablet/desktop unchanged.
- [x] Read-only simulated host browser checks: 360x740, 390x844, 420x912; active-round display and existing settings; 820x1180 tablet and 1280x1800 desktop retain original controls. 180 existing regressions pass.
- [ ] Physical phone camera/broadcast acceptance remains open; no sale, broadcast or publication started by these checks.

## Reposts and Flex cameras — Dec 23 2026
- [x] A repost carries the original post's reaction bar: reactions and comments made on a repost count on the original and show on every repost; the repost count shows on the original, for its author too.
- [x] Flex picture (host and viewers) has its own box beside the chat and above the controls (Auction Live boxes unchanged); own Reels show their repost count; the Flex start page lists every connected camera once the browser allows the camera; the Flex room offers each other connected camera with one tap.
- [ ] Real two-camera check of Flex on the Owner's computer (cannot be simulated here), plus what Flex viewers see.


## Real payments for PB Bazaar and Local Pickup, tax territories — Dec 25 2026
- [x] Tax Center: American Samoa, Guam, Northern Mariana Islands and U.S. Virgin Islands recorded as No obligation on the Owner's decision (56 of 56 decided; each with its own history line). The assistant did not verify the territories' tax rules; no threshold recorded for them. New York's filing frequency and next due date are still blank.
- [x] PB Bazaar real payments built behind an Owner switch, preview only: one checkout for test and real, address decides, tax through the state register, notices and refunds stay with the order's own payment account, Owner card and Real/Test labels on the staff screen. Tests + signed-in browser check of the preview (still a test checkout there).
- [x] Database change applied live Dec 25 2026 (migration 0285, 66-check rehearsal, live hashes rechecked first); the Owner switch is off, so the published site keeps "checkout isn't open yet".
- [ ] Waiting on the Owner: add the two payment notice types, publish, then open real PB Bazaar payments and make one small real purchase and refund.
- [ ] Owner approvals, each separate: apply the database change; add "checkout expired" and "refund updated" to the real payment notices; publish; open real payments; one small real purchase and refund as proof.
- [ ] Not proven: a real PB Bazaar card payment, refund and payment notice (possible only on the published site after approval).
- [ ] Found, not changed: a test PB Bazaar purchase in the preview lowers the real catalog's stock count and creates Vault items, because test orders live in the app's own records. Needs the Owner's decision (keep test purchases to the separate test copy, or leave as is).
- [ ] Local Pickup real payments and real ID checks (Owner: prepare with paid ID checks; sellers paid like Marketplace): built in the preview behind two Owner switches that start off; database change rehearsed (120 checks) in release-candidates/local-pickup-live-payments, APPLIED LIVE Dec 25 2026 (migration 0284, both switches off). Waiting on the Owner, one at a time: publish, confirm Stripe Identity on the live account, open real ID checks (billed per finished check), switch Local Pickup on and open payments, then one small real pickup + refund as proof. Not built: automatic seller debt when a refund take-back fails. Not verified: any real payment/ID check; the Owner card in Pickup Finance (needs the staff code in the browser).

## Live host notice, departures and audio — Dec 25 2026
- [x] Item-photo details start folded on computers as well as phones; open and close on request, including the voice-phrase editor. Camera capture and ready indicator remain available. Browser checks exercised the real shared control in a local-only harness at desktop and phone sizes; no show, photo upload or sale started.
- [x] Flex and Auction Live share an 8-second departure grace period, a 2-second notice window and a 1-second recheck. Page exit releases presence; returning from the browser's page cache retracks. Short reconnects and another device remaining in the room still suppress departures. Shared regression tests cover the new timing.
- [x] Both browser broadcast audio mixers request interactive latency; the collaboration mixer also resumes on start. Viewer buffering hints apply independently so refusal of one never skips the other. No camera layout, OBS/provider setting or auction rule changed.
- [ ] Physical host/viewer lip-sync check and real member exit in both Flex and Auction Live await separate-device testing. Audio mixer involvement is not a confirmed root cause; these latency adjustments are not proof the reported voice lag is resolved. Not published.

## Payment release control repair — Dec 25 2026
- [x] Owner-approved single-row fix applied live as 0286: PB Bazaar payment switch, Local Pickup payment/ID switches and failed-check limit. Both recovery scripts corrected too; no existing rows or permissions changed.
- [x] Existing disposable rehearsals with the repaired controls: PB Bazaar 66/66; Local Pickup 120/120; every repaired update/recovery explicitly targets its settings row.
- [ ] Owner retry in the published page remains unverified. No real payment or ID check performed; switches remain off until the Owner opens them.

## PB Bazaar checkout messages, order search and automatic fulfillment — Dec 25 2026
- [x] Checkout tells the buyer what to fix: each address box shows its own message (ZIP, state, street, city, name) before anything is sent, and every checkout refusal now has wording in all seven languages (none did, so buyers only ever saw "Checkout couldn't start."). A full state name is refused instead of being cut to two letters. Customer wording no longer names a supplier.
- [x] Owner Portal search recognises PB Bazaar order numbers (BZ-...).
- [x] Automatic supplier fulfillment for CJdropshipping built and switched off: stock re-check, order, price/profit/limit checks in the database, balance payment, tracking, customer notices, staff notices for exceptions only, Owner page (limits, emergency pause, supplier checks, money, exceptions). Database package rehearsed (195 checks) in release-candidates/bazaar-auto-fulfillment; unit tests for the decisions and the CJ steps; signed-in browser check of the checkout messages and of the Owner page in its "waits for approval" state.
- [x] Dec 26 2026: Owner-approved automatic fulfillment database package applied live as 0291 (byte-identical); 0292 adds lookup indexes. Dependency hashes matched before and after. Desktop and phone-sized Owner dashboard checked: no pending-approval screen, spending controls and money summary visible. CJ and Shopify diagnostics exercised without buying or paying.
- [ ] Automatic buying/paying still OFF: spending limits now approved/saved Dec 26 ($150/order, $2,000/rolling-24h, 5% AND $2 increase, 10% AND $1 net profit). CJ funding (last diagnostic $0.00), publication and schedule activation still pending (previous proposal every 5 minutes = 288 runs/day). Shopify has catalog-only access; ordering/payment access unavailable. No real automatic supplier order/payment proven.
- [ ] Not proven: any real CJ order or payment, and whether the CJ account may pay from its balance (only the first real payment shows it). Not checked in a browser: the Owner Portal search (needs the Owner's staff code). The applied Owner fulfillment dashboard was verified Dec 26 2026.
- [x] Code review: 2 high findings fixed (a cancelled or refunded order is never sent to a supplier and never paid for, also when a payment was already started; the pause is re-read before each order is sent). Open note: an order taken and then paused or switched off waits silently and shows only in the Owner page's status counts.
- [ ] Not built: orders with items from two suppliers (stay manual); automatic cancelling of a supplier order when the customer is refunded before payment (it is held and never paid, staff cancel it at the supplier).
- [ ] Real order BZ-2BA0E2FBD0 ($20.29, Shopify item) is paid and waits for the Owner: approve and buy it by hand, or refund it.
- [ ] Shopify items (Owner, Dec 25 2026: the store belongs to a supplier): automatic buying needs that supplier's ordering and payment access, which the app does not have (it only reads their catalog, stock and shipping prices). Until the Owner obtains it, Shopify orders stay with staff as exceptions/manual approval.
- [x] Dec 25 21:01 UTC Owner report: after paying PB-001083 (paid, confirmed in database) the confirmation page said 'Unable to check payment'. Cause: the page only recognised staff verification payments. Fix: Marketplace/offer checkout records its payment page for the buyer; confirmation proves the recorded page, the paying account and the buyer's own orders. 6 rule tests + full suite 4,560 pass. [ ] Not yet seen with a new real payment; needs publish for pullbidlive.com.

## Shipping label workflow and Sales & Wallet (Owner request Dec 25 2026 23:12 UTC)
- [x] Six seller shipping stages on every paid seller-managed order, with Generate Shipping Label visible without opening the order.
- [x] Saved return addresses (several, one default, carrier-validated), picked per label; no company address fallback.
- [x] FROM and TO addresses kept permanently per label (orders, envelopes, PB Trade); database change applied as 0290.
- [x] Buyer delivery address locks once a label exists or its purchase starts (tracked and envelope).
- [x] Test-mode carrier check for PB-001083: FROM and return = seller, TO = buyer, $0.78 letter rate, no real postage.
- [ ] On-screen check of the new seller order card while signed in as a seller (not done).
- [ ] PB Trade: return address picker on the trade label screen (today it uses the sender's default automatically).
- [ ] Wallet reconciliation: adapt the itemized ledger idea to the 100% / four-hour rule (needs its own isolated rehearsal and approval). Sales & Wallet is already a Seller Hub section (Wallet & Payouts).
- Premium UX draft: not merged, by Owner decision.
- [x] Universal packaging on seller labels (envelope, padded/poly mailer, S/M/L box, custom; card envelopes only for eligible items; prefilled, seller confirms) — Dec 25 2026
- [x] Seller labels come only from EasyPost (no Shippo backup label): no homemade address sheet as a substitute, real EasyPost errors shown (Dec 25 2026)
- [ ] Label still not opening for the Owner in his own browser (reported 00:15 UTC Dec 26): reproduce from his preview logs and fix

## PB Bazaar automatic supplier spending limits — Dec 26 2026
- [x] Rehearse the two additional rules ($2 increase cap and 10% margin) with the existing $150/order, $2,000/rolling-24h, 5% and $1 floors; prove permissions and reversal without losing records.
- [x] Apply the approved change and set initial limits with permanent history, without switching on purchases or payments.
- [x] Make every limit adjustable in the Owner dashboard; require sufficient supplier funds, recheck pause, refuse duplicate purchasing/payment and notify the Owner on exceptions.
- [x] Check the real Owner dashboard, focused tests and independent review; no actual supplier order/payment.
- [ ] Live automation remains dependent on funded/verified supplier payment access, publication and scheduled worker activation. Shopify ordering/payment access is unavailable.

Evidence: Dec 26 2026, local disposable database 232/232; preview signed in as the Owner, desktop 1280×1800 and phone 390×844, six limits exactly read back after reload, editable controls and emergency pause enabled without note. Five focused test files, 83/83 passed (including actual card-fee identity, funding before placing/payment, and late pause). Independent review: clean, 0 critical/high. Shared database: 0293 applied identical to candidate, two controls/two private cost columns confirmed; initial limits saved with Owner-attributed history and verified. No supplier order/payment or publication. Existing old orders without other-cost snapshots fail closed into exceptions rather than estimate fees. Live end-to-end and actual supplier payment are blocked, not passed. External supplier spend: $0.

Credit cost recorded during this request: 15.80 credits so far (not a final bill); 0.16 covered by daily free allowance. No supplier spending or external purchase was made by these checks.

## Android app build (Dec 26 2026)
- [x] Website no longer asks the app for a sign-in feature the installed build lacks; Google/Apple continue in the phone's browser and return to the app through a sealed handoff. In preview, not published.
- [x] Apple offered on website, iPhone and Android (browser-based on Android); passkey wording follows the device.
- [x] Codemagic Android recipe: feature check on the project and the built files, passkey support in the web view, signed .apk artifact, signing fingerprints printed.
- [x] Downloads, exports and label printing inside the app go through the phone's share sheet (needs the new build); notification switches show inside the app.
- [x] Live room (Auction and Flex, host and viewer) sits inside the status bar, cutout and side bars; Back and show-switch buttons are 44px. Checked with simulated insets, not on a physical phone.
- [ ] Owner: run a new Codemagic Android build after publishing; then confirm on the BLU phone (Google, Apple, passkey, label print, Back button).
- [ ] Owner: for a copy installed straight from Codemagic, send the SHA-1/SHA-256 the build log prints, or install through Google Play testing, so Google's built-in sheet, app links and passkeys can be trusted for that copy.
- [x] Every full-screen layer and every screen without the top bar now starts inside the status bar, cutout and system navigation (one shared rule); checked with simulated insets.


## Security & Sign-In (Dec 27 2026)
- [x] Sign-in screen: optional Remember username and Keep me signed in (website, Android, iPhone share one screen).
- [x] Quick sign-in by fingerprint/face/screen lock offered once after sign-in, only with consent; device passkey, nothing biometric or password stored.
- [x] Settings → Security & Sign-In: quick sign-in, passkeys, remembered username, keep signed in, recognised devices (remove), active sessions; old sessions links open it.
- [ ] Owner: confirm on a physical Android phone and iPhone after publishing and new builds (quick sign-in inside the app, Keep me signed in ending when the app is closed).
- [ ] Google sign-in in the Android app showing a Lovable address and not finishing; missing launcher logo: re-test on the BLU phone after publishing and a new Codemagic build, then fix what remains.

## My Vault selling setup and automatic trade shipping price (Dec 27 2026)
- [x] Agreement + Stripe setup asked when selling, offers or trading is switched on from My Vault, Add item and Post a trade; collecting stays open.
- [x] Trade label step shows the carrier price on its own (package from the trader's items).
- [ ] Trade label step not yet tried on a real accepted trade (none exists); check on the first one.
- [ ] Database-side refusal of listings from members without store setup: needs Owner approval for a database change.

## Marketplace saved cards and mobile wallets — Dec 27 2026
- [x] Secure embedded Marketplace checkout limited to cards (eligible wallets remain), Link disabled, optional card saving enabled and gold button/dark surrounding brand settings applied. Stripe retains its light inner card panel; no custom card fields. Taxes and settlement unchanged.
- [x] Reuse the buyer's verified saved-card Customer where available; never attach another person's Customer or use production card records in sandbox. Only consented redisplay is shown; legacy auction-only consent is not widened.
- [x] Dec 27 2026: 54/54 focused tests, clean build, independent review 0 critical/high; genuine Owner-only sandbox checkout on desktop and phone: opt-in/out saving, completed $1 sandbox card payment, return confirmation inside PullBid Live, saved Visa shown on the next checkout. No real charge or customer order changed.
- [ ] Not published. Physical Apple Pay/Google Pay (including native app support/domain readiness) and real Marketplace checkout/saved-card reuse need Owner verification; headless Chromium has no phone wallet. Stripe controls button placement/eligibility, not a guaranteed mobile-only single button.

## Security findings — Dec 29 2026
- [x] Email-change alert goes only to the server-recorded previous address; live-start alert ignores records planted by other members (app code, tests pass).
- [x] 13 database safeguards prepared and rehearsed in isolation (release-candidates/security-findings-dec29, 64 checks + race + rollback) and the Flex host rule (flex-host-verification, 12 checks).
- [x] Flex host rule APPLIED LIVE Dec 29 2026 (migration 0295, Owner approval); the other 13 safeguards still wait for "apply the security rules".
- [ ] Apply both candidates to the shared database — waits on the Owner's explicit approval; then mark the 13 findings fixed.

## Urgent operational shipping correction — Dec 29 2026
- [x] Preserve Owner brief verbatim and save package-only fulfillment requirement.
- [x] Remove merchandise-code UI from shared seller fulfillment; desktop/phone read-only fixture check passes (not transaction proof).
- [ ] Order-policy candidate preserves guards in 22 local cases + rollback, but local baseline does not reproduce production REST recursion. NOT release-ready; needs faithful isolated REST reproduction before approval.
- [x] Investigate 15 old failures: outdated milestone/carrier fixtures and translation index corrected; full suite 4,807 pass, 9 skipped.
- [ ] Structural policy audit and separate security rehearsals complete; full dynamic/combined acceptance pending isolated runtime. Mark resolved and legacy admin refund controls conflict with trusted payment workflows.
- [ ] Complete realistic shipping/payment/refund/pickup/trade/withdrawal acceptance — blocked on faithful isolated app/REST/provider environment; no actual transaction success claimed.

## Dec 29 2026 — Staff attention correction and sold-item feed rule
- [x] Apply the sold-item feed rule live (owner approved in chat Dec 29 19:53 UTC; migration 0296)
- [x] Staff "Needs Your Attention": order alerts only for member requests needing staff; View Now opens unresolved requests with reason, member, order, time, urgency, status
- [x] Security investigations and PB Bazaar supplier exceptions keep their own alerts (unchanged)
- [ ] Not done: staff notice (bell/push) the moment a member asks for help; support tickets, disputes and reports keep their existing layouts

## Dec 29 2026 — Remaining corrections (work order 20:08 UTC)
- [x] Reproduce the live order save failure on an isolated database and prepare the repair (release-candidates/order-policy-repair; not applied)
- [x] Scan every live access rule for the same loop (orders UPDATE only)
- [x] Overdue-shipment and refund-due staff cases with staff notices prepared and rehearsed (release-candidates/staff-order-exceptions; not applied)
- [x] One combined approval package (release-candidates/owner-approval-dec29)
- [x] Hourly shipping job: seller reminders use an accepted notice kind; impossible cancellation record removed
- [x] Owner Portal: Refund and Remove from stream report truthfully when nothing changed
- [ ] Waits on Owner approval: apply parts 1, 2, 3; then confirm on live and mark security findings fixed
- [ ] Waits on Owner decision: should the Owner Portal Refund button send a real refund through the existing refund step?

- [x] Applied live Dec 29: order-save repair (0297), 12 security rules (0298), staff order cases (0299)
- [ ] Label link still browser-readable after package verification; staff-authorized reprint missing (needs database change + Owner decision)
- [ ] Owner decision: 4-hour wait for untracked envelopes after buyer confirmation

## Dec 29 — QA follow-up and locked-label release
- [x] Correct both Project monitoring findings: generic card matching/pricing and seller View Order navigation; focused tests pass.
- [x] Confirm actual published 946d0064 and persisted 21:00 UTC staff cases/bells; no customer notices or mutations.
- [x] Repeat 55-case staff exception closure/deduplication and switch-off rehearsal.
- [x] Prepare private locked-label files and audited staff-reprint exception; 30 isolated checks and safe recovery pass; no production application.
- [ ] Owner approval: apply label-file-lock/apply.sql and approve proposed single-use 30-minute reprint limit, then publish compatible corrections.
- [ ] Owner protected-screen check: Security alerts, matching investigation badge, help requests and exceptions after entering personal staff code.
- [ ] Owner physical check: legitimate finished-package label print/scan and authorized reprint on desktop/phone; no purchases by automated checks.

## Dec 30 2026 — Refund lock, escalated refunds and returns
- [x] Withdrawable amount: a refund lock on an order that is already refunded is no longer subtracted a second time (tests pass; not published)
- [x] Owner/Admin approve or deny the refund on escalated order requests; staff code required, never their own purchase (tests pass; not published; not clicked on a real request)
- [x] Audited staff release of settled payout locks prepared and rehearsed (release-candidates/payout-lock-release, 27 checks + switch-off; live preflight ok)
- [ ] Waits on Owner approval: apply payout-lock-release/apply.sql, then publish; the lock on the Owner's own sale PB-001002 must be released by another Admin
- [x] Delivered-order returns: Owner approved live release Dec 30. Applied 0300_order_returns and 0301_order_return_escalation; enabled ORDER_RETURNS_RELEASED for the public site only. Forty isolated database checks and switch-off/restore passed; 4,865 app tests passed, nine skipped. Repeat delivery preserves refund totals; failed completion remains in recovery; seller-decline escalation keeps decision history. Compatible web publication requested in this release; no automated real refund or postage purchase. Physical return shipment and protected staff decisions remain unverified.

## Fraud & Security correction (Dec 30 2026)
- [x] Review buttons: cause found (note under 10 characters with no hint; "Mark all" disabled whenever the list was partial, and it always was past 1,000 alerts). Rebuilt with exact server totals, paging and audited reviews; 23-check isolated end-to-end run as Owner and Admin (scripts/security-alerts-isolated/run.sh).
- [x] Risk-based sign-in assessment (signInRisk.ts): single signals are recorded closed; investigations need two or more signals.
- [ ] Publish, then the Owner confirms on the live site with their staff code (the screen cannot be opened without it).
- [ ] City/state and distance signals: the live site records country only (0 of 1,302 sign-in records carry a position). Waits on the hosting passing approximate location; until then distance-based signals stay silent.
- [ ] Purchase-time checks (at checkout rather than at sign-in) and enforced extra verification: need an Owner decision, since they touch payments.
- [ ] 1,115 older routine alerts and 3 new-country alerts on the live site: left untouched for the Owner's own audited review.

## Dec 30 2026 — Final production completion work order (18:12 UTC)
- [x] Stale payout locks: release function (0302) and prevention (0303) applied live; the two obsolete locks ($31.34 on refunded PB-001002, $23.75 on a removed order) released with audit records; 0 open locks. Stripe live search found no payment for either order id; no dispute or hold.
- [x] Locked label files and audited single-use reprints applied live (0304); 30-check rehearsal repeated.
- [x] PB-001000 (never charged) corrected to cancelled/cancelled; PB-001084 (failed, never charged) closed as cancelled; both recorded with their previous state (admin_action_log, order_record_corrected).
- [x] PB Bazaar test-payment orders stay on record, out of the staff working queue; 15 demo listings are expired and flagged, none in Marketplace search.
- [x] Old reconciliation jobs 14 and 15 retired (each refused nightly while 35 and 36 succeed); job run history applied (0305, read rules 0306).
- [x] Preview can no longer use the real postage key; shipping cost differences follow the postage actually in use.
- [x] Seller Hub: one name per section, all sections in the menu, Analytics is reports only, exact order times; staff portal shows only a sign-in prompt when signed out; retired provider wording removed.
- [ ] Owner approval: open withdrawal sending to every seller (setting is "testers only"; no request is queued; one old failed $9.50 request).
- [ ] Owner decision: remove the stored Shippo and test keys (code still reads the Shippo key for old tracking notices and label-refund checks).
- [ ] Not done from the layout audit: buyer order filter layers, Marketplace first screen, phone fixed bars, small tap targets, card-only wording, overlapping management tools.
- [ ] Preview shares the live database; only payments and postage are isolated there. Posts, messages and notices made in preview are real.

## Dec 31 2026 — 11:06 UTC work order
- [x] Withdrawal fee workflow built against a made-up provider (accept, net amount, collect once, retries, time limit, return, partial return, receipt, Owner line); sender holds fee-attached withdrawals; 18 new tests.
- [x] Stripe support questions and one Owner decision list (Founder 6 + seller amendment 6) saved in Files.
- [ ] Fee activation: Stripe's written answers, real collector for the confirmed method, database step for net payout amount (0202 compares the full amount), approved amendment + notice + effective date.
- [ ] Signed-in workflow tests on real records: refresh draft "Phase 1 buyer and seller workflow verification (isolated)" to the saved build, then run inside that draft.
- [ ] Staff bell/push the moment a member asks for help (still only in the attention panel).
- [ ] Phone apps: Codemagic builds and physical device tests (Owner).

# Operational repairs — Jan 1 2027
- [x] PB Bazaar catalog scan: cause found in live logs (one call lost its client, then the unreleased lease blocked the next minute); repaired with tests. CJ's daily request allowance was also used up on Dec 22 (their limit, not a fault).
- [x] Postage quotes and claims carry the delivery-address counter; inert until the database change is applied.
- [x] Retired 5% fallback fee rate replaced by the Standard rate (fees charged unchanged).
- [ ] Database package release-candidates/operational-repairs-jan1 (offer release, fee-rate stamp, address counter): rehearsed 53/53, waits on the Owner's approval of schema.sql as written.
- [ ] Sealed signed-in run in draft "Sealed verification Jan 1" (never to be accepted): waits on its report.
- [ ] Local Pickup: off on purpose (programme, real payments and real ID checks are three Owner switches); needs the Owner's decisions on paid ID checks and the failed-check limit, then a sealed run.
