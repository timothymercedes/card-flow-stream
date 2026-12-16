# Integrated release plan (web and phone apps)

Prepared 2026-12-12 in the Critical Launch Readiness draft. Nothing here has been done: accepting the draft, publishing,
live settings, live payments, payouts, labels, messages and store submissions each need the Owner's explicit approval.
Row-by-row evidence: `src/lib/launchReadiness.server.ts` (Owner screen /admin/owner/launch-readiness).

## 1. What accepting this draft changes in the app

Accepting applies migrations 0200-0226 to the app's database in order, then merges the code. A failure stops acceptance.
The draft's own test data never moves.

| Migration | What it does | Depends on | Switch off |
| --- | --- | --- | --- |
| 0200 seller approval notice | Notices from database steps use an accepted kind | none | release-candidates/seller-approval-notice-fix |
| 0201 withdrawal concurrency | Two withdrawals at once cannot overdraw | none | its rollback.sql |
| 0202-0203 withdrawal execution | Records for provider-confirmed bank payouts; sender OFF | 0201 | recovery.sql (keeps records) |
| 0204-0205 payout control | New sales refused while a seller's account pays out automatically | 0201-0203 | recovery.sql |
| 0206 outbid notice | A second bidder can bid on a Marketplace auction | none | restores a fault; do not undo |
| 0207 PB Hub company retail | PB Hub orders carry no commission, earnings or payout account | none | release-candidates/pb-hub-company-retail |
| 0208 order address lock | Members cannot read buyer address fields from orders | UPDATED ORDER SCREENS (same release) | re-grant the four columns |
| 0209 trade ownership | Completed trades move both items; permanent history | none | recovery.sql keeps records |
| 0210 vault sold repair | Vault items sold in shows / Marketplace no longer refused | none | restores a fault; do not undo |
| 0211-0212 Local Pickup | Whole pickup program, OFF by default, test payments only | none (shipping-shortfall link left out) | recovery.sql |
| 0213 nightly check | Counts seller-paid card processing | none | previous function body |
| 0214 account deactivation | Reversible deactivation, hidden from discovery | none | recovery.sql |
| 0216 pickup commission ledger | Pickup commission to the company ledger once; test payments recorded only in isolated copies | 0211 | recovery.sql (keeps records) |
| 0217 commission adjustment ledger | VIP and manual commission credits lower company revenue once | none | recovery.sql (keeps records) |
| 0218 VIP credit funding | Delivered eligible credits, company funding and payout allocations; live OFF | 0201-0203, 0217 | recovery.sql keeps records |
| 0219-0220 pickup refund figures | Seller earnings/commission after refunds, original fields retained | 0211-0212, 0216 | recovery keeps records |
| 0221 saved-alert repair | Accepted notice kind, listing cannot fail from notice delivery | none | do not restore refusal |
| 0222 Bazaar after-sale | Service-only refund/shipment records; no supplier order | existing Bazaar order schema | entry-point revocation, keep records |
| 0223 dispute filing repair | Privileged payout hold permits legitimate member filing | existing disputes | do not restore refusal |
| 0224 Owner final appeal | Owner can review both sides at level three | existing appeals | keep history |
| 0225 balance view | Browser roles cannot read sensitive seller summary | none | no broad re-grant |
| 0226 Bazaar refund retry | Uncertain provider result keeps reservation and same retry key | 0222 | retain pending records for review |
| 0215 listing photo rule | Sale listings need 2 hosted photos (browser writes) | none | drop trigger a_listing_photo_rule |

### The one ordering hazard
0208 removes the members' right to read four address fields. The published screens still ask for every order field, so
between acceptance and publishing, sellers' and buyers' order lists on the published site would fail to load.
A blanket address-column re-grant is not an acceptable bridge: it re-exposes data. Preferred two-stage release:
prepare/publish a code-only order-screen compatibility packet from current main before acceptance (explicit Owner
approval), using only main-existing columns and the existing owner/seller-scoped address fallback. Do not copy the
current ORDER_MEMBER_COLUMNS verbatim before 0207: company_retail does not yet exist on main. Confirm buyer/seller
lists against old grants, then accept 0200–0226 and publish full code. If a bridge cannot be separately verified,
acceptance must wait for a coordinated non-public release window. No bridge has been published or falsely marked tested.
Back up current code and protected data; rehearse full journal on a copy before acceptance. Do not weaken privacy to
make a failed publish appear successful.

## 2. Order of release

