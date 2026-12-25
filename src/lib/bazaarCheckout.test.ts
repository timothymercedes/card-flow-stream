import { describe, expect, it, vi } from "vitest";
import { isKnownSentence } from "./knownSentences";
import { ITEM_PRICE_STALE, ITEM_SHORT, ITEM_WITHDRAWN, ITEM_WITHDRAWN_REMOVED, PAYMENT_NOT_STARTED, shippingAddressProblems, checkoutExpiry, createSessionWithRetry, isDefinitiveStripeRejection, normalizeCheckoutLines, removeOrderedFromCart, sessionTimingProblem, validateShippingAddress, verifiedTaxFromCalculation, STRIPE_MIN_SESSION_SECONDS } from "./bazaarCheckout";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const addr = { name: "Pat Buyer", line1: "1 Market St", city: "San Francisco", state: "ca", postalCode: "94105", country: "US" as const };

describe("Buy Now vs cart lines", () => {
  it("Buy Now accepts exactly one selected option", () => {
    expect(normalizeCheckoutLines("buy_now", [{ variantId: A, quantity: 2 }])).toEqual([{ variantId: A, quantity: 2 }]);
    expect(() => normalizeCheckoutLines("buy_now", [{ variantId: A, quantity: 1 }, { variantId: B, quantity: 1 }])).toThrow();
  });
  it("cart supports several products and combines repeated options", () => {
    expect(normalizeCheckoutLines("cart", [{ variantId: A, quantity: 1 }, { variantId: B, quantity: 3 }, { variantId: A, quantity: 2 }])).toEqual([{ variantId: A, quantity: 3 }, { variantId: B, quantity: 3 }]);
  });
  it("rejects empty checkouts and bad quantities", () => {
    expect(() => normalizeCheckoutLines("cart", [])).toThrow();
    expect(() => normalizeCheckoutLines("cart", [{ variantId: A, quantity: 0 }])).toThrow();
    expect(() => normalizeCheckoutLines("cart", [{ variantId: A, quantity: 51 }])).toThrow();
  });
});

describe("checkout expiration", () => {
  it("is a whole-second epoch more than 30 minutes away, shared by Stripe and the hold", () => {
    const now = Date.UTC(2026, 10, 15, 13, 0, 0, 789);
    const e = checkoutExpiry(now);
    expect(Number.isInteger(e.epoch)).toBe(true);
    expect(e.iso.endsWith(".000Z")).toBe(true);
    expect(new Date(e.iso).getTime() / 1000).toBe(e.epoch);
    expect(e.epoch - Math.floor(now / 1000)).toBeGreaterThan(STRIPE_MIN_SESSION_SECONDS);
  });
  it("accepts a session that kept our expiry and meets Stripe's 30-minute minimum", () => {
    expect(sessionTimingProblem({ created: 1000, expires_at: 1000 + 1980 }, 2980)).toBeNull();
  });
  it("rejects a changed expiry or one under 30 minutes after creation (boundary)", () => {
    expect(sessionTimingProblem({ created: 1000, expires_at: 2999 }, 2980)).toBe("expiry_mismatch");
    expect(sessionTimingProblem({ created: 1181, expires_at: 2980 }, 2980)).toBe("below_stripe_minimum"); // 1799s
    expect(sessionTimingProblem({ created: 1180, expires_at: 2980 }, 2980)).toBeNull(); // exactly 1800s
  });
});

describe("Stripe timeout / retry", () => {
  it("retries with the same request after a timeout and returns the one session", async () => {
    const create = vi.fn().mockRejectedValueOnce({ type: "StripeConnectionError" }).mockResolvedValueOnce({ id: "cs_1" });
    const r = await createSessionWithRetry(create);
    expect(r).toEqual({ outcome: "created", session: { id: "cs_1" } });
    expect(create).toHaveBeenCalledTimes(2);
  });
  it("reports 'unknown' (keep the hold) when every attempt times out", async () => {
    const r = await createSessionWithRetry(() => Promise.reject({ type: "StripeConnectionError" }));
    expect(r.outcome).toBe("unknown");
  });
  it("reports 'rejected' (safe to release) only for definitive 4xx errors", async () => {
    expect((await createSessionWithRetry(() => Promise.reject({ type: "StripeInvalidRequestError", statusCode: 400 }))).outcome).toBe("rejected");
    expect(isDefinitiveStripeRejection({ statusCode: 409 })).toBe(false);
    expect(isDefinitiveStripeRejection({ statusCode: 429 })).toBe(false);
    expect(isDefinitiveStripeRejection({ type: "StripeAPIError", statusCode: 500 })).toBe(false);
  });
});

