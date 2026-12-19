# Remaining implementation, media recovery and consistency — consolidated report

Date: Dec 19 2026, 02:09–02:25 UTC. Environment: preview only. Nothing published; no database change applied; no
paid service, payment, refund, payout or postage; PB-001079 not changed. All database reads were read-only.

## 1. Completed and checked in the preview
| Item | Result | How it was checked |
| --- | --- | --- |
| "Media unavailable" on @MeekM and @TheOnePieceShop | Fixed. Their picture now shows on the profile, for members and signed-out visitors | Both profiles opened in the preview, signed in and signed out: picture shown, no "Media unavailable" |
| Cause | Both members uploaded a picture without ever saving a social profile. The page listed the picture, but the picture check refused every member without a saved social profile. Community used the older public picture, so it kept working. Two of the 17 accounts were affected | Database read + code |
| Enlarged picture details | Owner's clickable username, picture type and original date under the picture, on profiles and on every enlarged profile picture | Seen in the preview with the real dates (Dec 18 and Dec 12) |
| Photos section | Now lists the profile picture and cover photos beside post photos, once each | Automated test |
| Seller Earnings Calculator | Rebuilt: sales, average sale and Marketplace / Live Auctions only. $10 with a $50 average is one $10 transaction; no sales means no fees. Selling fee uses today's weekly rule (tiers shown as not charged yet). Marketplace: buyers pay card processing. Live: both ends shown | 9 automated tests + the Owner's example in the preview |
| Camera Manager | A disconnected camera stays listed until removed; adding a camera no longer clears it; adding its device again reconnects it in place | Automated tests only (no real camera) |
| Live win payment page | Closes after 30 minutes and claims the win first, like the saved-card charge | Code + rehearsal; not run against the card processor |
| Six sign-up email test failures | Fixed. Emails were sent correctly; the email library now makes a preparation request first, and the test counted it as a second email | 9 of 9 pass |
| Nine skipped tests | One file that only runs inside its own isolated payment-accounting script; skipping it in the normal run is intended | Read |
| Translations | Calculator and picture wording in all seven languages | Translation test passes |

## 2. Media audit (shared database, read only)
- 17 accounts; 7 with a profile picture. No current picture points at a missing file. No expired links were involved.
- Earlier pictures still stored and recoverable: 6 profile pictures (5 @timothymercedes, 1 @TheOnePieceShop) and
  7 store logo/banner files (6 @timmy013120, 1 @MeekM). They become visible in Photos only after the prepared
  database change is approved; each starts private and its owner chooses whether to show it.
- Not recoverable to a member: 5 files of accounts that no longer exist; 6 deleted posts kept for staff (deliberately
  deleted, so not restored).
- Profile and store update announcements: none exist to recover. The app has never recorded a profile picture,
  background, logo, banner or redesign as a Community update, so there are no historical records of them.

## 3. Not done
- Community announcements for profile and store updates (with reactions, comments, reposts, Visit Store, no
  duplicates, "publish this earlier update"). Needs new update types in the shared database: not built.
- One media source for every screen: profiles are fixed; messages, notifications, comments, follower lists, search
  and admin screens were not audited one by one.
- Store media in Photos and managing visibility of earlier pictures: waits on the media-history change.
- Smart Shipping at checkout (bundle pricing, product profiles, notices), PB Store and PB Trade screens.
  Checkout already applies the envelope rate only to raw single cards; other goods use package rates.
- Unpaid Live win expiry: still off. Missing: the card-processor check that closes open payments before a win
  is closed.
- Translations of the seller tools added in the last two upgrades (Shipping Center, envelope steps, Camera
  Manager, buyer view panel): English only.
- Fee pages: Seller Fees and Seller Tiers read their numbers from the approved schedule; Start Selling was not
  re-read line by line.

## 4. Device testing
None on real devices. No iPhone, Android phone, tablet, USB camera, OBS or Companion Mode test was run; camera
positioning, reconnection and the buyer's own camera view are therefore NOT verified. The viewer count opens a
live participant list for buyers, sellers and moderators in the code; it was not checked with two devices.

## 5. Automated tests
Full suite: 469 files pass, 1 skipped (the isolated-only file); 0 failures. Build OK 02:21 UTC.
Rehearsals on private copies: media history 27 of 27; unpaid win recovery 41 of 41; Smart Shipping 34 of 34.

## 6. Database changes waiting for approval
1. media-history (new): earlier pictures with original dates, private by default.
2. unpaid-win-recovery: 30-minute expiry step.
3. smart-shipping: saved shipping profiles and shipping ledger.

## 7. Launch readiness
Unchanged: technical 67 of 79 (84.8%); launch systems 11 of 18 (61.1%). (Correction Dec 19 03:10 UTC: this line first said 9 of 18. That was an older Dec 15-17 figure copied in error; the tracker has held 11 since Dec 18. Nothing was downgraded.) Nothing in this work was published or
verified on real devices, so no item is promoted.

## 8. Launch-blocking
- Real-device camera and Live room verification.
- Unpaid win expiry safeguards and approval.
- Smart Shipping connected to checkout; postage route decision; PB-001079's $0.80.
- Profile and store update announcements (if required for launch).

## 9. Independent review follow-up — Dec 19 2026, 02:25 UTC
The review found one high-severity defect: reopening a Live win payment page regenerated its expiry while
keeping the same Stripe idempotency key. Stripe would reject those differing parameters.
The correction keeps the original key and, on that specific rejection, looks up only the customer's recent
sessions and retries with the original expiry. Stripe still checks every other parameter; no new key is
generated, and unrelated sessions or changed payment details cannot be silently adopted. Marketplace-only
checkouts retain their existing behavior. The lookup is bounded to 100 sessions and fails closed if no match
is found. No provider call was made in verification.

Verification: 9 mocked retry regression checks pass; 57 focused tests pass across retry, Live-room and
earnings/media rules. Build OK at 02:25:17 UTC. This is code/test verification, not a Stripe end-to-end pass.
Unpaid-win expiry remains off pending coordinated processor verification and Owner approval. No database
change, publication, payment, refund, postage purchase or PB-001079 modification occurred.

Review open questions remain for the unapplied media-history package's current-picture classification and
calculator behavior after future processing-policy activation. Neither is marked verified for release.