1. Owner reviews the tracker and this plan.
2. Before acceptance: Stripe branding is independently verified complete (Owner evidence Dec 12); test browser key stored;
   payment events subscribed on the correct sources (section 4).
3. After the verified compatibility bridge, accept the draft (applies 0200-0226), publish full code, run the smoke list (section 5).
4. Sales stay closed: LIVE_SELLER_SALES_RELEASED stays unset. Local Pickup stays off. Withdrawal sender stays off.
5. Controlled live test with the authorized test accounts only (payments/controlled-live-testing), one small real order
   per purchase type, after the Owner approves the configuration.
6. Separate approvals, in this order: real carrier key and one real label; seller sales release; Local Pickup switch-on
   (needs tax registrations); withdrawal sender; the $9.50 correction.
7. Phone apps: build after the web release is verified (section 6).

## 3. Rollback

- Code: restore the previous published version from history; this does not undo migrations.
- Data structure: never destructive. Each package has a recovery file that removes entry points and keeps every record.
  0206 and 0210 must not be undone (they repair refusals).
- Money: nothing in this release moves money by itself. Sales, pickup and withdrawals each stay off until approved.

## 4. Payment events (prepared, not changed)

Verified facts (Dec 12): the Owner's test webhook receives connected-account lifecycle events only; the two live
destinations subscribe to checkout, subscription, invoice and refund events from the platform itself, and neither to
payment_intent.succeeded / payment_intent.payment_failed or connected-account payout events.

Needed before real sales (Owner approval required for each live change):
- Platform events (source: the platform account) to /api/public/payments/webhook?env=live:
  checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed,
  checkout.session.expired, payment_intent.succeeded, payment_intent.payment_failed, payment_intent.canceled,
  charge.refunded, charge.dispute.created, charge.dispute.closed.
- Connected-account events (source: connected accounts) to the same handler: account.updated, capability.updated,
  payout.paid, payout.failed, payout.canceled.
- Test mode, for the team copy only: the same two lists to that copy's own address
  (/api/public/stripe/test-webhook), each with its own signing secret stored in that copy. The existing test
  destination on the shared app is left as it is.
Until a reachable test address exists, tests read the provider's genuine event, sign it with the test secret and deliver
it locally; every such result is labelled that way in the tracker.

## 5. Smoke list after publishing (read-only unless stated)

Sign in; /orders as buyer and as seller; an item page; cart quote (no payment); /admin/shipping-health;
/admin/owner/launch-readiness; a staff page as an ordinary member (must refuse); password reset page opens.

## 6. Phone apps

The apps are a shell that loads the published site, so every web fix reaches them without a new build. A new build is
needed only for native changes. Checked in this draft: build configuration for both workflows, the installer script,
bundle id com.pullbidlive.app, and both app-link files answering on the published site. Not done: a build, sign-in
return on a device, push delivery, camera/microphone prompts, store review. Order: iOS TestFlight and Android Internal
Testing builds from the published commit, device check of sign-in, purchase, live show and push, then store submission on
the Owner's approval (both stores approved before the launch campaign).

## 7. Team copy