describe("tax verification", () => {
  it("records provider reference, jurisdiction, rate and tax", () => {
    const t = verifiedTaxFromCalculation({ id: "taxcalc_1", tax_amount_exclusive: 863, tax_breakdown: [{}] }, 10000, validateShippingAddress(addr));
    expect(t).toMatchObject({ taxCents: 863, rateBps: 863, jurisdiction: "US-CA-94105", reference: "stripe_tax:taxcalc_1", provider: "stripe_tax" });
  });
  it("blocks checkout when tax is unresolved", () => {
    const a = validateShippingAddress(addr);
    expect(() => verifiedTaxFromCalculation(null, 1000, a)).toThrow(/paused/);
    expect(() => verifiedTaxFromCalculation({ id: "taxcalc_1", tax_amount_exclusive: null, tax_breakdown: [{}] }, 1000, a)).toThrow(/paused/);
    expect(() => verifiedTaxFromCalculation({ id: "taxcalc_1", tax_amount_exclusive: 0, tax_breakdown: [] }, 1000, a)).toThrow(/paused/);
  });
  it("accepts US addresses only and requires a state and ZIP", () => {
    expect(() => validateShippingAddress({ ...addr, country: "CA" as never })).toThrow();
    expect(() => validateShippingAddress({ ...addr, state: "" })).toThrow();
    expect(() => validateShippingAddress({ ...addr, postalCode: "9410" })).toThrow();
  });
});

describe("the buyer is told which address box to fix", () => {
  it("a phone number typed in the ZIP box is named as a ZIP problem, not a general failure", () => {
    const typed = { ...addr, state: "NY", postalCode: "7162912416" };
    expect(shippingAddressProblems(typed)).toEqual([{ field: "postalCode", message: "Enter a 5-digit ZIP code, for example 14202." }]);
    expect(() => validateShippingAddress(typed)).toThrow("Enter a 5-digit ZIP code, for example 14202.");
  });
  it("names every box that is wrong, in form order", () => {
    expect(shippingAddressProblems({ name: " ", line1: "", city: "", state: "New York", postalCode: "1420", country: "US" }).map((p) => p.field)).toEqual(["name", "line1", "city", "state", "postalCode"]);
  });
  it("a full state name is refused instead of being cut to its first two letters", () => {
    expect(() => validateShippingAddress({ ...addr, state: "New York" })).toThrow("Enter the 2-letter state code, for example NY.");
  });
  it("a complete address has nothing to fix, with or without the ZIP+4", () => {
    expect(shippingAddressProblems(addr)).toEqual([]);
    expect(shippingAddressProblems({ ...addr, postalCode: "14202-1234" })).toEqual([]);
  });
  it("every sentence a buyer can be shown at checkout has wording in every language", () => {
    for (const s of [...shippingAddressProblems({ name: "", line1: "", city: "", state: "", postalCode: "", country: "CA" as never }).map((p) => p.message), ITEM_WITHDRAWN, ITEM_WITHDRAWN_REMOVED, ITEM_SHORT, ITEM_PRICE_STALE, PAYMENT_NOT_STARTED, "Fix the highlighted boxes to continue."]) expect(isKnownSentence(s), s).toBe(true);
  });
});

describe("cart after a paid cart order", () => {
  it("removes only the ordered quantities and keeps everything else", () => {
    const cart = [{ productId: A, variantId: A, quantity: 3, seenPrice: 500 }, { productId: B, variantId: B, quantity: 1, seenPrice: 900 }];
    expect(removeOrderedFromCart(cart, [{ variantId: A, quantity: 2 }])).toEqual([{ productId: A, variantId: A, quantity: 1, seenPrice: 500 }, cart[1]]);
    expect(removeOrderedFromCart(cart, [{ variantId: B, quantity: 1 }])).toEqual([cart[0]]);
  });
});
