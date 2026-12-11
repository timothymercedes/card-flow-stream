// Rehearsal figures for tests only (never imported by the app): the same shapes the Shipping Reserve rehearsal uses.
import type { ReserveEntry, ReservePosition, ShippingReserveData } from "./shippingReserve";

const base: ReserveEntry = {
  orderId: "20000000-0000-4000-8000-000000000040", environment: "production", division: "marketplace", sellerId: "00000000-0000-4000-8000-000000000051", labelCount: 1, carriers: "USPS", firstLabelAt: "2026-12-01T15:00:00.000Z",
  collectedCents: 800, labelCostCents: 500, purchaseCents: 500, adjustmentsCents: 0, labelRefundsCents: 0, shipped: true, closed: false, onHold: false, earnedCents: 300, pendingCents: 0, unrecognisedCents: 0,
  shortfallCents: 0, platformExpenseCents: 0, sellerShortfallCents: 0, reviewCents: 0, recoveredCents: 0, outstandingCents: 0, heldCents: 0, returnedCents: 0, holdReleasedCents: 0, caseState: null, caseOrigin: null, reasonCode: null,
  orderNumber: "PB-1040", title: "Graded card", tracking: "9400100000000000000040", sellerName: "cardking",
};
const line = (id: number, patch: Partial<ReserveEntry>): ReserveEntry => ({ ...base, orderId: base.orderId.slice(0, -2) + String(id), orderNumber: `PB-10${id}`, ...patch });

export const fixtureEntries: ReserveEntry[] = [
  base, // $8.00 collected, $5.00 label: $3.00 surplus
  line(41, { shipped: false, earnedCents: 0, pendingCents: 300, unrecognisedCents: 300, firstLabelAt: "2026-12-02T15:00:00.000Z" }), // waiting to ship
  line(42, { onHold: true, firstLabelAt: "2026-12-03T15:00:00.000Z" }), // surplus on hold (open dispute)
  line(43, { environment: "test", collectedCents: 80, labelCostCents: 200, purchaseCents: 200, earnedCents: 0, shortfallCents: 120, sellerShortfallCents: 120, outstandingCents: 120, caseState: "seller_responsible", caseOrigin: "label_purchase" }),
  line(44, { collectedCents: 80, labelCostCents: 200, purchaseCents: 200, earnedCents: 0, shortfallCents: 120, sellerShortfallCents: 120, outstandingCents: 120, heldCents: 100, caseState: "seller_responsible", caseOrigin: "label_purchase", firstLabelAt: "2026-12-08T15:00:00.000Z" }),
  line(45, { collectedCents: 80, labelCostCents: 200, purchaseCents: 200, earnedCents: 0, shortfallCents: 120, sellerShortfallCents: 120, recoveredCents: 120, outstandingCents: 0, caseState: "seller_responsible", caseOrigin: "label_purchase", firstLabelAt: "2026-12-08T16:00:00.000Z" }),
  line(46, { collectedCents: 80, labelCostCents: 200, purchaseCents: 200, earnedCents: 0, shortfallCents: 120, reviewCents: 120, outstandingCents: 120, caseState: "disputed", caseOrigin: "label_purchase", sellerName: "mintvault", sellerId: "00000000-0000-4000-8000-000000000052" }),
  line(47, { collectedCents: 80, labelCostCents: 300, purchaseCents: 200, adjustmentsCents: 100, earnedCents: -100, shortfallCents: 220, platformExpenseCents: 100, sellerShortfallCents: 120, recoveredCents: 120, outstandingCents: 0, returnedCents: 30, caseState: "decided", caseOrigin: "carrier_adjustment", reasonCode: "carrier_integration_error" }),
];
// earned in the ledger = 300 + 300 - 100; on hold 300; label money out 120 + 120
export const fixturePosition: ReservePosition = {
  earnedCents: 500, expectedCents: 500, onHoldCents: 300, outstandingCents: 240, withdrawalsPendingCents: 0, withdrawalsCompletedCents: 0,
  platformAvailableCents: 1500, sellerHoldsCents: 100, sellerCreditsCents: 30, netCents: -40, availableCents: 0, withdrawalsEnabled: false,
};
export const fixtureData: ShippingReserveData = {
  installed: true, entries: fixtureEntries, position: fixturePosition, complete: true,
  labels: [{ transactionId: "r40", orderId: base.orderId, environment: "production", carrier: "USPS", service: "Ground Advantage", costCents: 500, adjustmentCents: 0, refundedCents: 0, refundStatus: "none", createdAt: base.firstLabelAt }],
  audit: [{ at: base.firstLabelAt, source: "Label", kind: "purchased", orderId: base.orderId, amountCents: 500, reference: "purchase:r40", actorId: null, notes: null }],
  withdrawals: [],
};
