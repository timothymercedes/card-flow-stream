import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { assertTestObject, identityProblem, isOwnLivePublishableKey, isOwnTestPublishableKey, isProductionBackend, isTestSecretKey, paymentModeFor, PLATFORM_ACCOUNT_ID } from "./paymentMode";

describe("payment account selection", () => {
  it("is test in every development build, whatever the address", () => {
    for (const h of [null, "", "pullbidlive.com", "localhost"]) expect(paymentModeFor(true, h)).toBe("test");
  });
  it("is live only on the published addresses", () => {
    for (const h of ["pullbidlive.com", "www.pullbidlive.com", "card-flow-stream.lovable.app"]) expect(paymentModeFor(false, h)).toBe("live");
    for (const h of ["id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app", "project--c81c8301-d89c-4830-8ab7-06f678968bc1-dev.lovable.app", "evil-pullbidlive.com", "pullbidlive.com.example.org", "localhost"]) expect(paymentModeFor(false, h)).toBe("test");
  });
  it("refuses when a built app cannot read its own address, instead of choosing real payments", () => {
    expect(() => paymentModeFor(false, null)).toThrow(/could not be determined/);
    expect(() => paymentModeFor(false, "")).toThrow(/could not be determined/);
  });
  it("accepts only test secret keys for test mode", () => {
    expect(isTestSecretKey("sk_test_abc")).toBe(true); expect(isTestSecretKey("rk_test_abc")).toBe(true);
    for (const k of [undefined, null, "", "sk_live_abc", "rk_live_abc", "pk_test_abc", " sk_test_abc", "sk_test_"]) expect(isTestSecretKey(k)).toBe(false);
  });
  it("accepts only the Owner's own account for browser keys, in the matching mode", () => {
    expect(isOwnTestPublishableKey("pk_test_51TTpKjEFKvOVcKUhabc")).toBe(true);
    expect(isOwnTestPublishableKey("pk_test_51TTHMDCqPFhfPudTabc")).toBe(false);
    expect(isOwnTestPublishableKey("pk_live_51TTpKjEFKvOVcKUhabc")).toBe(false);
    expect(isOwnLivePublishableKey("pk_live_51TTpKjEFKvOVcKUhabc")).toBe(true);
    expect(isOwnLivePublishableKey("pk_test_51TTpKjEFKvOVcKUhabc")).toBe(false);
  });
  it("confirms the account before anything else", () => {
    expect(identityProblem(200, { id: PLATFORM_ACCOUNT_ID })).toBeNull();
    expect(identityProblem(200, { id: "acct_1TTHMDCqPFhfPudT" })).toMatch(/different account/);
    expect(identityProblem(401, { error: {} })).toMatch(/could not be confirmed/);
    expect(identityProblem(200, null)).toMatch(/could not be confirmed/);
  });
  it("treats anything but an explicit test record as not a test record", () => {
    expect(() => assertTestObject({ livemode: false })).not.toThrow();
    for (const o of [{ livemode: true }, {}, { livemode: null }, null, undefined]) expect(() => assertTestObject(o)).toThrow();
  });
  it("recognizes the app's real records", () => {
    expect(isProductionBackend("https://yklpitgmqyclscnsswte.supabase.co")).toBe(true);
    for (const u of [undefined, "", "http://127.0.0.1:8001", "https://abcdefghijklmnop.supabase.co", "not a url"]) expect(isProductionBackend(u)).toBe(false);
  });
});

describe("no payment path reads a real credential outside the shared selection", () => {
  it("keeps the real secret key name inside paymentClients.server.ts only", async () => {
    const { globSync } = await import("node:fs");
    const all = globSync("src/**/*.{ts,tsx}").filter((f) => !/\.test\.tsx?$/.test(f) && !f.includes("integrations/supabase/types"));
    expect(all.length).toBeGreaterThan(500);
    const offenders = all.filter((f) => /STRIPE_SECRET_KEY|STRIPE_LIVE_API_KEY/.test(readFileSync(f, "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")))
      .filter((f) => !["src/lib/paymentClients.server.ts", "src/lib/teamTestEnvironment.ts"].includes(f));
    expect(offenders).toEqual([]);
  });
  it("never builds a payment client outside paymentClients.server.ts", async () => {
    const { globSync } = await import("node:fs");
    const offenders = globSync("src/**/*.{ts,tsx}").filter((f) => !/\.test\.tsx?$/.test(f) && f !== "src/lib/paymentClients.server.ts").filter((f) => /new Stripe\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("relies on a request store the installed framework still publishes", () => {
    const src = readFileSync("node_modules/@tanstack/start-server-core/dist/esm/request-response.js", "utf8");
    expect(src).toContain('Symbol.for("tanstack-start:event-storage")');
    expect(src).toMatch(/eventStorage\.run\(\{ h3Event \}/);
    expect(src).toMatch(/return getH3Event\(\)\.req;/);
    expect(readFileSync("src/lib/paymentClients.server.ts", "utf8")).toContain('REQUEST_STORE_KEY = "tanstack-start:event-storage"');
  });
});
