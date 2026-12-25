import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { checkoutEnvironmentFor, environmentProblem, LIVE_ONLY_MESSAGE, TEST_NOT_ON_LIVE_SITE_MESSAGE } from "@/lib/paymentMode";
import { REQUEST_STORE_KEY, assertCheckoutEnvironment, checkoutStripes, createStripeClient, getTestStripe, onLiveSite, verifyManagedStripeEvent } from "@/lib/paymentClients.server";
import { browserKey } from "@/lib/paymentBrowserKey.server";

/** Owner rule, Dec 24 2026: the published site takes real payments only and never falls back to test payments. */
const at = (host: string) => {
  vi.stubEnv("DEV", false);
  (globalThis as Record<symbol, unknown>)[Symbol.for(REQUEST_STORE_KEY)] = { getStore: () => ({ h3Event: { req: { url: `https://${host}/cart` } } }) };
};
afterEach(() => { vi.unstubAllEnvs(); delete (globalThis as Record<symbol, unknown>)[Symbol.for(REQUEST_STORE_KEY)]; });
const LIVE = ["pullbidlive.com", "www.pullbidlive.com", "card-flow-stream.lovable.app"];
const PRIVATE = ["id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app", "project--c81c8301-d89c-4830-8ab7-06f678968bc1-dev.lovable.app"];

describe("one payment environment per address", () => {
  it("the live site uses real payments and every other address test payments", () => {
    expect(checkoutEnvironmentFor("live")).toBe("live");
    expect(checkoutEnvironmentFor("test")).toBe("sandbox");
    expect(environmentProblem("live", "live")).toBeNull();
    expect(environmentProblem("test", "sandbox")).toBeNull();
    expect(environmentProblem("live", "sandbox")).toBe(TEST_NOT_ON_LIVE_SITE_MESSAGE);
    expect(environmentProblem("test", "live")).toBe(LIVE_ONLY_MESSAGE);
  });

  it("the live site refuses a test checkout, a test payment client, a test browser key and a test notice", async () => {
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_abc");
    vi.stubEnv("STRIPE_TEST_PUBLISHABLE_KEY", "pk_test_51TTpKjEFKvOVcKUhabc");
    vi.stubEnv("PAYMENTS_SANDBOX_WEBHOOK_SECRET", "whsec_test");
    for (const host of LIVE) {
      at(host);
      expect(onLiveSite()).toBe(true);
      expect(() => assertCheckoutEnvironment("sandbox")).toThrow(TEST_NOT_ON_LIVE_SITE_MESSAGE);
      expect(() => assertCheckoutEnvironment("live")).not.toThrow();
      expect(() => createStripeClient("sandbox")).toThrow(TEST_NOT_ON_LIVE_SITE_MESSAGE);
      expect(() => getTestStripe()).toThrow(TEST_NOT_ON_LIVE_SITE_MESSAGE);
      expect(browserKey("sandbox")).toEqual({ error: TEST_NOT_ON_LIVE_SITE_MESSAGE });
      await expect(verifyManagedStripeEvent(new Request(`https://${host}/x`, { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=a" } }), "sandbox")).rejects.toThrow(TEST_NOT_ON_LIVE_SITE_MESSAGE);
    }
  });

  it("the live site looks for an open checkout only in the real payment account", () => {
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_abc"); vi.stubEnv("STRIPE_LIVE_API_KEY", "");
    at("pullbidlive.com");
    expect(checkoutStripes()).toHaveLength(0); // no real key here, and never the test account
    vi.stubEnv("STRIPE_LIVE_API_KEY", "conn_live"); vi.stubEnv("LOVABLE_API_KEY", "lov");
    expect(checkoutStripes()).toHaveLength(1);
  });

  it("the private test addresses still take test payments and never real ones", () => {
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_abc");
    vi.stubEnv("STRIPE_TEST_PUBLISHABLE_KEY", "pk_test_51TTpKjEFKvOVcKUhabc");
    for (const host of PRIVATE) {
      at(host);
      expect(onLiveSite()).toBe(false);
      expect(() => assertCheckoutEnvironment("sandbox")).not.toThrow();
      expect(() => assertCheckoutEnvironment("live")).toThrow(LIVE_ONLY_MESSAGE);
      expect(() => createStripeClient("live")).toThrow(LIVE_ONLY_MESSAGE);
      expect(() => createStripeClient("sandbox")).not.toThrow();
      expect(browserKey("sandbox")).toEqual({ publishableKey: "pk_test_51TTpKjEFKvOVcKUhabc" });
      expect(checkoutStripes()).toHaveLength(1);
    }
  });

  it("every checkout entry point that takes an environment checks it against the address", () => {
    for (const [file, needle] of [
      ["src/lib/stripe-connect.functions.ts", "assertCheckoutEnvironment(data.environment)"],
      ["src/lib/cartQuote.functions.ts", "assertCheckoutEnvironment(data.environment)"],
      ["src/lib/buyerDelivery.functions.ts", "assertCheckoutEnvironment("],
      ["src/lib/bazaarCheckout.functions.ts", "bazaarCheckoutStatus()"],
      ["src/lib/listingBoosts.functions.ts", "onLiveSite()"],
      ["src/lib/checkoutConfirmation.functions.ts", "onLiveSite()"],
    ] as const) expect(readFileSync(file, "utf8")).toContain(needle);
  });

  it("no page loads a test payment form before the server says the address is a test address", () => {
    for (const file of ["src/routes/bazaar.checkout.tsx", "src/routes/pickup_.checkout.$listingId.tsx", "src/routes/admin.checkout-test.tsx", "src/components/StripeCheckout.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/useCheckoutEnvironment|useBazaarCheckoutStatus|getPickupCheckoutStatus/);
      expect(source).not.toMatch(/^const stripePromise = .*sandbox/m);
      expect(source).not.toContain('?? "sandbox"');
    }
  });
});
