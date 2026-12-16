import { describe, expect, it } from "vitest";
import { canRequestWithdrawal, withdrawalRequestInput } from "./withdrawalPolicy";

describe("seller withdrawal policy", () => {
  it("adds no platform minimum, leaving provider limits to Stripe", () => {
    for (const amountCents of [1, 50, 99, 100, 499, 500]) {
      expect(withdrawalRequestInput.parse({ amountCents }).amountCents).toBe(amountCents);
      expect(canRequestWithdrawal({ enabled: true, frozen: false, inFlight: false, availableCents: amountCents })).toBe(true);
    }
    for (const amountCents of [0, -1, 0.5]) expect(withdrawalRequestInput.safeParse({ amountCents }).success).toBe(false);
  });
  it("refuses unavailable, frozen, or already requested earnings", () => {
    const eligible = { enabled: true, frozen: false, inFlight: false, availableCents: 100 };
    for (const change of [{ enabled: false }, { frozen: true }, { inFlight: true }, { availableCents: 0 }]) {
      expect(canRequestWithdrawal({ ...eligible, ...change })).toBe(false);
    }
  });
});