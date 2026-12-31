import { describe, expect, it } from "vitest";
import { sellerShippingStages } from "@/lib/shippingStages";
import { sellerOrderMoney, sellerSalesSummary } from "@/lib/sellerOrderMoney";
import { withdrawalRefusalText, WITHDRAWAL_NEEDS_VERIFICATION, WITHDRAWAL_TEST_COPY_REFUSAL } from "@/lib/withdrawalExecution";
import { isKnownSentence } from "@/lib/knownSentences";

// Repairs to the open findings of the Dec 31 2026 isolated verification report.
describe("Print & Attach Label rests on a record", () => {
  const labelled = { payment_status: "paid", packed_at: "2026-12-31T17:00:00Z", label_url: "https://x/label.pdf", tracking_number: "9400" };
  const state = (o: Parameters<typeof sellerShippingStages>[0], ui = {}) => Object.fromEntries(sellerShippingStages(o, ui).map((s) => [s.key, s.state]));
  it("is ticked only when the label file was opened or saved", () => {
    expect(state(labelled).print).toBe("current");
    expect(state(labelled, { labelOpened: true }).print).toBe("done");
    expect(state(labelled, { labelOpened: true }).scan).toBe("current");
  });
  it("is never ticked by a scan or a delivery, and no longer stays the current step behind a ticked one", () => {
    const scanned = state({ ...labelled, dropoff_scanned_at: "2026-12-31T17:15:26Z" });
    expect(scanned.print).toBe("unrecorded");
    expect(scanned.scan).toBe("done");
    expect(scanned.dropoff).toBe("current");
    expect(Object.values(scanned).filter((s) => s === "current")).toHaveLength(1);
  });
  it("cannot be ticked without a label", () => {
    expect(state({ payment_status: "paid", packed_at: "2026-12-31T17:00:00Z" }, { labelOpened: true }).print).not.toBe("done");
  });
});

describe("wallet summary adds up", () => {
  // The report's seller: one refunded sale, two standing sales.
  const orders = [
    { amount: 44, shipping_amount: 4, payment_status: "refunded", status: "cancelled", paid_at: "x", refunded_amount: 52, commission_amount: 3.2, seller_processing_fee_cents: 0, seller_payout_amount: 36.8 },
    { amount: 6, shipping_amount: 0.8, payment_status: "paid", status: "delivered", paid_at: "x", commission_amount: 0.42, seller_processing_fee_cents: 49, seller_payout_amount: 4.29 },
    { amount: 5.3, shipping_amount: 0.8, payment_status: "paid", status: "pending", paid_at: "x", commission_amount: 0.36, seller_processing_fee_cents: 47, seller_payout_amount: 3.67 },
  ];
  it("gross minus refunded item value, platform fee and processing equals net earnings", () => {
    const s = sellerSalesSummary(orders);
    expect(s.refunds).toBe(40);
    expect(s.commission).toBe(0.78); expect(s.processing).toBe(0.96);
    expect(Math.round((s.grossPaid - s.refunds - s.commission - s.processing) * 100)).toBe(Math.round(s.earnings * 100));
    expect(s.fees).toBe(1.74);
  });
});

describe("a fee that is not recorded is never shown as 5%", () => {
  it("ignores the order's default 5% rate column and estimates at the caller's rate", () => {
    const m = sellerOrderMoney({ amount: 100, commission_rate: 0.05 }, 0.08);
    expect(m.commission).toBe(8); expect(m.commissionRecorded).toBe(false);
  });
  it("keeps a rate that was really set on the order, and always prefers the recorded fee", () => {
    expect(sellerOrderMoney({ amount: 100, commission_rate: 0.03 }, 0.08).commission).toBe(3);
    const paid = sellerOrderMoney({ amount: 5.2, commission_rate: 0.08, commission_amount: 0.42 }, 0.08);
    expect(paid.commission).toBe(0.42); expect(paid.commissionRecorded).toBe(true);
  });
});

describe("a refused withdrawal names its reason", () => {
  const db = "Stripe identity verification required before requesting payouts";
  it("on a test copy says test payout accounts are kept apart; on the live site says what to finish", () => {
    expect(withdrawalRefusalText(db, true)).toBe(WITHDRAWAL_TEST_COPY_REFUSAL);
    expect(withdrawalRefusalText(db, false)).toBe(WITHDRAWAL_NEEDS_VERIFICATION);
  });
  it("both sentences are shown to members in their language, and other refusals keep their wording", () => {
    expect(isKnownSentence(WITHDRAWAL_TEST_COPY_REFUSAL)).toBe(true);
    expect(isKnownSentence(WITHDRAWAL_NEEDS_VERIFICATION)).toBe(true);
    expect(withdrawalRefusalText("No earnings are available to withdraw yet.", true)).toBe("No earnings are available to withdraw yet.");
  });
});
