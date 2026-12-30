import { describe, expect, it } from "vitest";
import { assessSignInRisk, investigationEvent, type SignInRiskFacts } from "./signInRisk";

const calm: SignInRiskFacts = { verdict: "known", newCountry: false, impossibleTravel: false, concurrentDistanceKm: null, concurrentAlsoUnfamiliar: false,
  recentPurchases: 0, paymentRiskSignals: 0, openFraudFlags: 0, recentAccountChanges: 0, deliveredOrders: 0 };
const risk = (over: Partial<SignInRiskFacts>) => assessSignInRisk({ ...calm, ...over });

describe("risk-based sign-in assessment", () => {
  it("never investigates normal use: a new device, travel, a second device or purchases alone", () => {
    expect(risk({ verdict: "unfamiliar" }).investigate).toBe(false);
    expect(risk({ verdict: "recognised" }).investigate).toBe(false);
    expect(risk({ newCountry: true }).investigate).toBe(false); // a known device abroad is travel
    expect(risk({ concurrentDistanceKm: 4000 }).investigate).toBe(false); // phone on mobile data and laptop at home
    expect(risk({ recentPurchases: 6 }).investigate).toBe(false);
    expect(risk({ impossibleTravel: true }).investigate).toBe(false); // a known device behind a changing network
    expect(risk({ verdict: "unfamiliar", concurrentDistanceKm: 50 }).investigate).toBe(false); // two devices in one area
  });
  it("investigates only when signals combine", () => {
    const abroad = risk({ verdict: "unfamiliar", newCountry: true });
    expect(abroad).toMatchObject({ investigate: true, level: "medium", advice: "ask_member_to_verify" });
    expect(investigationEvent(abroad)).toBe("new_device_new_country");
  });
  it("asks for verification when the account buys from two distant unfamiliar devices at once, and a fraud investigation when travel is impossible too", () => {
    const twoCities = risk({ verdict: "unfamiliar", concurrentDistanceKm: 1200, concurrentAlsoUnfamiliar: true, recentPurchases: 2 });
    expect(twoCities).toMatchObject({ investigate: true, score: 60, level: "medium", advice: "ask_member_to_verify" });
    expect(twoCities.reasons).toEqual(["unfamiliar_device", "concurrent_distant_sessions", "purchases_during_risk"]);
    const worse = risk({ verdict: "unfamiliar", concurrentDistanceKm: 1200, concurrentAlsoUnfamiliar: true, recentPurchases: 2, impossibleTravel: true });
    expect(worse).toMatchObject({ investigate: true, level: "critical", advice: "fraud_investigation" });
    expect(investigationEvent(worse)).toBe("impossible_travel");
  });
  it("lets an established delivery history lower the score", () => {
    expect(risk({ verdict: "unfamiliar", newCountry: true, deliveredOrders: 12 })).toMatchObject({ score: 25, investigate: false });
  });
  it("counts payment problems and fraud flags beside an unfamiliar device", () => {
    expect(risk({ verdict: "unfamiliar", paymentRiskSignals: 2, openFraudFlags: 1 })).toMatchObject({ score: 45, investigate: true });
  });
});
