# PullBid Live — Owner checklist and release plan (Dec 17 2026, 18:35 UTC)

Honest totals: **11 of 18 systems (61.1%)**, **67 of 79 checks (84.8%)**. Nothing is published, activated or changed
on the live database or the real Stripe account. Evidence: docs/verification/launch-focus-2026-12-17.md.

## A. Decisions — answer yes or no; I do the work

| # | Decision | What happens on yes | Closes |
|---|---|---|---|
| A1 | **Release** the saved work and apply the staff separation in the same step | I publish, apply the 31-check staff change, re-check Owner and Admin on the published site, run a new security scan. Moderator and Support cannot be checked on the published site until such accounts exist. | System 15 |
| A2 | **Real Stripe notices**: add nine notice types to the existing real destination (payment succeeded, failed, cancelled; delayed payment succeeded, failed; refund; dispute opened, updated, closed) and create one destination for seller accounts (account changes, payouts) | I add them; no charge, no payout, no fee change. Without them a real dispute, refund made in Stripe or failed payment does not reach PullBid Live. | Part of 2, 11, 12 |
| A3 | **Payouts on request**: apply payout control, switch the one active seller account (ending rlav, $0.00) from daily automatic to on-request, start the monitoring job | Undo: set the schedule back to daily; no record removed. First do B6. | Part of 11 |
| A4 | Record the **$9.50 withdrawal of May 22** as never sent (Stripe shows no transfer or payout of it) | One record corrected with its reason kept. | Part of 11 |
| A5 | **Seller tiers**: section D | — | Not a launch system |

## B. Actions only you can do