A remix copies the main project only. Without accepting this draft, its work is carried into the copy by the
"team-test-copy" package in Files (code patch plus the draft's database changes in order; scripts/team-test-copy/build.sh).
Notice addresses and the two signing secrets: docs/development/team-test-setup.md. In the copy: its own database (no member
data), test keys only (TEAM_TEST settings in docs/development/team-test-setup.md), its own test webhook address and
secret, example data from db/seed.sql. The journeys in scripts/journeys run against any such copy unchanged.

## 7a. Fee rules and Live Smart Checkout: off until released

Authoritative rule (Owner, Dec 8 2026, reconfirmed Dec 12 2026 17:49 UTC): no buyer platform fee anywhere and NO payment
counter. Live: the buyer pays a card processing line only with a US credit card where permitted (capped at 3% and never
above the processor's cost; PullBid Live absorbs the small remainder); with a debit, prepaid, unknown or non-US card, or in
a listed state, the seller pays processing. Marketplace and Vault: seller pays. PB Hub and PB Bazaar: company pays.
Real payments keep the earlier rule until LIVE_SMART_CHECKOUT_FEES_RELEASED is "true"; release needs the legal
confirmation in the tracker row "Buyer-paid card processing".

Live Smart Checkout (migration 0227) is OFF by default and needs TWO switches for real payments: the database row
live_checkout_settings.enabled and the server setting LIVE_SMART_CHECKOUT_RELEASED="true". When on: consent before
bidding; one card hold per win (raised only where Stripe confirms the hold can be raised; the Owner's account ending cKUh
answered "not eligible" in test mode, so each win is a separate hold and the buyer is told so); a declined hold blocks
bidding in the database until fixed; at show end unpaid wins are released and authorized wins are captured at final
amounts; orders become paid only on the signed capture notice. The existing five-minute expire-offers job also settles
ended shows and holds near their bank deadline, so no new scheduled job is needed. Payment events needed on the platform
destination before release: payment_intent.succeeded, payment_intent.canceled, payment_intent.payment_failed (none of
these is subscribed today on the test or live destinations). Switch off with
release-candidates/live-smart-checkout/recovery.sql (records kept); wins then use the earlier one-charge path again.
Before release ask Stripe whether incremental authorization can be enabled for the live account; without it the
separate-holds fallback is what buyers get.

A copy of the app starts without its one-row settings (calling limits, idle thresholds, boost settings): db/seed.sql now
adds them, and marks the copy's data as test data so test payments may be written to its revenue record.

## 8. Open items that block real sales

Internal acceptance gaps remain: see launch-readiness-status.md. External gates: verified tax registrations/legal surcharge limits; published carrier status; reachable isolated payment-event sources/secrets; Express controls/manual schedules and time-bounded holds; the $9.50 correction; device/inbox/OAuth acceptance; coordinated Owner release approval. Branding is complete; buyer-side unrecoverable processing/rounding is absorbed by the company under the latest authorized rule, not an open policy choice.


## 9. Main/draft inventory and compatibility

Read-only comparison Dec 12: origin/main 63858f712d03ad021349164b023c4a4513488a9e, latest recorded
0199_store_appearance. Draft inherited journal entries match exactly; pending 0200–0226 are recorded, timestamps
strictly increasing. No migration is recreated. Accepting applies recorded structure changes automatically;
the draft's own rows never move. Backup/rehearsal remain required before any authorized acceptance.

Inventory read this round: ten open isolated drafts. Critical is current. Privacy safeguards, Vault privacy,
Personal Profile, PB Trade tracking, Live/Flex/OBS, WHIP, Offer/payment screens and premium UX all report updates
available; Phase 1 workflow reports update failed (agent_busy). This is inventory, not proof their commits are
compatible. Rebase/merge is not performed here. Compare trade ownership vs trade tracking; 0208 privacy vs personal/
Vault projections; live Guard/camera order vs auction settlement; payment-screen quote/consent and webhook routes
vs this draft. Founder/premium redesign remains paused. Never accept all drafts together or recreate stale code.

Team copy must be made from accepted current main, never today's stale main or the unrelated old auction project.
Keep test-only cKUh credentials, separate event sources/secrets, example data and mode guards; no live supplier or
email side effects. Confirm company retail and buyer address screens together, then real provider delivery and
persistent staff-team seller onboarding. No existing shared webhook or Stripe setting was changed.

Holding-limit alternatives for legal/provider review: time-bounded monitored manual connected-account balance,
verified refund/cancellation resolution before provider deadlines, or an approved future allocation model. None
changes the approved delivery/release percentages, refunds customers automatically without authority, duplicates
legacy destination transfers, or treats unrelated seller/customer/tax funds as funding. All switches remain OFF.


## 10. Additions Dec 12 (evening)

Pending migrations are now 0200–0229. New: 0227 live_smart_checkout (off by default), 0228 dispute_response_windows
(48-hour seller response, 48-hour evidence, then decision; disputes opened earlier are not affected; switch off with
release-candidates/dispute-windows/recovery.sql), 0229 order_address_release_bridge.

Buyer-address protection, safe order (this replaces the earlier "coordinated window" note): accepting applies 0208
(lock) and then 0229, which restores today's read access, so the screens published today keep working between
acceptance and publishing. After the updated screens are published, the Owner opens Launch Readiness and switches
"Buyer-address protection" on (confirmation required, recorded in the staff action history); it can be switched back
the same way. Until it is switched on, addresses are exactly as exposed as they are today, not more. Smoke after
switching on: a seller opens an order awaiting shipment (address shown through the protected read), a cancelled order
(no address), and a buyer opens their own order.

Nightly financial reconciliation now also compares each sent seller credit with what its week earns and takes back the
unwithdrawn excess after a refund or dispute (only where credit sending is released; off otherwise).

0230 support_role_reads_support_requests: support staff can read and answer support requests (they could not before); no other access changes. Undo by restoring the four previous rules (administrator, Owner, moderator only).
