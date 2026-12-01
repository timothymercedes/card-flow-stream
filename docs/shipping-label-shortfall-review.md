# Seller-paid app-label shortfalls

Approved December 1, 2026: deduct the difference between an app-printed label's actual cost and the buyer's shipping payment from that seller's earnings on the order. Seller-selected free shipping means the seller covers all actual postage. Do not increase the buyer payment or charge a saved card under this approval.

The pure integer-cent calculation is tested in `src/lib/shippingLabelShortfall.test.ts`. It has no application callers and changes no balances. The $4.75 test cost is a hypothetical input, not a quoted carrier rate.

## Verified integration blocker

A read-only inspection of the shared database found no `public.record_label_purchase` function, although `src/lib/shippo.functions.ts` calls it after buying a label and only logs an error. Existing payout allocation and breakdown use `orders.seller_payout_amount`. A browser-only subtraction would not protect actual withdrawals.

Shared database repair remains separately approval-gated. No migration, payment, label purchase, refund, production deployment or publication was performed for this decision.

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

Before activation, establish server-owned mailing evidence and buyer-owned receipt confirmation, classify eligible envelopes from trusted order/package data, and integrate the exception consistently into the existing balance view, breakdown and allocator. Do not fabricate carrier delivery or count an untracked receipt as a carrier-verified delivery milestone. Shared-database integration remains separately approval-gated; buyer delivery choice approval is still unanswered.