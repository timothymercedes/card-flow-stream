import { describe, expect, it } from "vitest";
import { cleanPickupCode, pickupCodeProblem, pickupRefusalMessage } from "./pickupHandoff";

describe("local pickup codes", () => {
  it("accepts only a six-digit code", () => {
    expect(pickupCodeProblem("123456")).toBeNull();
    expect(pickupCodeProblem("12345")).toBe("Enter the buyer's 6-digit pickup code.");
    expect(pickupCodeProblem("12345a")).not.toBeNull();
    expect(pickupCodeProblem("1234567")).not.toBeNull();
  });
  it("keeps only digits from what the seller types", () => {
    expect(cleanPickupCode("123 456")).toBe("123456");
    expect(cleanPickupCode("12-34-56-78")).toBe("123456");
  });
  it("tells the seller how many tries are left", () => {
    expect(pickupRefusalMessage({ reason: "wrong_code", attempts_left: 4 }, 0)).toBe("That code doesn't match. 4 tries left.");
    expect(pickupRefusalMessage({ reason: "wrong_code", attempts_left: 1 }, 0)).toBe("That code doesn't match. 1 try left.");
  });
  it("tells the seller how long the lock lasts after five wrong codes", () => {
    const now = Date.parse("2026-12-10T10:00:00Z");
    expect(pickupRefusalMessage({ reason: "locked", locked_until: "2026-12-10T10:15:00Z" }, now)).toBe("Too many wrong codes. Try again in 15 minutes.");
    expect(pickupRefusalMessage({ reason: "locked", locked_until: "2026-12-10T10:00:20Z" }, now)).toBe("Too many wrong codes. Try again in 1 minute.");
  });
});