1. **CJ (5 minutes) — blocks PB Bazaar.** Sign in at cjdropshipping.com → My CJ → Authorization → API (the page CJ
   names: https://www.cjdropshipping.com/my.html#/authorize/APIStores) → reactivate API access. If CJ shows a new key,
   tell me before changing anything. The scan resumes by itself within a minute; tell me and I confirm it, then
   qualify one product and buy it in a test checkout. No CJ order is placed.
2. **Sales tax — blocks selling where tax applies.** Stripe has 0 registrations. For each state where PullBid Live
   holds a sales tax permit (your accountant decides which; New York is the head office): Stripe Dashboard, real mode →
   Tax → Registrations → Add registration → United States → the state → the date. Then Owner Portal → Tax Center →
   State register → mark that state Registered. A state cannot be added in Stripe before the permit exists.
3. **iPhone profile editor (1 minute).** Close and reopen the iPhone app → Profile → Edit profile. It should fill the
   screen with nothing cut off on the left. No new build is needed. Tell me yes or send a screenshot.
4. **Android build.** Codemagic → PullBid Live → Start new build → "PullBid Live — Android (Play Internal)" → branch
   main. Upload the produced file to Play Console → Internal testing, install it on an Android phone, open it, sign in.
   Tell me it opened. (The iPhone build needs re-running only for Apple sign-in, which needs the Apple Developer
   Services ID, the Sign in with Apple key file with its Key ID, and the Team ID.)
5. **Two-device live video (10 minutes).** With two test accounts on pullbidlive.com: on phone 1 (seller) start a
   **private** show; on device 2 (buyer) open it. Note: picture and sound within 10 seconds; send one chat message;
   start a $1 auction and place one bid from device 2; turn on airplane mode on phone 1 for 30 seconds, turn it off,
   confirm the picture returns; End Live. Do not pay for the win. Send me the two times and anything that failed.
6. **Stripe Express settings (2 minutes, before A3).** Stripe Dashboard, real mode → Settings → Connect → Express
   dashboard → Features: confirm sellers cannot edit the payout schedule or start instant payouts. Tell me what it shows.
7. **Staff code.** One Admin has no personal staff code. That Admin opens the Staff Portal and sets one before the release.
8. **Team Testing (one message).** In the Team Testing project ask: "Confirm from the saved records that the Stripe
   payout notices of Dec 14 00:40 and Dec 16 00:49 UTC were received and applied." That settles the last test notice item.

## C. Release order (after A1)
1. Admin without a code sets one (B7).
2. Publish and apply `release-candidates/staff-privilege-separation/apply.sql` together.
3. On the published site: Owner and Admin, regular site and Staff Portal, with and without the code; a member profile opened with a reason; refusals recorded.
4. New security scan of the released version; fix anything it finds before announcing.
5. Watch the first email registration and the first payment notice.
Undo for step 2: `rollback.sql` in the same folder; the release itself can be reverted to the previous version.
Real seller sales stay closed until you open them separately; the tiers stay off.

## D. Seller tiers — ten choices and activation

Prepared, 35 of 35 rehearsal checks, not applied. Real sales still use today's weekly rule (8%, 5% above $500 a week).

Ten choices I made where your directive was silent. "Keep" needs no answer; tell me the number to change.
1. A move down also gets 30 days of protection at the lower tier (Standard has none).
2. A refund during protection is felt at the review, not at once. Fraud removes protection at once.
3. A sale with an open dispute does not count while the dispute is open.
4. A partly refunded order counts for the part not refunded.
5. The fraud review can be run by the Owner or an Admin, never on their own account, always with a written reason.
6. A personal agreement applies only when it is lower than the seller's own tier rate.
7. When the seller's own rate is as low as the promotion's, the promotion is not used for that sale, so its $3,000 is kept for sales it helps.
8. An unpaid order keeps the rate it was first given, even if the tier changes before the buyer pays.
9. The 5% promotion starts together with the tiers; until then enrollments stay at 3% and today's pages say 3%.
10. Notices: "close to the next tier" at 90% of its threshold, "at risk" in the last 7 days of protection, once per period.

Activation, all together, each needing your approval:
1. Apply the tier database change (adds six record books and one index; replaces nothing; future promotion enrollments become 5%).
2. Switch real sales to the tiers on the date you name. Rates change only for sales from that moment.
3. Start the hourly upkeep and notices job (24 runs a day).
4. Release.
Before step 2: seller pages and the announcement updated to 5% and the seven tiers; a notice to existing sellers if you want one.
After: read the first tier sale's fee on the order and in the Owner's seller pricing view.
Switch-off: `recovery.sql` (keeps every record, closes the entry points, new enrollments back to 3%).
Not proven by the rehearsal: nothing ran against a real payment, and the live tables were recreated by hand for it.
No screen yet for personal agreements or the fraud review.

## E. What still blocks each unfinished system

| # | System | Blocker | Who |
|---|---|---|---|
| 2 | Stripe test payments and notices | Team Testing confirmation of payout notices (B8); seller dashboard controls (B6) | Owner |
| 6 | Live auctions | Two-device session (B5) | Owner |
| 8 | PB Bazaar | CJ access disabled by CJ (B1), then one test purchase | Owner, then me |
| 11 | Seller payouts | A3, A4, B6, then one delivered sale followed to the bank | Owner, then a real sale |
| 13 | Taxes | State registration in Stripe Tax (B2) | Owner and accountant |
| 15 | Security and staff boundaries | Release (A1, B7) | Owner, then me |
| 17 | Website and phone apps | iPhone confirmation (B3), Android build (B4) | Owner |

With B3 + B4, A1 + B7 and B5: 14 of 18. With B1 as well: 15 of 18.

## Dec 18 2026, 17:25 UTC — tax configuration
- [x] $9.50 withdrawal recorded as not sent by the Owner; verified closed, no balance created
- [x] Publish (Tax Center tools, onboarding prefill) — Owner confirmed completed
- [x] pullbidlive.com/admin/tax -> State tax register -> "Record it as registered" (New York, from Stripe's list) — verified registered
- [x] Other states — Owner confirmed New York-only presence at 18:44 UTC; 47 below-threshold jurisdictions recorded at 18:46 UTC with their own thresholds and history; four unresolved territories stay blocked
- [ ] One New York checkout with the real local rate

## Dec 18 2026, 18:47 UTC — remaining physical controlled test
- [ ] Publish once more so the tester-only withdrawal sender and its review fix reach the published site.
- [ ] Open https://pullbidlive.com/admin/owner/production-testing, enter the Owner staff code when asked, review the four testers and limits, type the confirmation and select "Switch production testing on". Public seller sales remain closed.
- [ ] Between two different listed test accounts, make one $1.00 New York Marketplace purchase with a real delivery address. Confirm merchandise, shipping and the local tax line before paying; the Owner performs the charge.
- [ ] Buy the real label, ship the item and wait for the carrier's delivered scan. Confirm earnings become withdrawable only four hours after delivery.
- [ ] From the seller's Seller Hub, request the withdrawal. Job 40 should send only that listed tester's withdrawal within 15 minutes; the Owner performs and confirms the withdrawal and bank result.
- [ ] Run the two-device live test: host starts; viewer joins; test sound, public/private team chat, one bid and timer, reconnection and ending the show.
- [ ] Return to the Production Testing Center and select "Stop new production test transactions". A payout already sent is still followed to paid/returned after the switch is off.
