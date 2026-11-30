import { describe, it, expect } from "vitest";
import { riskLevel, responseFor, isImpossibleTravel, needsLinkReview, normalizeEmail, normalizePhone } from "@/lib/accountRisk";

describe("account security rules", () => {
  it("four risk levels", () => { expect([riskLevel(10), riskLevel(30), riskLevel(70), riskLevel(90)]).toEqual(["low", "medium", "high", "critical"]); });
  it("never bans automatically", () => { for (const l of ["low", "medium", "high", "critical"] as const) expect(responseFor(l)).not.toMatch(/ban/); });
  it("shared network or device alone is not flagged", () => { expect(needsLinkReview({ sameNetwork: true })).toBe(false); expect(needsLinkReview({ sameDevice: true })).toBe(false); });
  it("same verified phone or payout account is flagged for review", () => { expect(needsLinkReview({ sameVerifiedPhone: true })).toBe(true); expect(needsLinkReview({ samePayoutAccount: true })).toBe(true); expect(needsLinkReview({ sameDevice: true, sameNetwork: true })).toBe(true); });
  it("New York to London in 1 hour is impossible; in 10 hours it isn't", () => {
    const ny = { lat: 40.7, lon: -74, at: "2026-12-01T00:00:00Z" };
    expect(isImpossibleTravel(ny, { lat: 51.5, lon: -0.1, at: "2026-12-01T01:00:00Z" })).toBe(true);
    expect(isImpossibleTravel(ny, { lat: 51.5, lon: -0.1, at: "2026-12-01T10:00:00Z" })).toBe(false);
  });
  it("email changes like plus-tags don't make a new identity", () => { expect(normalizeEmail("Jo.Hn+promo@GoogleMail.com")).toBe("john@gmail.com"); expect(normalizePhone("+1 (555) 010-2000")).toBe("15550102000"); });
});
