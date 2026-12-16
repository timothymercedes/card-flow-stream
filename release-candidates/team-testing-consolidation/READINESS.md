# Consolidated draft — publication readiness report (Dec 15 2026, 21:15–21:50 UTC)

Draft: Critical Launch Readiness. Destination when approved: pullbidlive.com (never Team Testing).
Nothing was accepted, nothing was applied to the production database, nothing was published.

## Verdict: NOT yet ready to accept — four open points, listed at the end

## 1. Screens (this draft, its own data)
22 runs, about 900 page loads: member, seller and Owner on desktop (1280), tablet (820) and phone (390); buyer, administrator,
moderator, support and signed-out visitor on desktop and phone.
- 0 crashes, 0 error screens, 0 pages scrolling sideways, 0 missing pages (one address I typed wrongly, /studio, is not a page).
- Every page of the app (89 member pages, 39 staff pages) is still present; compared with the app, no page and no file is
  missing except one unused email helper.
- Home: Quick Access with the department cards shows on all three sizes; black-and-gold look intact; Appearance page shows
  colours, backgrounds, glow, live preview and Home section order; Vault pictures show.
- Staff: administrator, moderator and support are refused the Owner-only and finance tools (admin 11, moderator and support 24
  refusals each); the Owner opened Dashboard, Finance, Launch Readiness, PB Hub, Shipping Health, Communications, Withdrawals
  and Content Archive after creating a personal access code. Every staff account must now create that 6-digit code first.
- FOUND AND REPAIRED: the orders list was refused for every member (My Orders, Cart, Payouts, Store) because the combined code
  asked for an order detail members may not read. Repaired without any database change, re-checked for member, seller, buyer
  and Owner, test updated.
- Seen, not changed: the "Get pinged when shows go live" prompt covers part of the page heading until dismissed; page-load
  warnings in the browser log on the sign-in and legal pages; example data uses a placeholder logo that does not load.
- NOT exercised by clicking: sending a message, accepting a message request, dismissing a notice, saving a Store design,
  saving an appearance. Those screens open and their rule tests pass. The Store Editor was only seen in its
  "available once your store is approved" state.

## 2. Payments and Local Pickup rehearsal (test mode only, no real money)
- Payment accounting: 8 of the 9 isolated tests pass against this draft's own data (single paid transition, exact commission
  and tax, duplicates, failed write recovery, grouped checkout, amount mismatch, access refusal). The 9th expects test-mode
  notices to be ignored; a draft's own disposable backend processes them on purpose, the live app's backend ignores them
  (covered by passing tests).
- Local Pickup and payment rule tests: 183 pass.
- Local Pickup journey through the app with a test card: 32 checks pass — private pickup place, public area only, refusals
  (no ID, own item, not offered, rules not accepted) leave nothing behind, itemized price ($200.00 + $4.00 fee + $17.50 tax =
  $221.50), browser payment alone marks nothing paid, signed notice delivered twice settles once, exact amount charged with no
  seller transfer, tax and fee each recorded once, commission once, stranger refused, appointment proposed and accepted,
  one live check is not enough.
- Test pickup payments were switched on in this draft's data for the run and switched off again (confirmed off). Without that
  switch the app refuses pickup card payments, which is how production will behave.
- RESOLVED Dec 15 2026 (Owner decision): the meeting address is now seller-controlled (change 0234, draft only). Hidden by
  default; the seller may release it once the buyer's safety selfie is saved, turn access off again, or return to automatic;
  automatic release is 10 minutes before the appointment with both selfies saved; a seller's "off" is never overridden.
  Buyer notices never contain the address; every action is in the permanent history; rescheduling/cancelling clears the choice.
  Evidence: release-candidates/local-pickup-protection/address-control.py, 28 of 28 pass; seller and buyer screens checked
  (locked button with reason, warning before release, release, disable, buyer refused). Full suite 3,299 pass, 9 skipped.
  Accepting the draft now also applies 0234 (one new server-only record, one replaced address step, two clearing triggers).
  Undo without losing records: re-apply the previous pickup_meeting_address body from 0232; the new record can stay unused.
- Not rehearsed: arrival, Accept Item, handover code and refund. The existing rehearsal script predates Team Testing's
  Safe Exit code requirement and stopped there; the rules refused correctly ("Both people must create their Safe Exit code").

## 3. Security
- The advanced scan cannot run on a draft: it checks the app as last saved, so it would not include this draft. It has to be run
  right after acceptance and before publishing.
- Checked directly on this draft's data instead: every table has access rules switched on; no rule lets a visitor write; one
  table is readable by visitors with no condition (live_checkout_settings, already so before); no privileged step lacks a
  fixed lookup path; the 9 new steps visitors can call are read-only or check Owner + personal code inside.
- One older item not changed here: v_seller_available_balance runs with its creator's rights.
- Only orders gained a member-unreadable detail from this work (the cause of the orders defect above).

