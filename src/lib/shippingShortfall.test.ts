import { describe, expect, it } from "vitest";
import { shortfallOwedCents, shortfallStatus } from "./shippingShortfall";

describe("seller shipping shortfall", () => {
  it("owes only the confirmed share that is not yet settled", () => {
    expect(shortfallOwedCents({ yourShareCents: 120, settledCents: 0 })).toBe(120);
    expect(shortfallOwedCents({ yourShareCents: 120, settledCents: 100 })).toBe(20);
    expect(shortfallOwedCents({ yourShareCents: 120, settledCents: 120 })).toBe(0);
  });
  it("owes nothing while disputed or under review, and never a negative amount", () => {
    expect(shortfallOwedCents({ yourShareCents: 0, settledCents: 0 })).toBe(0);
    expect(shortfallOwedCents({ yourShareCents: 0, settledCents: 120 })).toBe(0);
    expect(shortfallStatus({ state: "disputed", yourShareCents: 0, settledCents: 0 })).toContain("nothing is charged");
    expect(shortfallStatus({ state: "under_review", yourShareCents: 0, settledCents: 0 })).toContain("nothing is charged");
  });
  it("shows a fully recovered difference as settled", () => {
    expect(shortfallStatus({ state: "seller_responsible", yourShareCents: 120, settledCents: 120 })).toBe("Settled");
    expect(shortfallStatus({ state: "seller_responsible", yourShareCents: 120, settledCents: 20 })).toBe("Your responsibility");
  });
});
