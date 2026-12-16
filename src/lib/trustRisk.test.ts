import { describe, it, expect } from "vitest";
import { riskScore, riskTier, automaticAction, decayedWeight, classifySearch } from "./trustRisk";

const now = Date.parse("2026-11-30T00:00:00Z");
const day = (d: number) => new Date(now - d * 86_400_000).toISOString();

describe("trust risk scoring", () => {
  it("classifies low under 30, medium 30-69, high 70+", () => {
    expect(riskTier(29)).toBe("low");
    expect(riskTier(30)).toBe("medium");
    expect(riskTier(69)).toBe("medium");
    expect(riskTier(70)).toBe("high");
  });
  it("a clean new account scores 0 (unusual but innocent is not penalized)", () => {
    expect(riskScore({ signals: [], accountAgeDays: 0, now }).score).toBe(0);
  });
  it("caps at 100", () => {
    const signals = Array.from({ length: 10 }, () => ({ kind: "fraud_flag_high", weight: 30, at: day(0) }));
    expect(riskScore({ signals, now }).score).toBe(100);
  });
  it("old signals fade so users recover", () => {
    expect(decayedWeight(30, day(45), now)).toBeCloseTo(15, 5);
    expect(decayedWeight(30, day(400), now)).toBe(0);
  });
  it("verification and deliveries lower risk", () => {
    const signals = [{ kind: "dispute_against", weight: 40, at: day(0) }];
    expect(riskScore({ signals, now }).score).toBe(40);
    expect(riskScore({ signals, verified: true, phoneVerified: true, deliveredOrders: 25, now }).score).toBe(10);
  });
  it("automation never bans: at most a temporary hold", () => {
    expect(automaticAction(100)).toBe("temporary_hold");
    expect(automaticAction(75)).toBe("review");
    expect(automaticAction(50)).toBe("none");
  });
  it("search understands order numbers, dates, ids and usernames", () => {
    expect(classifySearch("PB-1234").kind).toBe("order");
    expect(classifySearch("4821").kind).toBe("order");
    expect(classifySearch("2026-11-30").kind).toBe("date");
    expect(classifySearch("@SampleUser")).toEqual({ kind: "username", value: "SampleUser" });
    expect(classifySearch("95ec39b9-a2f9-4281-90d8-78e89ec3d646").kind).toBe("id");
  });
});
