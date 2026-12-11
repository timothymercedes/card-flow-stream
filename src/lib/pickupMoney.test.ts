import { describe, expect, it } from "vitest";
import { pickupMoneyLines, splitPickupRefund } from "./pickupMoney";

describe("Local Pickup protection fee stays apart from the seller commission", () => {
  it("a $200 item with a $4 protection fee: commission and earnings come from the $200 only", () => {
    const l = pickupMoneyLines({ merchandiseCents: 20000, commissionCents: 1000, protectionFeeCents: 400, processingFeeCents: 700, taxCents: 1750 });
    expect(l.commissionCents + l.sellerEarningsCents).toBe(20000);
    expect(l.verificationFundCents).toBe(400);
    expect(l.buyerPriceCents).toBe(22850);
  });
  it("wallet credit lowers only what the card pays", () => {
    const l = pickupMoneyLines({ merchandiseCents: 10000, commissionCents: 500, protectionFeeCents: 200, processingFeeCents: 300, taxCents: 875, creditCents: 2500 });
    expect(l.cardCents).toBe(8875);
    expect(l.sellerEarningsCents).toBe(9500);
    expect(l.taxHeldCents).toBe(875);
    expect(l.verificationFundCents).toBe(200);
  });
});

describe("refunds on a pickup paid partly with wallet credit", () => {
  const paid = { cardPaidCents: 8875, creditUsedCents: 2500 };
  it("goes to the card first, never more than the card paid", () => {
    expect(splitPickupRefund({ ...paid, amountCents: 5000, refundedSoFarCents: 0, creditRestoredCents: 0 })).toEqual({ cardCents: 5000, creditCents: 0 });
    expect(splitPickupRefund({ ...paid, amountCents: 6375, refundedSoFarCents: 5000, creditRestoredCents: 0 })).toEqual({ cardCents: 3875, creditCents: 2500 });
  });
  it("returns the rest to the wallet and refuses more than was paid", () => {
    expect(splitPickupRefund({ ...paid, amountCents: 11375, refundedSoFarCents: 0, creditRestoredCents: 0 })).toEqual({ cardCents: 8875, creditCents: 2500 });
    expect(splitPickupRefund({ ...paid, amountCents: 11376, refundedSoFarCents: 0, creditRestoredCents: 0 })).toBeNull();
    expect(splitPickupRefund({ ...paid, amountCents: 1, refundedSoFarCents: 11375, creditRestoredCents: 2500 })).toBeNull();
  });
  it("without wallet credit the whole refund goes to the card", () => {
    expect(splitPickupRefund({ cardPaidCents: 22850, creditUsedCents: 0, amountCents: 22850, refundedSoFarCents: 0, creditRestoredCents: 0 })).toEqual({ cardCents: 22850, creditCents: 0 });
  });
});
