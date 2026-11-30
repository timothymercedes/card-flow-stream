import { describe, expect, it } from "vitest";
import { payoutTierFor, releasedShareCents, releaseAt } from "@/lib/payoutTiers";

describe("seller payout tiers", () => {
  it("new sellers start at 10% with no delivery minimum", () => {
    expect(payoutTierFor(0).pct).toBe(10);
    expect(payoutTierFor(49).pct).toBe(10);
  });
  it("50-74 deliveries unlock 30%", () => {
    expect(payoutTierFor(50).pct).toBe(30);
    expect(payoutTierFor(74).pct).toBe(30);
  });
  it("75-99 deliveries unlock 70%", () => {
    expect(payoutTierFor(75).pct).toBe(70);
    expect(payoutTierFor(99).pct).toBe(70);
  });
  it("100+ deliveries unlock 95%", () => {
    expect(payoutTierFor(100).pct).toBe(95);
    expect(payoutTierFor(1000).pct).toBe(95);
  });
  it("counts deliveries remaining to the next tier", () => {
    expect(payoutTierFor(12).remainingToNext).toBe(38);
    expect(payoutTierFor(74).remainingToNext).toBe(1);
    expect(payoutTierFor(100).next).toBeNull();
  });
  it("releases only the tier share of an order", () => {
    expect(releasedShareCents(10000, 10)).toBe(1000);
    expect(releasedShareCents(10000, 95)).toBe(9500);
    expect(releasedShareCents(999, 30)).toBe(299);
  });
  it("funds release four hours after carrier-confirmed delivery", () => {
    const d = new Date("2026-11-30T10:00:00Z");
    expect(releaseAt(d).toISOString()).toBe("2026-11-30T14:00:00.000Z");
  });
});
