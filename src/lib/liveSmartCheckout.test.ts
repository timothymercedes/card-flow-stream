import { describe, expect, it } from "vitest";
import { HOLD_RELEASE_NOTICE, SMART_CHECKOUT_CONSENT, finalizeBatch, mustSettleNow, canBid, captureConfirmed, incrementEligible, incrementRefusalFallback, planSettlement, planWin, recoverFailedTopUp, runningBalance, showReceipt, winAuthorizationCents, type Batch } from "./liveSmartCheckout";

const now = Date.parse("2026-12-08T20:00:00Z");
const batch = (over: Partial<Batch> = {}): Batch => ({ id: "b1", status: "open", authorizedCents: 5_000, supportsIncrement: true, authorizedAtMs: now - 3_600_000, items: [{ orderId: "o1", cents: 3_000 }, { orderId: "o2", cents: 2_000 }], ...over });

describe("Live Smart Checkout", () => {
  it("a win authorizes exactly the winning amount plus fees, tax and estimated shipping", () => {
    expect(winAuthorizationCents({ bidCents: 2_500, feeCents: 103, taxCents: 222, estimatedShippingCents: 80 })).toBe(2_905);
  });
  it("the first win starts a new authorization for that win only", () => {
    expect(planWin(null, 2_905, now)).toEqual({ action: "authorize_new", amountCents: 2_905 });
  });
  it("a further win raises the existing authorization when the card supports it", () => {
    expect(planWin(batch(), 1_200, now)).toEqual({ action: "increment", batchId: "b1", newTotalCents: 6_200 });
  });
  it("when the card cannot be raised, the new win gets its own separate hold and the earlier hold is left alone", () => {
    expect(planWin(batch({ supportsIncrement: false }), 1_200, now)).toEqual({ action: "authorize_new", amountCents: 1_200, separateFrom: "b1" });
  });
  it("a hold is settled early only near the deadline its own bank gave, never on a fixed assumption", () => {
    expect(planWin(batch({ captureBeforeMs: now + 11 * 3_600_000 }), 1_200, now)).toMatchObject({ action: "settle_then_authorize_new", reason: "authorization_aging" });
    expect(planWin(batch({ captureBeforeMs: now + 13 * 3_600_000 }), 1_200, now)).toMatchObject({ action: "increment" });
    expect(mustSettleNow({ authorizedAtMs: now - 37 * 3_600_000, captureBeforeMs: null }, now)).toBe(true);
    expect(mustSettleNow({ authorizedAtMs: now - 35 * 3_600_000, captureBeforeMs: null }, now)).toBe(false);
  });
  it("final amounts never exceed what each item was authorized for, and the fixed processing cost is charged once", () => {
    const items = [
      { orderId: "a", itemCents: 1_000, shippingCents: 300, taxCents: 115, processingCents: 42, sellerProcessingCents: 0 },
      { orderId: "b", itemCents: 2_000, shippingCents: 0, taxCents: 178, processingCents: 65, sellerProcessingCents: 0 },
    ];
    const f = finalizeBatch(items, { shippingCents: [200, 0], taxCents: [106, 178], buyerProcessingTotalCents: 77, sellerProcessingTotalCents: 0 });
    expect(f.lines.map((l) => l.processingCents).reduce((a, b) => a + b, 0)).toBe(77);
    expect(f.lines.every((l, i) => l.processingCents <= items[i]!.processingCents)).toBe(true);
    expect(f.captureCents).toBe(1_000 + 200 + 106 + 2_000 + 178 + 77);
    expect(f.releaseCents).toBe(3_700 - f.captureCents);
    const same = finalizeBatch(items, { shippingCents: [900, 0], taxCents: [900, 900], buyerProcessingTotalCents: 900, sellerProcessingTotalCents: 0 });
    expect(same.captureCents).toBe(3_700);
    expect(same.releaseCents).toBe(0);
  });
  it("increment support is read from the real payment, not assumed from manual capture", () => {
    expect(incrementEligible({ status: "requires_capture", capture_method: "manual", incremental_authorization_status: "available" })).toBe(true);
    expect(incrementEligible({ status: "requires_capture", capture_method: "manual", incremental_authorization_status: "unavailable" })).toBe(false);
    expect(incrementEligible({ status: "requires_capture", capture_method: "manual" })).toBe(false);
    expect(incrementEligible({ status: "succeeded", capture_method: "manual", incremental_authorization_status: "available" })).toBe(false);
  });
  it("bidding stops without a card or after a failed authorization", () => {
    expect(canBid({ hasPaymentMethod: false, authorizationFailed: false, batchNeedsBuyer: false })).toEqual({ ok: false, reason: "add_card" });
    expect(canBid({ hasPaymentMethod: true, authorizationFailed: true, batchNeedsBuyer: false })).toEqual({ ok: false, reason: "fix_payment" });
    expect(canBid({ hasPaymentMethod: true, authorizationFailed: false, batchNeedsBuyer: true })).toEqual({ ok: false, reason: "fix_payment" });
    expect(canBid({ hasPaymentMethod: true, authorizationFailed: false, batchNeedsBuyer: false })).toEqual({ ok: true });
  });
  it("end of show: captures the final amount and releases the unused hold", () => {
    expect(planSettlement(batch(), 4_600)).toEqual({ action: "capture", captureCents: 4_600, releaseCents: 400 });
    expect(planSettlement(batch(), 5_000)).toEqual({ action: "capture", captureCents: 5_000, releaseCents: 0 });
  });
  it("a higher final amount gets the extra authorization first and never captures above what is authorized", () => {
    expect(planSettlement(batch(), 5_300)).toEqual({ action: "top_up_then_capture", topUpCents: 300, captureCents: 5_300 });
    expect(planSettlement(batch({ supportsIncrement: false }), 5_300)).toEqual({ action: "capture_authorized_and_ask_buyer", captureCents: 5_000, remainingCents: 300 });
  });
  it("if the extra authorization fails: only fully covered items are paid, the rest stay unpaid, nothing extra is taken", () => {
    const r = recoverFailedTopUp(batch({ authorizedCents: 4_000 }));
    expect(r).toEqual({ captureCents: 3_000, coveredOrderIds: ["o1"], unpaidOrderIds: ["o2"], releaseCents: 1_000 });
    expect(r.captureCents).toBeLessThanOrEqual(4_000);
  });
  it("an order is paid only when the capture is confirmed for the exact amount", () => {
    expect(captureConfirmed({ status: "succeeded", amount_received: 4_600 }, 4_600)).toBe(true);
    expect(captureConfirmed({ status: "requires_capture", amount_received: 0 }, 4_600)).toBe(false);
    expect(captureConfirmed({ status: "processing", amount_received: 4_600 }, 4_600)).toBe(false);
    expect(captureConfirmed({ status: "succeeded", amount_received: 4_500 }, 4_600)).toBe(false);
  });
  it("shows a running balance during the show", () => {
    expect(runningBalance([{ bidCents: 2_500, feeCents: 100, taxCents: 200, estimatedShippingCents: 80 }, { bidCents: 1_000, feeCents: 60, taxCents: 80, estimatedShippingCents: 0 }])).toEqual({ items: 2, bidsCents: 3_500, feesCents: 160, taxCents: 280, shippingCents: 80, totalCents: 4_020 });
  });
  it("the receipt lists every item and must add up to the captured amount", () => {
    const lines = showReceipt([{ title: "Card A", bidCents: 2_500 }, { title: "Card B", bidCents: 1_000 }], { shippingCents: 80, taxCents: 280, processingCents: 160 }, 4_020);
    expect(lines.map((l) => l.label)).toEqual(["Card A", "Card B", "Shipping (combined)", "Sales tax", "Card processing fee"]);
    expect(() => showReceipt([{ title: "Card A", bidCents: 2_500 }], { shippingCents: 0, taxCents: 0, processingCents: 0 }, 2_600)).toThrow();
  });
  it("the release notice makes no promise about how fast the bank shows it", () => {
    expect(HOLD_RELEASE_NOTICE).toMatch(/depends on your bank/);
    expect(HOLD_RELEASE_NOTICE).not.toMatch(/\d+\s*(–|-|to)\s*\d+\s*(business )?days/i);
  });
  it("a refused raise falls back to a separate hold only when the earlier hold is confirmed intact", () => {
    expect(incrementRefusalFallback({ status: "requires_capture", amount_capturable: 5_000 }, 5_000)).toBe("separate_hold");
    expect(incrementRefusalFallback({ status: "requires_capture", amount_capturable: 6_200 }, 5_000)).toBe("reconcile");
    expect(incrementRefusalFallback({ status: "canceled", amount_capturable: 0 }, 5_000)).toBe("reconcile");
    expect(incrementRefusalFallback(null, 5_000)).toBe("reconcile");
  });
  it("buyer consent discloses separate holds before bidding", () => {
    expect(SMART_CHECKOUT_CONSENT).toMatch(/separate hold/);
  });
});
