import { describe, expect, it } from "vitest";
import { offerAmountCheck, vaultCounterCheck, vaultOfferActions, vaultOfferAnswered, vaultOfferCreated, vaultOfferState, VAULT_OFFER_HOURS } from "./vaultOffers";

describe("Vault offers", () => {
  it("offers last 1, 2, 6, 12 or 24 hours only", () => { expect([...VAULT_OFFER_HOURS]).toEqual([1, 2, 6, 12, 24]); });
  it("accepts only a plain positive amount", () => {
    expect(offerAmountCheck("45")).toEqual({ ok: true, cents: 4500 });
    for (const bad of ["0", "0.00", "-1", "abc", "4.555", ""]) expect(offerAmountCheck(bad).ok).toBe(false);
  });
  it("the owner's counter must be above the offer; the buyer's answer must sit between the two", () => {
    expect(vaultCounterCheck("owner", 5000, null, "50.00").ok).toBe(false);
    expect(vaultCounterCheck("owner", 5000, null, "80.00")).toEqual({ ok: true, cents: 8000 });
    expect(vaultCounterCheck("buyer", 5000, 8000, "50.00").ok).toBe(false);
    expect(vaultCounterCheck("buyer", 5000, 8000, "80.00").ok).toBe(false);
    expect(vaultCounterCheck("buyer", 5000, 8000, "65.00")).toEqual({ ok: true, cents: 6500 });
  });
  it("members accept or counter only on their own turn, and can always walk away", () => {
    expect(vaultOfferActions({ role: "owner", state: "open", myTurn: true, counterCents: null })).toEqual({ accept: true, counter: true, decline: true, withdraw: false });
    expect(vaultOfferActions({ role: "owner", state: "open", myTurn: false, counterCents: 8000 })).toEqual({ accept: false, counter: false, decline: true, withdraw: false });
    expect(vaultOfferActions({ role: "buyer", state: "open", myTurn: false, counterCents: null })).toEqual({ accept: false, counter: false, decline: false, withdraw: true });
    expect(vaultOfferActions({ role: "buyer", state: "open", myTurn: true, counterCents: 8000 })).toEqual({ accept: true, counter: true, decline: false, withdraw: true });
    expect(vaultOfferActions({ role: "buyer", state: "accepted", myTurn: false, counterCents: null })).toEqual({ accept: false, counter: false, decline: false, withdraw: false });
  });
  it("an accepted offer is not paid until payment is recorded", () => {
    expect(vaultOfferState({ status: "accepted" }, 0)).toBe("accepted");
    expect(vaultOfferState({ status: "accepted", paid_at: "2026-12-08T00:00:00Z" }, 0)).toBe("paid");
    expect(vaultOfferState({ status: "countered", expires_at: "2026-12-08T00:00:00Z" }, Date.parse("2026-12-08T00:00:01Z"))).toBe("expired");
  });
  it("only the database's yes counts, and changed items hold nothing", () => {
    expect(vaultOfferCreated({ ok: "yes" }).ok).toBe(false);
    expect(vaultOfferCreated({ ok: false, reason: "use_listing" }).message).toMatch(/listing/);
    const r = vaultOfferAnswered({ ok: false, reason: "items_changed", unavailable: ["Charizard"] }, "accept", "owner");
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Charizard/);
    expect(r.message).toMatch(/nobody was charged/);
    expect(vaultOfferAnswered({ ok: true }, "accept", "buyer").message).toMatch(/30 minutes/);
  });
});
