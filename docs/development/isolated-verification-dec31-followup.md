# Follow-up to the Dec 31 isolated verification (main project, Dec 31 2026)

Source: draft drft_01m9bqv9tnepwvnret5wng1ekg, commit a9e3bc43, report docs/development/isolated-verification-dec31-report.md
(read from the draft's commit; the draft was NOT accepted or merged). Base 776049b4.

## Report count, checked against the raw results file
112 recorded steps = 82 PASS (79 plain + 3 qualified) + 16 FAIL (14 open + 2 fixed in the draft) + 9 NOT RUN + 5 notes
(3 NOTE, 1 EXPLAINED, 1 NOT VALID AS A TEST). The "107" is the same list without the five notes. Not everything passed.

## Draft patches applied to main, file for file (unchanged)
1. Delivered order status and prepared envelopes — src/lib/orderList.ts, src/test/smartShipping.test.ts.
2. Repeated buyer on an accepted offer — src/lib/acceptedOfferOrder.ts (offerOrdersSince), src/lib/acceptedOfferCheckout.server.ts, src/test/acceptedOfferOrdersSince.test.ts.
3. Usernames with an underscore (public Vault, authenticator recovery, staff search) — src/lib/vaultPublic.ts, vaultPublic.server.ts, twoStep.functions.ts, trustSafety.server.ts, src/test/vaultUsernamePattern.test.ts.
4. Sealed test tooling (not app code) — scripts/isolated-verification/.
Not taken from the draft: its six test-only database migrations, generated types, compiled files.

## Open findings repaired in main
| Finding | Repair | Test |
|---|---|---|
| 1 Print step | Ticked only by a "label_file_opened" shipping-history mark written when the seller opens or saves the label; a passed-over step reads "Not recorded" instead of staying current behind a ticked one | isolatedFindingsDec31, shippingWorkflow |
| 2 Buyer All count | All and every status are counted from the same rows (same division, date, search); My Orders holds every state | unifiedOrders |
| 5 Refund −$0.00 | Summary lines all come from one sales summary: gross − refunded item value − fee − processing = net; any difference is shown as its own line | isolatedFindingsDec31 |
| 6 Withdrawal refusal | The refusal names its reason (test copy: test payout accounts are kept apart; live: finish identity verification). The database rule itself is unchanged | isolatedFindingsDec31 |
| 8 Multi-quantity listing | After an accepted offer is paid, a fixed-price listing with units left goes back on sale (three hold markers cleared, nothing else) | acceptedOfferRestock |
| A | Seller order card shows a waiting buyer cancel request with a Review button | — (screen) |
| B | Seller sees a plain refund failure; provider wording stays in the log | — (screen) |
| C | Own-label carrier is saved as shown. Carrier status stays carrier-set on purpose (a seller's tracking number is not carrier evidence) | — |
| D | Unrecorded fee estimated at the Standard rate and flagged, never the 5% column default | isolatedFindingsDec31 |
| F | Hold wording no longer calls every hold a refund lock | — (screen) |
| G | "New country" needs an earlier sign-in with a known country | sessionSignal.server |
| H | Founder dashboard: no "converting referral" with none; spins shown as switched off | — (screen) |
| I | Owner Founder page links to where the personal code is entered | — (screen) |
| J | Vault-offer checkout: plain standard-shipping sentence, no Retry | — (screen) |
| K | Notification prompt sits above the bottom bar on phones, not over search | — (screen) |
| L | Accounting runner loads its rows through the draft's trusted address | — (tooling) |
| Missing sound | No request for sound files that are not shipped | — |
| Shield image | Not a defect: served on the live site (HTTP 200); the sealed copy refuses outside files | checked live |

## Safety: previews and drafts cannot cause real outside effects
Existing rules were confirmed in code (payments, EasyPost, Shippo, email, text, web push, phone push, supplier orders).
Added: real payment clients refuse on any backend known not to be the app's own; a real Shippo key is refused in a
preview; names-only reports of stray real credentials and live-only switches on a test backend; and a registry test
that fails when a new file reads such a credential without asking the shared rule. No production secret was read,
changed, rotated or deleted. Correction to the draft report: postage, email, text and push were already guarded in
code; what the draft showed is that its ordinary copy is handed real values, which code now refuses in every path.

## Seller education
Owner's sentence, unchanged, in the Seller Agreement step (onboarding), Seller Hub → Seller Tier & Benefits and the
public Seller Tiers page. Estimated proceeds before accepting or countering an offer (Marketplace and Vault), from the
seller's recorded rate, with card processing only when the seller pays it; seller-only, labelled an estimate.

## Paths the signed-in run had not reached
Database level, release-candidates/isolated-dec31-followup/run.sh, 48 checks passed on a throwaway database built
from the structure snapshot, with the rehearsed functions verified identical to the live ones: Marketplace expiry
after 3 hours, buyer decline, seller decline, seller withdraw-and-decline, Vault payment time running out, a Vault
item changed before acceptance, buyer withdrawal, owner decline.
Still NOT RUN on signed-in screens: those same paths as screens; a payment arriving after a Vault hold was released
(provider part); delivered-order return with a return label; prepaid envelope postage purchase; Local Pickup (off,
left off); receipt email; the provider-dependent tests.

## Needs a separate database approval (nothing applied)
- release_accepted_offer treats any earlier paid order by the same buyer on the listing as this offer's payment.
- is_seller_verified reads only real payout accounts (test withdrawals impossible).
- orders.commission_rate default of 5%.
