# Launch completion round — verification record (Dec 17 2026, 15:49–16:20 UTC)

Environment: main project (preview; shared production data read only). Team Testing ("Project Welcome Workshop") read as
code and saved records only; its data cannot be read from here. No database change, no payment, payout, label, email or
publication in this round. Levels used below: Owner-verified (physical), automated test, isolated rehearsal, code-read.

## 1. Tracker reconciliation
- **18 systems: 10 complete (55.6%).** Nine were complete before today (1, 3, 5, 7, 9, 10, 12, 16, 18). Shipping and
  tracking (14) is added on the Owner's physical evidence. The "11" reported earlier today counted Shippo (3) twice: it
  was already one of the nine. The saved records name seven systems by number (Dec 12) and Local Pickup (Dec 15); the
  eighth is recorded only as a count (Dec 14, the day of the genuine label), and Shippo is the reading that fits.
- **79 checks: 67 passed (84.8%), unchanged.** The "68" reported earlier today was wrong: `p5-real-labels` already passed
  on Dec 14, so the Dec 16 delivery is added evidence on that row, not a new pass.
- The official 79 rows were copied from Team Testing into this project's Owner screen (it still showed the Dec 12 draft
  figures, 61 passed), and the 18 systems are now saved beside them with what each still needs
  (`src/lib/launchReadiness.server.ts`, test `src/lib/launchReadiness.test.ts`).

### Shipping evidence kept (Owner-verified, Team Testing, order PB-001002)
USPS Ground Advantage, tracking 9300120845500133283573, Shippo transaction 2e0f7b59…: genuine label bought Dec 14
($5.47), Smart Scan of the real barcode on an iPhone, carrier acceptance and transit scans, delivered Dec 16; orders
changed to Delivered with no manual step, delivery notices 11:35:08 AM, completed-delivery count raised.
Credited: Shippo connection (3), Shipping and tracking (14), rows `p5-rates`, `p5-real-labels`, `p5-inapp`, `p5-hooks`.
Not credited by a delivery: the four-hour release, funds availability and a confirmed bank payout (`p4-auto-payouts`,
system 11). Open note on system 14: signature-required and insured parcels were checked by the rules only.

### What each unfinished system needs
| # | System | Needs |
|---|---|---|
| 15 | Security and staff boundaries | Apply the approved staff separation with the next release; clean scan of the released version. |
| 4 | Registration and recovery | Owner email test (section 6) and one completed Google sign-in. |
| 17 | Website and phone apps | Signed builds on real phones (section 7). |
| 2 | Stripe test payments | Stripe-delivered payout and seller-account notices (section 8). |
| 6 | Live auctions | Two-device video session (section 8). |
| 8 | PB Bazaar | One CJ product qualified and bought in test (section 8). |
| 11 | Seller payouts | Approved change to on-request payouts, then one sale followed to the bank (section 8). |
| 13 | Taxes | State registration in Stripe Tax (Owner). |
Closest three: 15, 4, 17. With them: 13 of 18.

## 2. Staff privilege separation — approved, not applied
Owner approved applying `release-candidates/staff-privilege-separation/apply.sql` together with the next authorized
release (the published staff screens do not send the Staff Portal mark, so applying earlier would hide member names
from staff on the published site). Rehearsal re-run today on a private copy: **31 of 31** (Owner, Admin, Moderator,
Support; regular site and portal; with and without the code; member sending the mark; refusals recorded; undo exact).
Staff screens that read member records, posts or Stories: all send the mark (checked by search). Live accounts read
today: 1 Owner (personal code set), 4 Admins (3 with a personal code, 1 without), no Moderator or Support account.
After-release checks still to run: the same four roles on the published site, and a new security scan.

## 3. Apple sign-in — deferred for the web launch
The website no longer shows "Continue with Apple" (`src/lib/appleSignIn.ts`); the iPhone app keeps it. Not a pass:
`p2-social` stays Not Tested. For the iPhone app, Apple's App Review Guideline 4.8 expects an app that offers Google
sign-in to offer an equivalent privacy-focused option; Sign in with Apple is the usual one. The iPhone build also
refuses to start without the Apple Services ID (`scripts/verify-auth-env.mjs`). Owner items: Apple Developer Services
ID, Sign in with Apple key (.p8, Key ID), Team ID; then Apple is switched on in the backend sign-in settings.

