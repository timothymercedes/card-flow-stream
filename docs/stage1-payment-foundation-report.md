# Stage 1 — Stripe payment foundation: progress report (Dec 1, 2026)

Status: **Stage 1 is not complete.** No real charge, transfer, payout or refund was made. Nothing was published. No database change and no Stripe setting change was made.

## Corrections to the earlier audit
- The checkout client token is **not** missing. Preview builds carry the test token and published builds carry the live token (`.env.development` / `.env.production`). The earlier audit only looked at the server shell.
- Because of that, real Marketplace checkout is **open on the published site today**, using the old model that sends the seller's share immediately. The lock below only takes effect once this version is published.
- No Stripe endpoint is registered for `/api/public/stripe/webhook`. The only app endpoint is `/api/public/payments/webhook`.

## What changed in code
| File | Change |
| --- | --- |
| `src/lib/paymentConfirmation.ts` | `liveSellerSalesOpen` / `assertLiveSellerSalesOpen` (closed unless `LIVE_SELLER_SALES_RELEASED=true`), `refundConfirmed` |
| `src/lib/stripe-connect.functions.ts` | Real Marketplace checkout refuses before any Stripe call while closed |
| `src/lib/auctionCharge.functions.ts` | Real live-show automatic charges refuse while closed |
| `src/lib/offers.functions.ts`, `src/lib/createOffer.functions.ts` | Offer paths that authorize or capture money refuse while closed; releasing an authorization still works |
| `src/lib/order-actions.functions.ts`, `src/lib/stripeWebhook.server.ts` | An order is marked refunded, and the buyer told so, only after Stripe reports the refund succeeded |
| `src/lib/sellerTransfers.ts` | Pure rules for the new model: tier amounts, tier-upgrade difference, refund take-back, retry keys (not yet wired to payments) |
| `scripts/sct-sandbox/` | Read-only settings probe and fake-money test run |

Not changed: fees, commissions, PB Store, PB Bazaar, tips, stream promotions, saved cards, trade labels.

## Test results
- App tests: 71 passed across payment confirmation, payment safety, fee policy, order settlement and the new seller-transfer rules (37 new or extended).
- Payout rules on a throwaway database: 25/25 base checks and 31/31 envelope checks passed (4-hour carrier release, 10% new-seller tier, higher tier unlocks only the difference, dispute/fraud/lost-package/frozen holds, admin release audited, browsers blocked from payout fields).
- Stripe test mode, fake money (`scripts/sct-sandbox/last-run.json`): 7 passed, 7 blocked, 1 failed.
  - Passed: buyer payment stays with the platform with zero transfers at purchase; declined card creates nothing; partial refund; duplicate refund request refunds once; full refund; refund above the charge refused; refund before any seller release.
  - Failed/blocked: creating a test seller account — **Connect is not enabled in the test sandbox**. Every seller-side test (onboarding, 10% release, retry, tier-upgrade difference, over-transfer, reversals, refund after the seller withdrew) is blocked until it is.

## Stripe settings found (read-only)
- Live account can take charges and pay out; one connected seller account is fully verified; platform payout schedule is manual.
- Live app notifications are subscribed only to: checkout completed, invoice payment failed and subscription events. **Not** subscribed: payment succeeded/failed, refunds, disputes, delayed-payment results, expired checkout. Connected-account updates need a separate Connect endpoint, which does not exist.
- Signature checking is in place on both app routes; duplicate deliveries are rejected by the event table and the atomic settlement function. This was read in code, not exercised with a real delivery this stage.

## Remaining before Stage 2 can be requested
1. Publish this version so the lock is actually in force (needs owner authorization).
2. Owner enables Connect in the Stripe **test** sandbox; then re-run `bun scripts/sct-sandbox/run.ts`.
3. Database change (needs separate approval, tested on a throwaway database first): mark each order with its charge model so old immediately-paid orders can never be paid again, record each seller transfer, and take released money back on refunds.
4. Wire real checkout to hold funds on the platform and release through the payout rules; replace `reverse_transfer` refunds for the new model.
5. Subscribe the missing notification events in test, then live (live needs approval).
6. End-to-end test checkout in the browser, seller onboarding, dispute hold and duplicate/failed notification delivery.

## Confirmations
- Payout rules cannot be bypassed: **not yet confirmed for money movement.** The database rules are verified, but under the current model Stripe pays the seller at purchase, outside those rules.
- Production live checkout closed: **not yet.** Closed in this version's code and tests; in force only after publishing.
