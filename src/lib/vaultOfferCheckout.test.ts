import { describe, expect, it } from "vitest";
import { VAULT_PAY_MESSAGES, vaultOfferPayable, vaultOfferShippingCents, vaultOrderAmounts, vaultOrderMatchesOffer, vaultOrderTitle } from "./vaultOfferCheckout";

const now = Date.parse("2026-12-08T21:00:00Z");
const buyer = "22222222-2222-2222-2222-222222222222";
const offer = { id: "o1", owner_id: "11111111-1111-1111-1111-111111111111", buyer_id: buyer, status: "accepted", amount_cents: 6000, payment_due_at: "2026-12-08T21:20:00Z", paid_at: null };

describe("Paying for an accepted Vault offer", () => {
  it("only the buyer pays, only while accepted, unpaid and inside the 30-minute window", () => {
    expect(vaultOfferPayable(offer, buyer, now)).toEqual({ ok: true, agreedCents: 6000 });
    expect(vaultOfferPayable(offer, offer.owner_id, now)).toEqual({ ok: false, message: VAULT_PAY_MESSAGES.notBuyer });
    expect(vaultOfferPayable({ ...offer, status: "countered" }, buyer, now)).toEqual({ ok: false, message: VAULT_PAY_MESSAGES.notAccepted });
    expect(vaultOfferPayable({ ...offer, paid_at: "2026-12-08T21:05:00Z" }, buyer, now)).toEqual({ ok: false, message: VAULT_PAY_MESSAGES.paid });
    expect(vaultOfferPayable({ ...offer, payment_due_at: "2026-12-08T21:00:00Z" }, buyer, now)).toEqual({ ok: false, message: VAULT_PAY_MESSAGES.expired });
    expect(vaultOfferPayable({ ...offer, payment_due_at: null }, buyer, now).ok).toBe(false);
    expect(vaultOfferPayable(null, buyer, now).ok).toBe(false);
  });
  it("the item part of the order is exactly the agreed amount; shipping is added once", () => {
    const a = vaultOrderAmounts(6000, 80);
    expect(a).toEqual({ amount: 60.8, shipping_amount: 0.8 });
    expect(vaultOrderMatchesOffer(a, 6000)).toBe(true);
    expect(vaultOrderMatchesOffer({ amount: 61.8, shipping_amount: 0.8 }, 6000)).toBe(false);
    expect(vaultOrderMatchesOffer({ amount: 59.99, shipping_amount: 0 }, 6000)).toBe(false);
  });
  it("one or two raw cards under $20 ship for $0.80; $20 and over moves to a tracked mailer", () => {
    expect(vaultOfferShippingCents([{ name: "Pikachu", category: "Pokémon" }], 1500)).toBe(80);
    expect(vaultOfferShippingCents([{ name: "Pikachu", category: "Pokémon" }, { name: "Eevee", category: "Pokémon" }], 1900)).toBe(80);
    expect(vaultOfferShippingCents([{ name: "Charizard", category: "Pokémon" }], 6000)).toBeGreaterThan(80);
  });
  it("graded cards and other goods pay a real package price, never the envelope rate", () => {
    expect(vaultOfferShippingCents([{ name: "Charizard PSA 10", category: "Pokémon", graded: true, grader: "PSA" }], 1500)).toBeGreaterThan(80);
    expect(vaultOfferShippingCents([{ name: "Air fryer", category: "Home & Kitchen" }], 1500)).toBeGreaterThan(80);
  });
  it("names a whole-collection order by its item count", () => {
    expect(vaultOrderTitle(["Charizard"])).toBe("Charizard");
    expect(vaultOrderTitle(["A", "B", "C", "D"])).toBe("Vault collection — 4 items (A, B, C, …)");
  });
});
