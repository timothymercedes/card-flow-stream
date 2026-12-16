import { describe, expect, it } from "vitest";
import { PRODUCTION_BACKEND_REF, isolatedDraftBackend, nonSandboxPaymentSettingsPresent, teamTestBackend } from "./teamTestEnvironment";
import { checkoutSessionOwnedBy, mayPersistMarketplacePayment } from "./paymentConfirmation";

const copy = { TEAM_TEST_ENVIRONMENT: "true", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" };

describe("controlled shipping payment-configuration refusal", () => {
  it.each(["STRIPE_SECRET_KEY", "STRIPE_LIVE_API_KEY", "STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET", "PAYMENTS_LIVE_WEBHOOK_SECRET"])("refuses any configured non-sandbox setting %s", key => {
    expect(nonSandboxPaymentSettingsPresent({ [key]: "fixture-only" })).toBe(true);
  });
  it("permits test-only settings and treats empty settings as absent", () => {
    expect(nonSandboxPaymentSettingsPresent({ STRIPE_TEST_SECRET_KEY: "fixture-only", STRIPE_SECRET_KEY: "" })).toBe(false);
  });
});

describe("team test environment switch", () => {
  it("recognizes only the verified testing Cloud alias, without accepting look-alikes", () => {
    expect(teamTestBackend({ ...copy, SUPABASE_URL: "https://c--e00a2396-263e-486b-95d3-5b2a18492b6e-prod.lovable.cloud" })).toBe(true);
    expect(teamTestBackend({ ...copy, SUPABASE_URL: "https://c--other-prod.lovable.cloud" })).toBe(false);
  });
  it("is on only in a separate copy with the exact setting", () => expect(teamTestBackend(copy)).toBe(true));
  it("is off without the setting or with any other value", () => {
    for (const v of [undefined, "", "TRUE", "1", "yes", " true"]) expect(teamTestBackend({ ...copy, TEAM_TEST_ENVIRONMENT: v })).toBe(false);
  });
  it("can never be switched on for the production backend", () =>
    expect(teamTestBackend({ ...copy, SUPABASE_URL: `https://${PRODUCTION_BACKEND_REF}.supabase.co` })).toBe(false));
  it("is off when the backend address is missing or unreadable", () => {
    expect(teamTestBackend({ TEAM_TEST_ENVIRONMENT: "true" })).toBe(false);
    expect(teamTestBackend({ ...copy, SUPABASE_URL: "not a url" })).toBe(false);
  });
  it("is off whenever a real-money Stripe credential exists", () => {
    expect(teamTestBackend({ ...copy, STRIPE_LIVE_API_KEY: "x" })).toBe(false);
    expect(teamTestBackend({ ...copy, PAYMENTS_LIVE_WEBHOOK_SECRET: "x" })).toBe(false);
    expect(teamTestBackend({ ...copy, STRIPE_SECRET_KEY: "sk_live_x" })).toBe(false);
    expect(teamTestBackend({ ...copy, STRIPE_SECRET_KEY: "sk_test_x" })).toBe(true);
  });
  it("is on for a draft's own disposable backend on the sandbox loopback address, whatever credentials are stored", () => {
    for (const url of ["http://127.0.0.1:8001", "http://localhost:8001"]) {
      expect(isolatedDraftBackend({ SUPABASE_URL: url })).toBe(true);
      expect(teamTestBackend({ SUPABASE_URL: url, STRIPE_LIVE_API_KEY: "x", STRIPE_SECRET_KEY: "sk_live_x" })).toBe(true);
    }
  });
  it("never treats the app's backend, another hosted backend or a look-alike address as a draft backend", () => {
    for (const url of [`https://${PRODUCTION_BACKEND_REF}.supabase.co`, "https://abcdefghijklmnopqrst.supabase.co", "https://127.0.0.1.example.com", "https://localhost.example.com", "not a url", undefined])
      expect(isolatedDraftBackend({ SUPABASE_URL: url })).toBe(false);
    expect(teamTestBackend({ SUPABASE_URL: `https://${PRODUCTION_BACKEND_REF}.supabase.co`, TEAM_TEST_ENVIRONMENT: "true" })).toBe(false);
  });
  it("lets test payments settle orders only in the team test copy", () => {
    expect(mayPersistMarketplacePayment("sandbox")).toBe(false);
    expect(mayPersistMarketplacePayment("sandbox", false)).toBe(false);
    expect(mayPersistMarketplacePayment("sandbox", true)).toBe(true);
    expect(mayPersistMarketplacePayment("live", false)).toBe(true);
  });
});

describe("payment confirmation belongs to the buyer who paid", () => {
  const me = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222";
  const mine = { metadata: { userId: me }, customer: { id: "cus_1", metadata: { userId: me } } };
  it("accepts the buyer's own payment, including a brand-new payment account", () => expect(checkoutSessionOwnedBy(mine, me)).toBe(true));
  it("accepts the buyer_id label used by cart checkout", () =>
    expect(checkoutSessionOwnedBy({ metadata: { buyer_id: me }, customer: mine.customer }, me)).toBe(true));
  it("refuses another member's payment", () => expect(checkoutSessionOwnedBy(mine, other)).toBe(false));
  it("refuses when the payment account belongs to someone else", () =>
    expect(checkoutSessionOwnedBy({ metadata: { userId: me }, customer: { id: "cus_2", metadata: { userId: other } } }, me)).toBe(false));
  it("refuses a missing, unexpanded or deleted payment account", () => {
    expect(checkoutSessionOwnedBy({ metadata: { userId: me }, customer: null }, me)).toBe(false);
    expect(checkoutSessionOwnedBy({ metadata: { userId: me }, customer: "cus_1" }, me)).toBe(false);
    expect(checkoutSessionOwnedBy({ metadata: { userId: me }, customer: { id: "cus_1", deleted: true, metadata: { userId: me } } }, me)).toBe(false);
  });
  it("refuses an empty account id", () => expect(checkoutSessionOwnedBy({ metadata: { userId: "" }, customer: { id: "c", metadata: { userId: "" } } }, "")).toBe(false));
});
