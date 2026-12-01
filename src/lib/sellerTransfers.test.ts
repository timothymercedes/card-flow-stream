import { describe, expect, it } from "vitest";
import { allocateReversal, payoutTierPct, releasableCents, reversalForRefundCents, transferGroupFor, transferIdempotencyKey } from "./sellerTransfers";

describe("payout tiers", () => {
  it("pays 10% for 0-49 lifetime deliveries", () => { expect(payoutTierPct(0)).toBe(10); expect(payoutTierPct(49)).toBe(10); });
  it("pays 30% for 50-74", () => { expect(payoutTierPct(50)).toBe(30); expect(payoutTierPct(74)).toBe(30); });
  it("pays 70% for 75-99", () => { expect(payoutTierPct(75)).toBe(70); expect(payoutTierPct(99)).toBe(70); });
  it("pays 95% at 100+ and never the reserved 5%", () => { expect(payoutTierPct(100)).toBe(95); expect(payoutTierPct(100000)).toBe(95); });
});

describe("tier upgrades never pay twice", () => {
  const net = 9500; // $95.00 seller net
  it("releases $9.50 at the first tier", () => expect(releasableCents(net, 0, 0)).toBe(950));
  it("releases only the difference after reaching 50 deliveries", () => expect(releasableCents(net, 50, 950)).toBe(1900));
  it("releases only the difference at 75 and 100 deliveries", () => {
    expect(releasableCents(net, 75, 2850)).toBe(3800);
    expect(releasableCents(net, 100, 6650)).toBe(2375);
  });
  it("adds up to 95% in total, leaving 5% reserved", () => expect(950 + 1900 + 3800 + 2375).toBe(Math.floor(net * 0.95)));
  it("releases nothing when the tier amount was already paid", () => expect(releasableCents(net, 50, 2850)).toBe(0));
  it("never goes negative if more was already released", () => expect(releasableCents(net, 0, 5000)).toBe(0));
});

describe("refunds take back released seller money", () => {
  it("takes nothing back when nothing was released", () =>
    expect(reversalForRefundCents({ refundCents: 4000, chargeCents: 10000, transferredCents: 0, alreadyReversedCents: 0 })).toBe(0));
  it("takes back the refunded share on a partial refund", () =>
    expect(reversalForRefundCents({ refundCents: 4000, chargeCents: 10000, transferredCents: 2850, alreadyReversedCents: 0 })).toBe(1140));
  it("takes back everything on a full refund", () =>
    expect(reversalForRefundCents({ refundCents: 10000, chargeCents: 10000, transferredCents: 2850, alreadyReversedCents: 0 })).toBe(2850));
  it("never takes back more than the seller still holds", () =>
    expect(reversalForRefundCents({ refundCents: 10000, chargeCents: 10000, transferredCents: 2850, alreadyReversedCents: 2000 })).toBe(850));
  it("rounds up so the platform is not left a fraction short", () =>
    expect(reversalForRefundCents({ refundCents: 1, chargeCents: 3, transferredCents: 100, alreadyReversedCents: 0 })).toBe(34));
  it("rejects a refund larger than the charge", () =>
    expect(() => reversalForRefundCents({ refundCents: 10001, chargeCents: 10000, transferredCents: 1, alreadyReversedCents: 0 })).toThrow());
  it("splits a reversal across transfers without exceeding any of them", () => {
    expect(allocateReversal(1140, [{ id: "t30", amountCents: 1900, reversedCents: 0 }, { id: "t10", amountCents: 950, reversedCents: 0 }])).toEqual([{ id: "t30", amountCents: 1140 }]);
    expect(allocateReversal(1710, [{ id: "t30", amountCents: 1900, reversedCents: 1140 }, { id: "t10", amountCents: 950, reversedCents: 0 }])).toEqual([{ id: "t30", amountCents: 760 }, { id: "t10", amountCents: 950 }]);
  });
  it("refuses to reverse more than was released", () =>
    expect(() => allocateReversal(3000, [{ id: "t", amountCents: 2850, reversedCents: 0 }])).toThrow());
});

describe("retry safety", () => {
  it("uses one key per payout request and environment", () => {
    const id = "67caf393-0e56-4006-9ac3-a152c0497c58";
    expect(transferIdempotencyKey("live", id)).toBe(transferIdempotencyKey("live", id));
    expect(transferIdempotencyKey("live", id)).not.toBe(transferIdempotencyKey("sandbox", id));
  });
  it("rejects malformed payout request ids", () => expect(() => transferIdempotencyKey("live", "x; drop")).toThrow());
  it("groups a charge by its orders regardless of order", () => expect(transferGroupFor(["b", "a"])).toBe(transferGroupFor(["a", "b"])));
});
