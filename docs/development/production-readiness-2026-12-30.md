# PullBid Live — Production readiness and financial repair report

Date: Dec 30 2026, 17:45–18:10 UTC. Read from the saved project, the shared database (read-only) and the stored settings (names and on/off only, never values). Live site version at the time: `5717f231`. Nothing was published, no database change was applied, no payment, refund, payout, label or customer notice was made.

How to read this: **Verified** means read or run in this session. **Not checked** means exactly that.

## 1. Financial repairs completed in this session (saved, not published)

These apply to every seller, on Seller Hub, Sales & Wallet, Analytics order lists and the Owner's seller inspection, because they are in the one shared calculation.

| Problem | Cause | Repair |
| --- | --- | --- |
| Gross Sales counted an order nobody paid for | An order cancelled, marked paid, with no payment reference, no charge and no refund was treated as a sale | Such an order is never a sale, a fee or earnings. It stays in history. |
| A cancelled order showed earnings (for example $9.21) | The screen estimated earnings for orders that never stood | Cancelled, refunded and never-paid orders show $0.00 earnings and $0.00 fees |
| Cancellations total added unpaid orders | Every cancelled order's price was added up | Only cancelled orders whose payment was taken are added; the others are counted |
| Three different "available" amounts | The status panel showed released earnings, the button used the amount after locks | One figure, "Available to withdraw", everywhere, with a line explaining any difference (open refund lock, withdrawal in progress, amount owed) |
| "Held Reserve" suggested a reserve program | Label | Renamed "On hold" |
| Card processing looked like $0.00 with no explanation | The seller paid none; the buyer or PullBid Live did | A line states the recorded processing the seller did not pay, and that it is not deducted |
| Deliveries showed 0 with completed orders | Letter-envelope orders have no carrier delivery scan | Carrier-confirmed deliveries and "completed without tracking" are shown apart; an envelope is never called carrier-confirmed |
| Preview showed an unverified payout account | Preview uses a separate test payout account | The bank screen in preview now says so and points to pullbidlive.com for the real account |

