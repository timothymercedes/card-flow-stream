# Launch focus round — evidence record (Dec 17 2026, 18:12–18:35 UTC)

Scope: Owner priority of 18:12 UTC — no new features; finish what does not need the Owner; one Owner checklist.
Nothing published. No live database change, no live payment setting changed, no payment, payout, label or email sent.
The only write outside this project's files: one metadata tag on a TEST-mode seller account (…RUTS) so Stripe would
send a genuine test notice. Levels: **genuine** (real service, real record), **isolated** (made-up data, proves the
code only), **read-only** (records read, nothing changed).

## Totals
- **18 systems: 11 complete (61.1%)** — was 10. Added: Registration, sign-in and recovery (4).
- **79 checks: 67 passed (84.8%)** — unchanged. No row was promoted.

## What was checked, by system

### 4. Registration, sign-in and recovery — now complete (genuine, read-only, published site)
- Google: the Owner's own account is a Google account, last signed in Dec 17 12:13 UTC; three more Google accounts
  completed sign-in (May 5, Nov 16, Dec 6).
- Email registration: four registrations were confirmed from the emailed link (May 4 twice; Nov 12, sent 02:41:02 and
  confirmed 02:41:50; Nov 16, sent 18:06:22 and confirmed 18:06:37). The Nov 12 email is logged as sent by the current sender.
- Recovery: recovery emails of Dec 6 (17:59 and 18:22 UTC) are logged by the email service as accepted for delivery.
- Sender domain notify.pullbidlive.com: active, sign-in emails enabled (checked 18:13 UTC).
- Not shown by records: inbox or spam placement, and the look of today's email design. No one has registered by email
  on the published site since Nov 16, so the first registration after release should be watched.
- Apple stays deferred (Owner, Dec 17). Row `p2-social` stays Not Tested; `p6-email` stays partial.

### 2. Stripe notices — partial, narrower
- **Genuine, 18:18 UTC:** a test-mode seller account (…RUTS) was tagged; Stripe created the notice at 18:18:45, this
  project's test address answered 200 at 18:18:46, and the test seller record was refreshed at 18:18:49. Signature
  verified by the handler. Unsigned requests to all five notice addresses are refused (400).
- The Stripe "Sellers" test destination the Owner was asked to create **already exists** for Team Testing (created
  Dec 13 01:25 UTC, with the four payout notices), beside its payments destination (Dec 13 01:16). Stripe shows payout
  notices of Dec 14 00:40 and Dec 16 00:49 with nothing left to deliver. Whether the Team Testing site applied them is
  not readable from this project. Its saved records do not mention it.
- **Gap on the real account (read-only, 18:23 UTC):** the app's real destination receives only "checkout completed"
  (plus subscription notices). The app has steps for nine more that Stripe is not sending: payment succeeded / failed /
  cancelled, delayed payment succeeded / failed, refund, and dispute opened / updated / closed. There is no destination
  for seller accounts, so a real seller's account changes reach the app only when the seller returns to it.
  Adding them is a live payment setting: Owner approval (checklist A2).

### 11. Seller payouts — failed, unchanged (read-only, 18:23 UTC)
- Real account: three Express seller accounts; one active (…rlav, charges and payouts on, **daily automatic**, $0.00
  available, $0.00 pending), two unfinished. Payout control is built and tested but its record is empty on the
  live database and no monitoring job is scheduled.
- The withdrawal of May 22 ($9.50, recorded as "processing") is still open. Stripe shows it was never sent
  (docs/development/withdrawal-execution-and-test-setup.md).

### 13. Taxes — blocked, unchanged (read-only, 18:23 UTC)
- Stripe Tax on the real account: active, head office NY, **0 registrations**. The Owner's state register holds all
  56 places as "unknown". No tax decision has been recorded (no checkout has reached that step).

### 8. PB Bazaar — partial, new exact blocker (read-only, 18:15 UTC)
- CJ refuses every catalog scan since Dec 16 about 01:00 UTC: "Your API access has been disabled. Please visit
  https://www.cjdropshipping.com/my.html#/authorize/APIStores to reactivate it." Nothing imported or rechecked since.
  The scan still runs every minute and fails each time.
- The other connected supplier syncs every three hours (last 15:23 UTC). 9,491 products are published; 59,449 options active.
- CJ checkout rechecks cost and stock at CJ before taking payment, so CJ items cannot be bought while access is off.
- Three test orders from Nov 15–17 are the only Bazaar orders; supplier ordering stays off.

### 6. Live auctions — partial, unchanged
- 79 real shows have ended on the published site (last Dec 6) and one is scheduled; the buyer video repair of Dec 16
  has not been seen between two real devices. That session is the only open item (checklist B5).

### 15. Security and staff boundaries — partial, release-gated
- Scans read 18:13 UTC: no open finding in any scanner (database scan of today 15:00, app scan 18:05, deep scan of Dec 16).
- Staff separation package unchanged since its 31-of-31 rehearsal today; applies with the release (checklist A1).
- All 17 published scheduled-job addresses refuse a caller without the secret (401).
- Accounts: 1 Owner, 4 Admins; one Admin still has no personal staff code.

### 17. Website and phone apps — partial, narrower
- Published site serves both app-link files with the right app identifiers (genuine, 18:13 UTC).
- The iPhone app runs on the Owner's phone (Owner screenshot Dec 16; Smart Scan Dec 14).
- iPhone profile editor: the cause found on Dec 16 (the published build dropped the centring override) is fixed, and
  the published site serves the fixed rule (read from its stylesheet 18:22 UTC). The app loads the published site, so
  no new build is needed. Not confirmed on the phone (checklist B3).
- Android: no build on a real phone yet (checklist B4).

## Seller dashboard with sales — isolated only
`src/test/sellerDashboardPopulated.test.ts` feeds a made-up seller's seven orders to the same code the Seller Hub
runs and renders the dashboard: Bronze 7%, $18,000 balance, protection ending in 5 days, at-risk notice, $17,000 to
Silver, $7,000 to keep Bronze, $1,500 on the way, fees $1,525 with $35 saved, pace, followers. Shipping, a refunded
sale and a giveaway are left out. 3 tests pass. This proves the arithmetic and the screen, not a real sale. The live
database has no paid order (8 cancelled, 1 pending), so zero balances on the real dashboard are correct.

## Not done
- No two-device video session, no Android build, no CJ purchase: each needs the Owner or a device.
- Team Testing does not have this round's or the earlier Dec 17 changes.
- Scheduled jobs 14 and 15 (old nightly checks) still run beside their replacements 35 and 36; retiring them waits on the Owner.