## 4. Processing Reserve — connected for accounting only
`src/lib/processingReserveSync.server.ts` records, after settlement, one collected line per payment (buyer-paid
processing), one expense line per Stripe deduction (read from Stripe's balance transaction) and one refund line per
Stripe refund (same share of the processing as the share of the payment refunded, never more than collected). It
runs inside the existing daily Stripe check and from "Update now" on the Owner's reserve screen. It reads paid orders
and Stripe; it writes only reserve lines. It is not inside the payment step, so it cannot delay or refuse a payment,
and it changes no order, fee, seller amount or payout. Real and test are told apart by Stripe's own answer.
Payments where the seller or the company bears processing are left out. 12 automated tests. Not run against real
payments: this database has no paid order with buyer-paid processing, and the preview cannot read real charges.
Starts recording on the published site only after the next release.

## 5. First-time seller promotion — delivered sales
Owner rule: 14 days or $3,000 in delivered sales, whichever comes first; a paid sale holds its place until delivered.
The database already reserves a sale's part of the limit and returns it on refund or cancellation, so 3% never applies
to more than $3,000 and no database change is needed. Changed: public terms, the announcement strip, the pricing page
and the staff promotion screen (now shows Delivered and On the way), in seven languages; fee schedule version
2026-12-17.3. The promotion has no enrolled seller in the live database. There is no seller-facing progress display yet.

## 6. Owner email test (Team Testing site, about 5 minutes)
Team Testing sends only to the verified Owner inbox, so use that address.
1. Open https://project-welcome-workshop.lovable.app/auth?mode=signup in a private window.
2. Sign up with the Owner inbox address. If it says the address is already registered, stop and report that; use
   "Forgot password" for step 4 instead.
3. In the inbox, note: arrival time, sender "PullBid Live <noreply@pullbidlive.com>", whether it landed in Inbox or
   Spam, and that the design is black and gold with the logo.
4. Open the confirmation link: it must open the Team Testing site (not pullbidlive.com) and sign you in. Open the
   same link a second time: it must be refused.
5. Sign out, choose "Continue with Google", and finish the sign-in.
Report the five results. That closes `p6-email` (with support@ still open) and, with Apple deferred, lets
`p2-social` be decided.

## 7. Phone app builds (Codemagic)
Checked today: build file valid (two workflows, both started by hand), installer script valid, placeholder page,
Android Java setup, icon and splash artwork present, Capacitor 8.6.3, Bun 1.4.5 pinned. No build was run (it needs the
Owner's Codemagic account). Owner steps: (1) in Codemagic open the app, choose "PullBid Live — iOS (TestFlight)" on
the main branch and start it; (2) the same for "PullBid Live — Android (Play Internal)"; (3) confirm the groups
`app_store_credentials` and `native_auth` and the keystore `keystore_credentials` are filled; (4) install the
TestFlight build on an iPhone; the Android build produces a file to upload to Play Internal Testing by hand, because
automatic upload is off until the Google Play service account is added. Both apps open pullbidlive.com, so they show
the published site, not this round's unpublished work.

## 8. Remaining blockers — prepared plans
- **Stripe notices (system 2).** Already verified: genuine payment notice round trip in Team Testing (Dec 13). Open:
  payout and seller-account notices. Plan: in Stripe test mode (account ending cKUh) add the "Sellers" destination
  for the Team Testing address `/api/public/stripe/test-webhook` (events from connected accounts; list in
  `src/lib/testWebhookSource.ts`), store its signing secret as `STRIPE_TEST_WEBHOOK_SECRET` there, then send one test
  payout. No live destination is changed. Owner: create the destination and paste the secret in Team Testing.
- **Two-device live video (system 6).** Needs Stream test credentials in Team Testing. Steps: seller starts a private
  show from a phone browser; second device joins as buyer; confirm picture and sound within 10 seconds, one chat
  message, one bid, 30 seconds of airplane mode on the seller then recovery, end show. Record times and both screens.
- **CJ product (system 8).** Read-only CJ evidence exists (Dec 14). Plan: import one CJ product in Team Testing, let
  the hosted scan qualify it (stock, US shipping quote, profit floor), buy it in test checkout. Supplier ordering
  stays off; no CJ order and no CJ payment.
- **Automatic payouts (system 11).** Facts (Dec 12 read): two real Express seller accounts, both on automatic daily
  payouts; payout control is built and tested (`release-candidates/payout-control`). Safe order: (1) Owner confirms
  in Stripe's Express Dashboard settings that sellers cannot edit the schedule or start payouts; (2) approve applying
  payout control and publishing; (3) switch the one active account (…rlav, $0.00 balance) to on-request while it
  holds nothing; (4) monitoring raises an alert on any drift or unrequested payout; (5) one delivered sale, four
  hours, confirmed bank payout. Undo: set the schedule back to daily; no record is removed. Open policy question:
  amounts kept back by the release tiers cannot stay in a seller's Stripe balance indefinitely (2 years in the US).
  Nothing here was changed.