Checks run: 30 focused tests pass (including a reconciliation test built from the Owner store's real order figures); wording present in seven languages; build OK. Not checked: the screens on a signed-in account (signing in writes a security record; not done without your say).

### Before and after, Owner store (from the order records, read-only)

| Figure | Before | After |
| --- | --- | --- |
| Gross paid sales (items) | $46.00 | $36.00 (PB-001000, $10.00, was never charged) |
| Refunds | $32.00 | $32.00 (PB-001002) |
| Net sales | $14.00 | $4.00 |
| Commission | $0.26 | $0.26 |
| Seller-paid processing | $0.00 | $0.00 (recorded processing not paid by seller: $0.80, shown as information) |
| Net earnings | $3.74 | $3.74 (PB-001079 $1.90 + PB-001083 $1.84) |
| Shipping collected | — | $1.60 (shown apart) |

No stored amount was changed.

### Platform-wide ledger (read-only)

- Orders ever paid or refunded: 5. Paid and standing: 3 genuine (plus PB-001000, never charged). Refunded: 1 ($32.99). Failed payments: 4. Cancelled before payment: 5.
- Open payout locks: 2, $31.34 (May 22 2026) and $23.75 (Dec 5 2026), both noted "refund issued". Neither can be released from any screen yet.
- Withdrawals: 1 on record, $9.50, closed as not sent. None in progress.
- Open financial integrity alerts: 0.

## 2. Already live (verified)

- **Stripe**: go-live complete; real payments account ends `cKUh`.
- **Real seller sales** (Marketplace checkout, Live wins and offers): open to everyone.
- **Seller payout accounts**: 3 real accounts, all with charges and payouts enabled, all "on request" (controlled), last checked by the hourly monitor at 17:12 UTC today.
- **Payout control**: on. **EasyPost real postage**: on. **Delivered-order returns**: on. **Intro seller promotion**: on. **Personal profile visitors**: on.
- **PB Bazaar real payments**: on (database switch, since Dec 25). **Local Pickup real payments and paid ID checks**: on.
- **Private beta gate**: off (site open).
- **Email**: sending domain `notify.pullbidlive.com` active; sign-in emails enabled.
- **Scheduled jobs**: 27 active, including reconciliation (nightly), payout monitor (hourly), shipping reminders (hourly), withdrawal sender (every 15 minutes), tier review (hourly).
- **Test payments on the published site**: refused on the server (existing rule and tests; not re-run against the live site today).

## 3. Switches: purpose and current state

| Switch | What it does | State |
| --- | --- | --- |
| LIVE_SELLER_SALES_RELEASED | Real seller sales | On |
| SELLER_PAYOUT_CONTROL_RELEASED | Sellers paid only on request; drift alerts | On |
| EASYPOST_LIVE_RELEASED | Real postage | On |
| ORDER_RETURNS_RELEASED | Delivered-order returns | On |
| INTRO_PROMO_RELEASED | Intro commission promotion | On |
| PERSONAL_PROFILE_VISITORS_RELEASED | Visitors can view personal profiles | On |
| PB Bazaar payment release | Real PB Bazaar payments | On |
| Local Pickup payment release | Real pickup payments, paid ID checks (limit 3 per 30 days) | On |
| Production testing | $25 / $50 / $100 / $300 limits for controlled testers | On, but not applied while public sales are open |
| **LIVE_WITHDRAWAL_SENDER_RELEASED** | Sends approved withdrawals to sellers' banks | **Set, but not "true"**: its length matches the "testers" setting, which pays only sellers on the test list. Value not printed. |
| PB Bazaar automatic supplier fulfillment | Buys from the supplier automatically | Off (not paused; limits saved) |
| CJ_ORDERS_ENABLED / CJ_MODE | Supplier ordering, supplier live mode | Not set (off, supplier test mode) |
| FOUNDER_PROGRAM_RELEASED | Founder earnings, payouts, spins | Not set (off). Enrollment closed, referrals off, 3 Founders on record. |
| TAX_STAGE3_RELEASED | Seller tax forms and 1099-K work | Not set (off) |
| LATE_PAYMENT_RECOVERY_RELEASED | Automatic refund of a payment that arrives after an expired hold | Not set (off) |
| SELLER_CANCEL_REPOST_RELEASED | Seller cancel-unpaid and repost | Not set (off) |
| SCT_LIVE_REFUNDS_RELEASED | Refund path for the separate-transfer charge model | Not set (off) |
| MANUAL_REFUND_REPAYMENT_RELEASED | Staff screen for manual refund repayments | Not set (off) |
| Vehicle marketplace | Complete vehicles | Off |
| Seller-paid card processing | Sellers absorb processing | Off, waiting on your legal confirmation |
| ACCEPTED_OFFER_EXPIRY_FROM | Start time for releasing unpaid accepted offers | Set |

Settings were read in the build environment. The published site receives stored settings at each publish, so a setting changed since the last publish may differ there.

## 4. Still in test mode or carrying test material

1. **Withdrawal sending** for sellers not on the test list (see switch above). This is the main gap between today and "every seller is paid".
2. **Four PB Bazaar orders paid with test payments** sit in the real records: 3 "awaiting fulfillment approval", 1 "fulfillment authorized". Nothing was deleted.
3. **Test credentials are stored** beside the real ones: Stripe test keys and test notice secrets, the EasyPost test key, and the old Shippo key and secret. The preview and the published site share one settings store; the published site refuses test payments by rule. Two of them are platform-managed and cannot be removed. Removing the others ends test payments in the preview.
4. **Test account list**: 4 accounts; 1 production-test reservation on record. One unfinished test payout account record (yours), used only by the preview.
5. **Preview and live share one database.** In the preview, payments are test-only and any step that would write a test payment result into real records refuses. Everything else done in the preview while signed in (posts, messages, orders, notices) is real. This cannot be separated inside this project: one database serves both. The separate Team Testing copy, with its own database, is the isolated place for testing. Automated tests here use no shared data: unit tests touch no database, and database rehearsals run on throwaway copies.
6. **Demo listings**: 33 Marketplace listings exist; which of them are test listings was not checked.

## 5. Needs your authorization (nothing below was done)

1. **Publish** the wallet corrections in section 1.
2. **Apply the lock release** (prepared; practice run re-run today, 27 checks pass), then release the two stale locks after each refund is confirmed at Stripe.
3. **Apply the locked label-file rule** (prepared earlier, 30 checks).
4. **Open withdrawal sending to every seller.** Real money movement. Recommended first: one delivered real sale followed to a bank payout.
5. **Correct the PB-001000 record** (cancelled, marked paid, never charged) so the "$0.00 refund needed" alert stops. Needs a small prepared and rehearsed database correction.
6. **Decide the four PB Bazaar test orders**: close and label them as test records (kept), or leave.
7. **Decide the stored test and Shippo keys**: remove (preview test payments end) or keep.
8. **Scheduled jobs**: retire the two old reconciliation jobs that duplicate the new ones; apply the prepared job-history record. That record is not on the live database, so I could not confirm each job's recent results today.
9. **Stripe notices**: on Dec 12 the real destinations did not subscribe to payment-succeeded, payment-failed or seller-payout events. Not re-checked today.
10. **Sales tax**: New York is the only registration (per Dec 18 record; not re-read today).
11. Each feature that is off in section 3 opens only with its own approval.

## 6. Not verified in this session

- iPhone and Android apps: not built or installed here. Android build #26 is the first run of the version-code fix.
- Any real purchase, refund, dispute, label or bank payout end to end.
- Signed-in screens for Seller, Admin and Owner, and staff-code screens.
- Stripe dashboard settings (Express features, webhook events), carrier webhook delivery.
- Shippo: public wording that still names Shippo (found in the earlier audit) is not changed here.

## Addendum — Dec 30 2026, 18:43–19:00 UTC (Owner: "open withdrawals")

- Withdrawal sender: `LIVE_WITHDRAWAL_SENDER_RELEASED` changed from testers-only to all sellers after these checks: no requested or in-flight withdrawal, no payout execution rows, three live payout accounts with charges and payouts enabled and on-request schedules (monitor read 18:12 UTC), no open locks, debts or payout restrictions. The one historical request ($9.50, May 22 2026) is `failed` and is never selected by `withdrawal_due`. The setting reaches the published site with the next publish. No payout was requested or sent; the Owner's $3.74 stays unrequested.
- Shippo: the production records hold no Shippo label, refund or tracking event, and every purchase path is EasyPost-only. The stored Shippo keys are kept only because the Team Testing shipment check (`teamLiveShipping.ts`, `teamLiveTracking.server.ts`) and the isolated script `scripts/carrier-test-mode` still read them.
- Preview: texts, push alerts and app emails are now refused from a preview on the real records (`previewOnLiveRecords`). Bell notices and other database writes from a preview are still possible because the preview shares the live database.
- Demo and test records: 15 demo listings (none active, none searchable), 2 demo orders (cancelled, never charged, counted nowhere), 4 PB Bazaar test orders (separate collapsed list).
- Founder program: enrollment, referrals, earnings, payouts, spins, buyer credit and seller bonus are all off; 3 Founders, 0 applications, 0 ledger rows, 0 withdrawals.

## Addendum — Dec 30 2026, 19:16 UTC work order (finance, withdrawals, phone sign-in)

Evidence (read-only, live database):
- $3.74 withdrawal: request 0a663b96 created 19:01:00 UTC from the Owner's signed-in session (client request key present). Sender picked it up 19:15:07 UTC; Stripe refused with `cannot_create_connect_standard_payouts_through_api` (API payouts unused for months; platform must confirm in the Stripe Dashboard task). No payout ID, no money moved, request status `failed`, provider balance still 374 cents, destination bank ···· 4819. Not retried.
- Shipping: shipping ledger (since Dec 19) holds buyer_paid 80 + 80 and postage_purchased 78 (PB-001083 prepaid letter) = 82 cents held. PB-001079 (80 cents, Dec 18, seller's own stamp) predates the ledger. The old overview figure $2.40 was 3 x $0.80 collected with no postage subtracted.
- Tax: $2.29 collected = $0.66 (PB-001079/083/085, NY Erie, Stripe Tax, matched) + $1.63 (one live PB Bazaar order, paid Dec 25, cancelled, refund confirmed $20.29). Refunded $1.63, held $0.66, paid to states $0. "$10 sales with no tax" was PB-001000, never charged; now excluded.
- Company: commission 10 + 16 + 8 = 34 cents; no company payouts.
- Founder program: enrollment, referrals, earnings, payouts, spins, buyer credit, seller bonus all off; 3 Founders, 0 applications, 0 ledger rows.

Changes: masked payout destination + confirmation before a withdrawal; withdrawal sent at request time by the same sender; authenticator code at most 15 minutes old for both bank-settings links (server-enforced), audit record + account notice; staff login link to sellers' payout dashboards closed; provider-wide block makes later withdrawals wait; plain failure reasons; Shipping Reserve withdrawals closed in screen and server; overview shipping tile from the ledger; Tax Center excludes never-charged orders; labelled company withdrawal form; phone quick sign-in detection and plain errors.

Blocked on the Owner: confirm API payouts in Stripe Dashboard (email/task from Stripe); rebuild both phone apps and test on devices; decisions on Instant Payouts and on the PB-001079 stamp credit.

## Addendum — Dec 30 2026, 21:30 UTC (launch repairs, stage 3)

Database (applied live): 0307 shipping_money_not_withdrawable (company withdrawable earnings exclude shipping_margin; request_platform_payout no longer executable by anon), 0308 payout_destination_watch (destination reference + destination_changed history; service-only observe step). No balance changed: commission 34 cents, no shipping_margin rows.

Shipping Reserve: screen reads shipping_ledger. Live lines: PB-001083 buyer paid 80 (pi …fcYF0y), postage 78 (shp_4d82…) → 2 cents kept, shipped; PB-001085 buyer paid 80 (pi …6sSGI2), not shipped → 80 pending. Held 82 cents. Before the ledger: PB-001079 80 cents collected (pi …9tPrLy), postage unknown; PB-001002 99 cents refunded in full (pi …0qoRhu). Withdrawal server actions removed; candidate package marked superseded.

Bank security: assertPayoutStepUp on both bank-settings links; authenticator-added, settings-opened and destination-changed notices (app + email); Owner-only lost-authenticator reset.

Preview: view-only on the live database (server gate + browser guard + notice). Limitation: this is a safety net by action name and address; full separation needs a separate database for the preview, which the platform does not provide for the main preview. Drafts and the team test copy have their own.

Stripe read-only (20:50 UTC): platform …cKUh and sellers …S9rlav, …g87npx, …HF0mnJ charges and payouts enabled, nothing due, manual schedule; balances 374 / 92 / 0 cents; all three destinations list "instant" as an available method. Instant Payouts not enabled; no fee policy chosen.

Founder: seven switches off; 3 Legendary Founders unchanged; 0 applications, agreements, ledger rows; isolated rehearsal 123/123. No agreement text is published, so nobody can apply until the Owner approves one.
