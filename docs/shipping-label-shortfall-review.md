# Seller-paid app-label shortfalls

Approved December 1, 2026: deduct the difference between an app-printed label's actual cost and the buyer's shipping payment from that seller's earnings on the order. Seller-selected free shipping means the seller covers all actual postage. Do not increase the buyer payment or charge a saved card under this approval.

The pure integer-cent calculation is tested in `src/lib/shippingLabelShortfall.test.ts`. It has no application callers and changes no balances. The $4.75 test cost is a hypothetical input, not a quoted carrier rate.

## Verified integration blocker

A read-only inspection of the shared database found no `public.record_label_purchase` function, although `src/lib/shippo.functions.ts` calls it after buying a label and only logs an error. Existing payout allocation and breakdown use `orders.seller_payout_amount`. A browser-only subtraction would not protect actual withdrawals.

The owner approved the accounting repair and future-available-earnings recovery on December 1, 2026. The accounting candidate remains isolated and inactive while provider-backed payment verification is completed. No production payment, label purchase, transfer reversal, bank charge, deployment or publication was performed.

## Built and tested shipping-debt candidate

`release-candidates/shipping-label-accounting/` contains service-only label recording, owner-readable shipping debts and append-only events, per-order recovery allocations, confirmed-refund reversal, and the matching balance/breakdown/payout-allocator integration. Gross commission/payout values and actual paid-out amounts remain unchanged. Each real adjustment creates a deterministic seller notification.

The disposable PostgreSQL tests cover exact shortfalls, carrier transaction replay/conflicts, combined shipping credit used once, replacement labels, seller-free postage, wrong currency, queued versus confirmed refunds, partial recovery and carry-forward, reserved/disputed/already-paid/locked/frozen/in-flight funds, owner-only reads, immutable audit, and simultaneous recovery/refund retries. These tests are not production cash-flow verification.

Seller disclosure now appears in Payout & recovery history as an **upcoming, inactive** policy. Recovery is not enabled or wired to existing label/payout handlers. The candidate does not reverse Stripe transfers or charge a bank account.

### Remaining activation gate

Current production checkout uses destination charges and transfers seller proceeds before postage is purchased. A local reduction alone does not recover actual cash already transferred. Production-equivalent verification must prove how future *available* seller earnings are retained for shipping recovery without reversing completed transfers or using reserves; the existing charge model cannot be cut over silently. Carrier invoice charges, buyer-shipping refunds and notification/readback must reconcile before this candidate is installed or enabled in the shared database.

## Buyer delivery choices

The additive `orders.delivery_choice` field was applied as migration 0107 after its disposable-database test. Signed carrier choices are built into shared test checkout (card tracking, expedited and express when offered; merchandise and PB Store included, Bazaar/live separate). The server verifies buyer, seller, exact cart, pricing/packaging, destination and 15-minute expiry. Sandbox repricing changes in-memory checkout amounts only; only the signed test choice is stored, never payment success or production shipping/payout fields. Live checkout rejects these unreleased choices.

55 shipping/delivery/checkout checks passed. A non-spending call to the real Shippo test API returned 12 services; the sampled tracked quote was $6.29 and Priority Mail $8.41 for the synthetic New York test package, not universal prices. The actual signed-in owner cart is empty, so no real-input checkout/payment flow was exercised or claimed.

## Required accounting repair and isolated verification

- Record the actual carrier transaction and cost server-side; verify currency and order/seller ownership. A rate estimate is not a purchased-label cost.
- Apply the shortfall once per carrier transaction atomically with order earnings and an auditable accounting event. Retry/concurrent delivery must not double-deduct.
- Aggregate all labels and buyer shipping for one combined seller shipment; do not reuse the entire buyer payment for every package or replacement label.
- Preserve existing commission and payout eligibility rules; every balance read, payout allocator and withdrawal gate must use the same net earnings.
- If earnings were already withdrawn or are insufficient, retain an auditable owed balance/hold rather than silently discard the debt. Design and test this with the existing hold accounting before release.
- Restore only the recovered seller deduction after a confirmed carrier refund, not a queued refund request; do not mint a second buyer shipping credit. Test refund retries and replacement labels.
- Keep giveaway host-card billing and trade sender-paid labels separate to prevent double charging; PB Bazaar remains supplier-managed.
- Verify seller disclosure and net order earnings readback in an isolated signed-in end-to-end flow before activation.

## Envelope release decision

Approved December 1, 2026: untracked envelopes release the eligible tier share when the buyer confirms receipt OR 14 days after mailing with no problem reported. The pure timing calculation is tested in `src/lib/envelopePayoutEligibility.test.ts` and has no payout callers. Active disputes, fraud flags, chargebacks and investigations must still block both release paths.

Before activation, establish server-owned mailing evidence and buyer-owned receipt confirmation, classify eligible envelopes from trusted order/package data, and integrate the exception consistently into the existing balance view, breakdown and allocator. Do not fabricate carrier delivery or count an untracked receipt as a carrier-verified delivery milestone. Envelope-release integration remains separate from the approved shipping-debt accounting and delivery field; it has not been activated.
### Seller disclosure verification

The real signed-in owner payout page displayed the expanded upcoming recovery policy at desktop and 390px phone widths, with no horizontal overflow or runtime errors. No payout request was made. The owner cart was also verified signed in and empty.
