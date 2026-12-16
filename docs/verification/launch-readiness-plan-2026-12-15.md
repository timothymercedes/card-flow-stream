# Consolidated Launch Readiness Plan — verification record (Dec 15 2026, 16:41–17:05 UTC)

Environment: PullBid Live — Team Testing (isolated backend, Stripe sandbox). No production change, no real payment, payout, supplier order or label. PB-001002 read only.
Verification levels: implemented / automatically tested / browser-verified / fully end-to-end verified.

## 1. Tracker reconciliation (79 checks) — nothing promoted in this session
Score stays **67/79 (84.8%)** and **9/18 systems**. The earlier estimate of seven additional passes was too optimistic; corrected below.

| Question | Answer |
|---|---|
| Is the USPS shipping requirement already counted? | Yes. `p5-real-labels` passed on Dec 14 (genuine label + carrier acceptance). Delivery adds evidence to that row; it is not a new pass. |
| Is the four-hour settlement its own remaining check? | No. `p5-inapp` (release 4 hours after delivery) passed with simulated scans. Genuine delivery + four hours is one of several conditions of `p4-auto-payouts`, which also needs normal funds availability, a provider-confirmed bank payout and the approved production change from automatic to on-request payouts. Delivery alone cannot pass it. |
| Does Google alone satisfy social sign-in? | No. `p2-social` is "Google and Apple sign-in, delivery of sign-in and confirmation emails". It stays Not Tested until Apple works, unless the Owner explicitly decides to defer Apple (recorded as a deferral, not a pass). |
| What resolves production automatic payouts? | Outside Team Testing: the Owner-approved production cutover of seller accounts to on-request payouts, the Express Dashboard confirmation, then one genuine delivered sale, four hours, funds available and a provider-confirmed bank payout. |

Rows that can legitimately pass from Team Testing, and what each still needs:

| Row | Now | Still needed |
|---|---|---|
| `p6-email` | Partial | Owner confirms a registration confirmation email (founder@ sign-up) and, once support@ exists, a reply reaching it. |
| `p6-scan` | Partial | Publish today's two fixes, clean advanced rescan, Owner staff-code unlock/relock, Owner decision on the two remaining warnings (section 5). |
| `p6-languages` | Partial | Populated seller/buyer/dispute/Pickup matrix in 7 languages, desktop + phone. Not run in this session. |
| `p3-bazaar` | Partial | CJ-only rule: the catalogue holds one Shopify item and no CJ item, so a CJ product must first be imported and qualified by the hosted scan. Not run in this session. |
| `p2-social` | Not tested | Apple Developer credentials (section 4) and one Google + one Apple sign-in by the Owner. |

Rows that cannot pass from Team Testing: `p4-stuck-withdrawal` (the record is in the production database; section 6), `p4-auto-payouts`, `p4-tax`, `p4-surcharge-rules`, `env-preview-shared`. Rows needing outside resources: `p2-native` (store builds, physical phones), `p6-live-video` (Stream/Calls test credentials, physical devices).

Honest ceiling: the four Team Testing rows give 71/79 (89.9%); Apple gives 72 (91.1%); the withdrawal correction at the merge gives 73 (92.4%). **74/79 (93.7%) needs one more outside item** — the quickest is live video (test streaming credentials plus two devices) or the native app builds.

## 2. Sign-in checks run in this session
Browser-verified on desktop (1280×1800) and phone (420×757) unless stated:
- Wrong password / unknown account: refused with "Invalid login credentials", no session stored (both sizes).
- Sign-up button stays locked until age, terms and guidelines are ticked (both sizes). No account was created (an account made for a check could not be removed afterwards).
- A reset link opened on the home page reaches the new-password form: 6 of 6 runs, no page error (was 2 of 6 with a "page had to refresh" error before the fix).
- A signed-in member opening the reset page directly gets no password form.
- An ordinary member sees no staff portal at /admin.
- Sign-out removes the stored session; the header offers Sign In again.
- A forged session token is refused by the data service (401).
- Google button on the published site reaches Google's sign-in screen. **Finding:** that screen reads "to continue to Lovable" with the Lovable logo, because the shared Google sign-in credentials are in use (section 4).
- Apple button on the published site: refused ("provider 'apple' is not supported") and the visitor lands on the home page with no explanation. Apple is not configured for this project (section 4).

Not run: real registration + confirmation (needs a real inbox), expired link past one hour, email change, session expiry by time, and any staff, seller or tester account (their sign-in needs the Owner's approval per account or the Owner's own session). Staff code and two-step verification are decided on the server after sign-in and were not changed.

Corrections made (corrective):
- A sign-in token in the page address was copied into the "Sign In" link's return address; it is now dropped (`src/lib/returnTo.ts`, 3 tests).
- A reset link landing on another page is moved to the reset page before the app starts (`moveRecoveryLinkToResetPage`), removing the page-refresh warning.

