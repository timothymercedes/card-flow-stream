import { afterEach, describe, expect, it, vi } from "vitest";
import { PRODUCTION_BACKEND_REF, carrierKey, outboundBlocked, outsideProduction, teamTestOrigin } from "./teamTestEnvironment";
import { trustedCheckoutOrigin, validatePaymentReturnUrl } from "./checkoutReturnOrigin";

const app = { SUPABASE_URL: `https://${PRODUCTION_BACKEND_REF}.supabase.co` };
const copy = { SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", TEAM_TEST_ENVIRONMENT: "true" };
const draft = { SUPABASE_URL: "http://127.0.0.1:8001" };
const published = new Set(["https://pullbidlive.com", "https://www.pullbidlive.com", "https://card-flow-stream.lovable.app"]);
const copyAddress = "https://id-preview--11111111-2222-3333-4444-555555555555.lovable.app";

vi.mock("./suppliers/tokenStore.server", () => ({ createSupabaseTokenStore: async () => { throw new Error("no store in this test"); } }));
afterEach(() => vi.unstubAllEnvs());

describe("texts, push alerts and supplier orders outside the app's own backend", () => {
  it("blocks production outbound actions and real labels at the verified Cloud alias", () => {
    const env = { SUPABASE_URL: "https://c--e00a2396-263e-486b-95d3-5b2a18492b6e-prod.lovable.cloud" };
    expect(outboundBlocked(env)).toBe(true);
    expect(carrierKey({ ...env, SHIPPO_API_KEY: "shippo_live_fixture" })).toBeUndefined();
  });
  it("are blocked in a separate copy and in a draft, with or without the test setting", () => {
    expect(outboundBlocked(copy)).toBe(true);
    expect(outboundBlocked({ SUPABASE_URL: copy.SUPABASE_URL })).toBe(true);
    expect(outboundBlocked(draft)).toBe(true);
  });
  it("are unchanged on the app's own backend and where the backend is unknown", () => {
    expect(outboundBlocked(app)).toBe(false);
    expect(outsideProduction({})).toBe(false);
    expect(outsideProduction({ SUPABASE_URL: "not an address" })).toBe(false);
  });
  it("a text is refused before any request, even with a sending number stored", async () => {
    vi.stubEnv("SUPABASE_URL", copy.SUPABASE_URL); vi.stubEnv("LOVABLE_API_KEY", "x"); vi.stubEnv("TWILIO_API_KEY", "x"); vi.stubEnv("TWILIO_FROM_NUMBER", "+15550100000");
    const spy = vi.spyOn(globalThis, "fetch");
    const { sendSms } = await import("@/server/sms.server");
    expect(await sendSms("+15550100001", "hello")).toEqual({ sent: false, reason: "test_environment_blocked" });
    expect(spy).not.toHaveBeenCalled(); spy.mockRestore();
  });
  it("a phone alert is refused before any request, even with the sending account stored", async () => {
    vi.stubEnv("SUPABASE_URL", copy.SUPABASE_URL); vi.stubEnv("FCM_SERVICE_ACCOUNT", "{}");
    const spy = vi.spyOn(globalThis, "fetch");
    const { sendNativePush } = await import("@/server/fcm.server");
    const out = await sendNativePush(["device-token"], { title: "t", body: "b" } as never);
    expect(out.sent).toBe(0); expect(out.results[0]?.reason).toBe("test_environment_blocked");
    expect(spy).not.toHaveBeenCalled(); spy.mockRestore();
  });
  it("no customer email leaves through an unbranded sender", async () => {
    const { readFileSync, existsSync } = await import("node:fs");
    expect(existsSync("src/server/email.server.ts")).toBe(false);
    for (const f of ["src/lib/push.functions.ts", "src/lib/shippo.functions.ts", "src/routes/api/public/hooks/show-reminders.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/resend|sendEmail\(/i); expect(src).toContain("sendTemplateEmail(");
    }
    for (const f of ["src/lib/email-templates/send-email.ts", "src/routes/lovable/email/auth/webhook.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain('const SITE_NAME = "PullBid Live"'); expect(src).toContain("noreply@${FROM_DOMAIN}"); expect(src).toContain('const FROM_DOMAIN = "pullbidlive.com"');
    }
  });
  it("a supplier order stays off even when ordering is switched on", async () => {
    vi.stubEnv("SUPABASE_URL", copy.SUPABASE_URL); vi.stubEnv("CJ_API_KEY", "x"); vi.stubEnv("CJ_ORDERS_ENABLED", "true"); vi.stubEnv("CJ_MODE", "live");
    const { createCJAdapterFromEnv } = await import("./suppliers/cjAdapter.server");
    const adapter = await createCJAdapterFromEnv();
    await expect(adapter.createOrder({ orderNumber: "PB-1", products: [{ vid: "v", quantity: 1 }] } as never)).rejects.toMatchObject({ code: "blocked" });
  });
});

describe("carrier key outside the app's own backend", () => {
  it("accepts a carrier test key only", () => {
    expect(carrierKey({ ...copy, SHIPPO_API_KEY: "shippo_test_abc" })).toBe("shippo_test_abc");
    expect(carrierKey({ ...copy, SHIPPO_API_KEY: "shippo_live_abc" })).toBeUndefined();
    expect(carrierKey({ ...draft, SHIPPO_API_KEY: "shippo_live_abc" })).toBeUndefined();
  });
  it("is unchanged on the app's own backend", () => expect(carrierKey({ ...app, SHIPPO_API_KEY: "shippo_live_abc" })).toBe("shippo_live_abc"));
});

describe("where a team test copy returns shoppers after a test payment", () => {
  const set = { ...copy, TEAM_TEST_PUBLIC_ORIGIN: copyAddress };
  it("is the copy's own address", () => expect(teamTestOrigin(set, published)).toBe(copyAddress));
  it("uses the accessible preview for a stored external webhook origin without changing that setting", () => {
    const env = { ...copy, TEAM_TEST_PUBLIC_ORIGIN: "https://project--11111111-2222-3333-4444-555555555555-dev.lovable.app" };
    expect(teamTestOrigin(env, published)).toBe(copyAddress);
    expect(env.TEAM_TEST_PUBLIC_ORIGIN).toBe("https://project--11111111-2222-3333-4444-555555555555-dev.lovable.app");
  });
  it("canonicalizes onboarding, refresh and sandbox checkout returns in the isolated copy only", () => {
    vi.stubEnv("SUPABASE_URL", copy.SUPABASE_URL); vi.stubEnv("TEAM_TEST_ENVIRONMENT", "true");
    vi.stubEnv("TEAM_TEST_PUBLIC_ORIGIN", "https://project--11111111-2222-3333-4444-555555555555-dev.lovable.app");
    for (const k of ["STRIPE_LIVE_API_KEY", "PAYMENTS_LIVE_WEBHOOK_SECRET", "STRIPE_SECRET_KEY"]) vi.stubEnv(k, "");
    expect(validatePaymentReturnUrl("http://localhost:8080/payouts?from=stripe", undefined, false, true)).toBe(`${copyAddress}/payouts?from=stripe`);
    expect(validatePaymentReturnUrl("http://localhost:8080/payouts", undefined, false, true)).toBe(`${copyAddress}/payouts`);
    expect(validatePaymentReturnUrl("https://project--11111111-2222-3333-4444-555555555555-dev.lovable.app/payouts?from=stripe", undefined, false, true)).toBe(`${copyAddress}/payouts?from=stripe`);
    expect(validatePaymentReturnUrl("http://localhost:8080/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}", undefined)).toBe(`${copyAddress}/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}`);
    expect(() => validatePaymentReturnUrl("https://evil.example/payouts", undefined, false, true)).toThrow();
    expect(() => validatePaymentReturnUrl("https://pullbidlive.com/checkout/return?test=false", undefined)).toThrow();
  });
  it("is ignored on the app's own backend, without the test setting, or with a real-money key stored", () => {
    expect(teamTestOrigin({ ...set, ...app }, published)).toBeNull();
    expect(teamTestOrigin({ ...set, TEAM_TEST_ENVIRONMENT: "yes" }, published)).toBeNull();
    expect(teamTestOrigin({ ...set, STRIPE_LIVE_API_KEY: "x" }, published)).toBeNull();
  });
  it("refuses the published site, other domains, paths and plain http", () => {
    for (const v of ["https://pullbidlive.com", "https://card-flow-stream.lovable.app", "https://evil.example.com", "https://a.lovable.app.evil.com", `${copyAddress}/x`, "http://copy.lovable.app", "https://user:pw@copy.lovable.app"])
      expect(teamTestOrigin({ ...set, TEAM_TEST_PUBLIC_ORIGIN: v }, published)).toBeNull();
  });
  it("sends checkout returns to the copy there, and to the published site everywhere else", () => {
    vi.stubEnv("SUPABASE_URL", app.SUPABASE_URL); vi.stubEnv("TEAM_TEST_ENVIRONMENT", "true"); vi.stubEnv("TEAM_TEST_PUBLIC_ORIGIN", copyAddress);
    for (const k of ["STRIPE_LIVE_API_KEY", "PAYMENTS_LIVE_WEBHOOK_SECRET", "STRIPE_SECRET_KEY"]) vi.stubEnv(k, "");
    expect(trustedCheckoutOrigin(undefined)).toBe("https://pullbidlive.com");
    expect(() => validatePaymentReturnUrl(`${copyAddress}/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}`, undefined)).toThrow();
    vi.stubEnv("SUPABASE_URL", copy.SUPABASE_URL);
    expect(trustedCheckoutOrigin(undefined)).toBe(copyAddress);
    expect(validatePaymentReturnUrl(`${copyAddress}/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}`, undefined)).toBe(`${copyAddress}/checkout/return?test=true&session_id={CHECKOUT_SESSION_ID}`);
    expect(() => validatePaymentReturnUrl(`${copyAddress}/checkout/return?test=false&session_id={CHECKOUT_SESSION_ID}`, undefined)).toThrow();
  });
});
