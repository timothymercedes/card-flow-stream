# Coordinated release preparation — Dec 18 2026 (03:05–03:25 UTC)

Environment: this project (preview code; shared live database read-only; real Stripe account read-only with GET requests).
Nothing published. No live database change. No payout, charge, fee or seller account changed.
The only provider change: nine notice types added to the built-in TEST destination.

| # | Item | Result | Evidence | Still needed |
|---|---|---|---|---|
| 1 | @MeekM keeps Admin role and portal tab without a personal code | Confirmed on the live database (role admin, no code) and in code: the tab depends on the role only; the portal shows "Create your personal access code"; the staff area opens only after the code is unlocked; setting it needs no Owner step. Personal codes have been live since Dec 10, so no release is needed for this. | read-only query 03:10 UTC; 3 new tests (staffCode.test.ts) | Not seen on screen as @MeekM (his sign-in is his own). |
| 2 | 100% payout rule | Prepared and rehearsed, not applied. | release-candidates/payout-full-release, 35 checks, hashes of six live steps matched | Owner approval to apply with the release. |
| 3 | Payout wording | Seller payout screens follow the rule the database runs (old steps today, whole order after the change, "reduced while under review" for lowered accounts). Seven languages. | 2 new tests (payoutTiers.test.ts) | Not viewed on screen with a seller who has sales. |
| 4 | Automatic payouts on request | Built behind the existing release setting (off): new accounts, monitor pass, drift after a provider notice; waits for a bank payout on its way; accounts without a confirmed owner or with the provider's full dashboard are left alone and reported. | 4 new tests (payoutControl.test.ts) with a stand-in provider | Owner approval to release; schedule for the monitor; not run against Stripe. Account rlav still daily automatic (read 03:16 UTC). |
| 5 | Nine Stripe notice types | Each has a step. Added: a failed delayed payment now fails the order (only if the payment really did not succeed); two notices for one payment are handled once. Added to the test destination. | 8 new tests (paymentNotices.test.ts); test destination now lists 15 types | Real destination: add after publication and approval. No genuine test notice of the new types observed yet. |
| 6 | $9.50 withdrawal (May 22) | Provider re-read 03:16 UTC: payouts since May 22 = one automatic $1.80; transfers = $2.00 and $35.56 (fully reversed); none of $9.50; balance $0.00. Record still "processing". | GET requests only | Owner presses "Record as not sent" in Owner Portal → Withdrawals on the published site; the step re-reads the provider and refuses if money moved. |

## Order for the coordinated release (each step needs the Owner's approval)
1. Publish the app.
2. Apply the database changes already rehearsed: staff separation, member activity, 100% payout rule.
3. Add the nine notice types to the real destination (after 1, so the once-only rule is running).
4. Release payouts on request (setting + monitor schedule); confirm rlav reads "on request".
5. Owner: "Record as not sent" for the $9.50 withdrawal.

## Found while preparing
- Without the once-only mark, adding "payment succeeded" to the real destination next to "checkout completed" would have
  handled tips, Live and international payments twice (two shoutout messages, two notices). Corrected before any real notice was added.
- The legacy address /api/public/stripe/webhook does not use the shared rule; it receives no payment notices today.

## Addendum, Dec 18 2026 03:35 UTC: payout protection under the 100% rule

Owner rules received 03:23 UTC. Environment: throwaway local database and Lovable preview; nothing applied to the shared database, nothing published.

| Owner rule | How it is met | Evidence |
| --- | --- | --- |
| 100% for every seller after delivery plus 4 hours | part 1 (apply.sql) | rehearsal, 35 checks |
| Reductions to 10%/30% only on documented grounds | one record per reduction with grounds and figures | rehearsal part 2 |
| Not penalized for causes outside the seller's control | carrier-lost and insured refunds, disputes decided for the seller, staff-recorded exclusions are not counted | rehearsal part 2 |
| Seller notified of restriction, reason, review requirements | one notice per level; details on the Appeals page | rehearsal part 2; unit test |
| Seller can appeal | existing Appeals page, new kind; approval lifts in the same step | rehearsal part 2; unit test; not exercised on screen |
| Automatic restoration | closes and restores on the next standing computation | rehearsal part 2 |
| Permanent audit and Owner oversight | records refuse edits and deletion from every caller; Owner/Admin screen | rehearsal part 2; screen not exercised signed in |
| Provider restrictions and order holds preserved | unchanged steps | rehearsal part 1 |
| Agreements updated before activation | Seller Agreement, Seller and Host Agreement, Buyer Protection | on-screen check at 420 px, 3 of 3 |
| No arbitrary or permanent reductions | thresholds unchanged, every reduction ends by itself or by appeal | rehearsal part 2 |

Rehearsal total: 80 checks pass (`release-candidates/payout-full-release/run.sh`).
Not verified: the Appeals and oversight screens with real records (the records do not exist in the shared database yet); notices on a real device.

## Addendum, Dec 18 2026 03:45 UTC: review corrections and seller agreements 1.1

- Payout protection rehearsal after the second review: 87 checks pass (appeal on a replaced level lifts the level in force; the freeze still counts every refund, dispute and claim; insurance claims can be recorded as outside the seller's control).
- Seller agreements 1.1: unit tests 5 of 5; database step rehearsal 12 checks; on screen at 420 px signed in as the Owner's seller account (version 1.0 on record): the bulk selling page shows the updated agreement with the five-point payout summary and both full-agreement links, Sales & Wallet stays usable with a notice, and the agreement opens and closes from that notice. Acceptance itself was not pressed, so no record was written.
- Not verified: the Sell and New listing pages show their payout-setup step first in preview, so the agreement step was not reached there.