## 3. Email
- Sender: "PullBid Live" <noreply@pullbidlive.com>, sent through notify.pullbidlive.com (Active). Reply-to: none yet; support@pullbidlive.com will be set once the Owner confirms it exists.
- Records read at 16:52 UTC: SPF `v=spf1 include:_spf.google.com ~all`; Google DKIM present; MX `smtp.google.com`; DMARC now live `v=DMARC1; p=none; rua=mailto:founder@pullbidlive.com`; notify subdomain has its own SPF and MX. Founder mailbox records unchanged.
- Sent to the Owner inbox only (accepted by the service 16:51 UTC, old design): welcome, Marketplace receipt, PB Bazaar receipt, shipping-label notice, message notice, show reminder, daily digest — all simulated data, marked as such.
- **Finding (corrective):** every app email button opened pullbidlive.com even when sent from Team Testing, where the test order or message does not exist. Buttons now open the site the email was sent from (`src/lib/emailLinks.ts`, 3 tests).
- **Enhancement (Owner request 16:55 UTC):** black-and-gold design with the official logo on all ten templates, gold buttons with black text, footer text darkened for contrast, new approved welcome wording with four buttons (/onboarding, /live, /showoff, /sell). Rendered and checked at 640 and 380 wide: no sideways scrolling, logo present, no green/teal, no "collector" wording. Not checked inside Gmail or Apple Mail themselves, nor in their Dark appearance.
- **Gap:** these events have in-app notices but no email today: seller approval, tracking updates, delivery confirmation, local pickup, refunds and disputes, security alerts, support ticket confirmation, rewards. Emails that exist: registration confirmation, password recovery, sign-in link, invitation, email change, verification code, welcome, order receipt (Marketplace, Live, PB Bazaar), shipping label created, message/social notices, show reminders, seller-is-live, daily order digest.
- "PB Store" in the approved welcome wording: the app calls it PB Hub and it is Coming Soon to the public; the email mentions it but does not link to it.

## 4. Google and Apple sign-in — what the Owner must supply
- **Google (works; shows Lovable's name):** to show "PullBid Live", create a Google Cloud OAuth client (Web application) with the consent screen named PullBid Live, and enter its Client ID and Secret under More → Users → Auth settings → Sign In Methods → Google. The callback address to authorise is shown on that screen.
- **Apple (not working):** an Apple Developer Program membership, then: a Services ID with Sign in with Apple enabled; a Sign in with Apple key (.p8 file, Key ID); the Team ID; the site domain and the callback address added to the Services ID. Enter them under More → Users → Auth settings → Sign In Methods → Apple ("Use your own credentials" → Generate Secret). The secret must be regenerated every six months.

## 5. Advanced security scan of published b5eae89 (finished 16:53 UTC)
Basic checks: clean. Advanced: 1 critical, 3 warnings.
- **Fixed (critical):** an Admin or Owner could create or lift a suspension without unlocking the personal staff code (the code was checked by the screen only). Migration 0090 adds the code requirement in the database. Verified with a throwaway Admin session without the code: refused by the new rule; no record created; temporary role removed.
- **Fixed (warning):** the pickup "allow reschedule" and "require re-verification" staff actions checked the role but not the staff code; both now require an active account and the unlocked code on the server. Implemented; not exercised with a staff session.
- **Open (warning), Owner decision:** Local Pickup marks an order paid when the buyer returns from checkout, after the server itself reads the payment from Stripe, without waiting for Stripe's signed notice. No way to mark an unpaid order paid was shown, but it differs from PB Bazaar, where only the signed notice settles. Changing it touches payment logic.
- **Open (warning), documented as intended on Dec 14:** signed-in members can ask for a card price refresh for any card id (rate-limited).
The row stays Partially Verified until the fixes are published and a rescan is clean.

## 6. The $9.50 withdrawal of May 22 2026 (`p4-stuck-withdrawal`) — prepared, not applied
- Where it is: the production database of the original project. Team Testing has 0 withdrawal requests, so nothing here can or should be changed, and this session could not re-read production or its payment account.
- Evidence on record (read-only, Dec 12 2026 11:52 UTC, from the original project): status "processing" with no transfer id; the payment provider shows no payout and no transfer of $9.50; the $35.56 sale behind it was refunded in full; provider balance $0.00; the seller has no delivered order and no released earnings. Conclusion on that evidence: no funds were sent, and nothing is owed.
- Proposed correction (rehearsed on a record of the same shape, 18 checks): Owner-only action "Record as not sent"; refused without fresh provider evidence and refused if a matching payout or transfer exists; sets the request to "not sent" with the reason; the original row is copied to the permanent history first; the amount returns to the seller's requestable balance only as far as released earnings exist (here $0, because the sale was refunded); no money moves; a repeat is harmless.
- Duplicate protection: the withdrawal repairs count an in-progress request against the balance, so a second request cannot be created while this one is open, and one transfer can complete only one request.
- Rollback: restore the request's previous status and fields from the permanent history copy written by the correction (Owner-only), and re-run the provider check.
- Before applying: re-read the provider on the day (no payout, no transfer), apply the withdrawal repairs to production, then the Owner's separate approval. This belongs to the controlled merge.

## 7. PB-001002
Read at 16:42 UTC: shipped / in transit, paid, not delivered; last scan "DEPART POST OFFICE, Buffalo, NY" (Dec 14 23:29 UTC carrier time); USPS estimate Dec 18. No change made. Not complete.