## 4. Tests
- 3,299 pass, 0 fail, 9 skipped. Compile clean.
- The 9 skipped are one file, the isolated payment accounting tests; they only run on request because they write test orders.
  Run by hand today: 8 pass, 1 explained above. (Their setup script no longer works as written because the sandbox database
  login may not create orders; the test orders were created through the draft's service instead.)
- The 8 tests: 4 adjusted — Local Pickup structure test now also reads the combined change; private Flex playback test stubs
  two new lookups; pickup receipt test runs with real-money keys blanked; scheduled-job list no longer names the removed
  test-tracking job. 4 held — securityBannedStaffModerationLog, securityClosureDec13, securityDeepScanDec15Closure,
  securityPaidBoostGuard: they read Team Testing's own numbered change files, which do not exist here; their rules are in
  the combined change and proven by the object-by-object comparison.
- Changed today: the order column test now treats the label-purchase lock as server-only.

## 5. Database classification: 79, not 78
Team Testing has 79 numbered changes (0012 to 0090). "78" was the number that applied in the first rehearsal; the 79th (0020,
the test payout exception) refuses to run anywhere but Team Testing and is classed Testing-only. Totals: Required 49,
Duplicate/superseded 12, Brought in switched off or held 9, Testing-only 8, Already present 1 = 79. 69 were combined.

## 6. Backups and rollback
- Production backups: I cannot confirm from here that a backup exists or can be restored. Please check More → Database →
  Manage → Settings (Export data) and take an export before accepting.
- Rollback: recovery.sql restores 3,209 earlier steps and rules, keeps all 399 tables, 4,257 columns and every record; one
  step stays tighter on purpose. Rehearsed on a throwaway copy only, never against production.
- The one-time fills in the change only add or refresh (picture registration, profile pictures on stories and shows,
  stream keys, carrier notices marked handled); they are not undone by the rollback and remove nothing.

## 7. Before you accept
1. Accepting applies the database change to the live app at once; the new app code goes live only when published. The
   currently published code was not tested against the new database (several older access rules are replaced), so accept and
   publish must be done together in a quiet period.
2. Decide the meeting-address timing (10 minutes before, or as soon as both live checks pass).
3. Take a data export first; run the advanced security scan between accepting and publishing.
4. Picture registration ran here on 3 stored order pictures and 3 stored Vault pictures only; check Vault and order pictures
   on the live app right after accepting.
Unchanged: PB Hub closed, seller payout-identity gates off, private beta off, tester privacy empty, pickup card payments
refused outside a test environment.

Credits: 76.37 at the start of this verification, 64.37 at the end (about 12 used).

## Addendum - final merge protection (Dec 15 2026, 23:00-23:35 UTC)
Nothing accepted, applied to the production database or published.

### Corrections to earlier statements in this report and in chat
- Accepting this draft applies **42** pending database changes (0200-0241), not three. 0200-0231 were built earlier in this same draft; 0232-0234 are the consolidation, PB Hub switch and pickup address control; 0235-0240 promotion and Founder Program; 0241 the compatibility bridge. None drops a table, column or function.
- The official readiness tracker (launchReadiness.server.ts) stands at **61 passed, 6 partial, 9 blocked, 2 untested, 1 failed of 79**. The figures 67 and 69 given earlier do not match the tracker and are withdrawn.
- The five-minute tracking recovery in this project was inert outside Team Testing (single test order only), and no production schedule exists for it. It is now built for every shipped order (below); the schedule is still to be created at release.
- "Everything from the other drafts is included" was not accurate: the premium-design draft held the Founder Program, promotion infrastructure, Smart Welcome, Daily Inspiration and its own Light/Dark setting. The first four are now merged; the last is superseded by this draft's Appearance theme.

### Published app against the upgraded database (rehearsed, not assumed)
A copy of the published code (origin/main 7c00af01) ran on its own port against this draft's database with all pending changes applied. 121 pages x visitor, buyer, seller, Owner = 484 loads: 0 crashes, 0 error screens.
- Found: the published code reads the group chat size setting and the live-show boost settings directly; 0232 took those readings away. Effect without a fix: group chats would vanish from the published site and the Owner's boost settings would not load between acceptance and publication. Fixed by 0241 (read-only bridge), re-run: 0 refused calls.
- Not caused by pending changes: /sell/bulk Vault picker call is refused in the published code (already repaired in this draft's code).
- Also checked: all 213 database steps the published code calls; 17 are absent here, all of them review candidates that are not in the published migrations either. Every access removed from browsers by a pending change was compared with what published screens read: orders (re-granted by 0229) and payout request writes (published screens only read) need no bridge.
- Limit of this rehearsal: page loads and reads only. Posting, bidding, checkout and other writes by the published code on the upgraded database were not exercised, so acceptance and publication should still follow each other closely.

### Shipment tracking
- Webhook stays the first source. New: trackingRecovery.server.ts + /api/public/hooks/live-tracking-sync re-read the carrier history for parcels on their way (USPS, UPS, FedEx, DHL Express), replay missed scans oldest first under the webhook's own key, keep the carrier's estimate, notify once (newest missed scan only) and pass a delivery on once, so the existing four-hour wait starts once.
- Runs only with the live carrier key on the app's own backend. This draft has the test key, so recovery against a real carrier was NOT exercised; the rules are covered by 7 tests with a stand-in carrier.
- Release step (after publishing, with approval): schedule name live-tracking-sync, every 5 minutes (288 runs a day), POST /api/public/hooks/live-tracking-sync, empty body. Confirm on pullbidlive.com/admin/shipping-health that Mode is live; in test mode the published site treats every scan as a simulation.
- PB-001002 (Rochester arrival 3:25 PM, departure 5:22 PM Dec 15): not verifiable here. That order's records are in Team Testing; this draft's copy is an unshipped example.

### Open decisions for the Owner
1. PB Bazaar "CJ only": today a Shopify catalogue is synced every 3 hours and Shopify items can be bought (manual fulfilment, no automatic supplier order). Keep, or switch off?
2. 0236 changes how the already-active seller launch promotion counts sales and fills one new figure on existing promotion usage records.
3. $9.50 withdrawal: untouched, no change prepared in any pending migration.

Tests: 3,351 passed, 9 skipped (same isolated payment suite). Build OK.
