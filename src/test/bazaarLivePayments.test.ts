import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Owner rule, Dec 24 2026: PB Bazaar takes real payments on the published site only, and only once the Owner has
 * opened them; every other address takes test payments only. Nothing falls back from one to the other, and a test
 * payment can never touch a real order.
 */
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: (...a: unknown[]) => db.rpc(...a), from: (...a: unknown[]) => db.from(...a) } }));

import { BAZAAR_REFUND_WRONG_ADDRESS, bazaarCheckoutGate, bazaarNoticeApplies, zeroTaxReasons } from "@/lib/bazaarCheckout";
import { REQUEST_STORE_KEY } from "@/lib/paymentClients.server";
import { bazaarCheckoutStatus, bazaarLiveReleased } from "@/lib/bazaarRelease.server";
import { refundBazaarOrder } from "@/lib/bazaarAfterSale.server";
import { handleBazaarStripeEvent } from "@/lib/bazaarCheckout.server";

const at = (host: string) => {
  vi.stubEnv("DEV", false);
  (globalThis as Record<symbol, unknown>)[Symbol.for(REQUEST_STORE_KEY)] = { getStore: () => ({ h3Event: { req: { url: `https://${host}/bazaar/checkout` } } }) };
};
const LIVE = "pullbidlive.com";
const PREVIEW = "id-preview--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app";
const orderLookup = (environment: string | null) => db.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: environment ? { environment } : null }) }) }) }));
beforeEach(() => { db.rpc.mockReset(); db.from.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); delete (globalThis as Record<symbol, unknown>)[Symbol.for(REQUEST_STORE_KEY)]; });

describe("which payments a PB Bazaar checkout takes", () => {
  it("private addresses take test payments only, whatever the Owner's switch says", () => {
    expect(bazaarCheckoutGate("test", false)).toEqual({ environment: "sandbox", open: true });
    expect(bazaarCheckoutGate("test", true)).toEqual({ environment: "sandbox", open: true });
  });
  it("the published site takes real payments only, and only while the Owner has them open", () => {
    expect(bazaarCheckoutGate("live", false)).toEqual({ environment: "live", open: false });
    expect(bazaarCheckoutGate("live", true)).toEqual({ environment: "live", open: true });
    // Anything but a clear yes keeps it closed; it never becomes a test checkout.
    expect(bazaarCheckoutGate("live", "true" as unknown as boolean)).toEqual({ environment: "live", open: false });
  });

  it("only the database's clear yes opens real payments on the published site", async () => {
    at(LIVE);
    db.rpc.mockResolvedValueOnce({ data: true, error: null });
    expect(await bazaarCheckoutStatus()).toEqual({ environment: "live", open: true });
    for (const answer of [{ data: false, error: null }, { data: null, error: { code: "PGRST202" } }, { data: "true", error: null }, { data: true, error: { message: "x" } }]) {
      db.rpc.mockResolvedValueOnce(answer);
      expect(await bazaarCheckoutStatus()).toEqual({ environment: "live", open: false });
    }
    db.rpc.mockRejectedValueOnce(new Error("unreachable"));
    expect(await bazaarLiveReleased()).toBe(false);
  });
  it("a private address never asks for, or uses, the real-payment switch", async () => {
    at(PREVIEW);
    expect(await bazaarCheckoutStatus()).toEqual({ environment: "sandbox", open: true });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("an address that cannot be identified is closed", async () => {
    vi.stubEnv("DEV", false);
    expect(await bazaarCheckoutStatus()).toEqual({ environment: null, open: false });
  });
});

describe("payment notices and refunds stay with the order's own kind", () => {
  it("a notice applies only to an order of the same kind that arrived on that kind's address", () => {
    expect(bazaarNoticeApplies("sandbox", "sandbox", false)).toBe(true);
    expect(bazaarNoticeApplies("live", "live", true)).toBe(true);
    expect(bazaarNoticeApplies("live", "sandbox", false)).toBe(false); // a test notice for a real order
    expect(bazaarNoticeApplies("sandbox", "live", true)).toBe(false); // a real notice for a test order
    expect(bazaarNoticeApplies("live", "live", false)).toBe(false); // a test event on the real address
    expect(bazaarNoticeApplies("sandbox", "sandbox", true)).toBe(false);
    expect(bazaarNoticeApplies("production", "live", true)).toBe(false);
    expect(bazaarNoticeApplies(null, "sandbox", false)).toBe(false);
  });

  const notice = (livemode: boolean) => ({ id: "evt_1", type: "checkout.session.completed", livemode, data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", metadata: { bazaar_order_id: "00000000-0000-0000-0000-000000008201" } } } });
  it("a test payment notice is acknowledged and changes nothing on a real order", async () => {
    orderLookup("live");
    const res = await handleBazaarStripeEvent(notice(false), "sandbox");
    expect(await res!.json()).toEqual({ received: true, ignored: "bazaar_environment_mismatch" });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("a real payment notice changes nothing on a test order, and an unknown order is left alone", async () => {
    orderLookup("sandbox");
    expect(await (await handleBazaarStripeEvent(notice(true), "live"))!.json()).toEqual({ received: true, ignored: "bazaar_environment_mismatch" });
    orderLookup(null);
    expect(await (await handleBazaarStripeEvent(notice(true), "live"))!.json()).toEqual({ received: true, ignored: "bazaar_order_unknown" });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("events that are not PB Bazaar events are passed on untouched", async () => {
    expect(await handleBazaarStripeEvent({ id: "evt_2", type: "checkout.session.completed", livemode: true, data: { object: { metadata: {} } } }, "live")).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
  });

  it("a real order cannot be refunded from the private preview, and nothing is reserved", async () => {
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_abc");
    at(PREVIEW);
    orderLookup("live");
    expect(await refundBazaarOrder({ orderId: "o1", staffId: "s1", amountCents: 500, reason: "damaged", cancelOrder: false })).toEqual({ error: BAZAAR_REFUND_WRONG_ADDRESS });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("a test order cannot be refunded from the published site, and nothing is reserved", async () => {
    vi.stubEnv("STRIPE_TEST_SECRET_KEY", "sk_test_abc"); vi.stubEnv("STRIPE_LIVE_API_KEY", "conn_live"); vi.stubEnv("LOVABLE_API_KEY", "lov");
    at(LIVE);
    orderLookup("sandbox");
    expect(await refundBazaarOrder({ orderId: "o1", staffId: "s1", amountCents: 500, reason: "damaged", cancelOrder: false })).toEqual({ error: BAZAAR_REFUND_WRONG_ADDRESS });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("an order whose payment kind is unknown is never refunded", async () => {
    at(PREVIEW);
    orderLookup("production");
    expect((await refundBazaarOrder({ orderId: "o1", staffId: "s1", amountCents: 500, reason: "damaged", cancelOrder: false })).error).toMatch(/could not be identified/);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("sales tax for PB Bazaar", () => {
  it("reads why a place came back with no tax, so 'not collected there' is never mistaken for 'no tax due'", () => {
    expect(zeroTaxReasons({ tax_breakdown: [{ amount: 0, taxability_reason: "not_collecting" }] })).toEqual(["not_collecting"]);
    expect(zeroTaxReasons({ tax_breakdown: [{ amount: 120, taxability_reason: "standard_rated" }, { amount: 0, taxability_reason: "product_exempt" }, { amount: 0, taxability_reason: "product_exempt" }] })).toEqual(["product_exempt"]);
    expect(zeroTaxReasons({ tax_breakdown: [{ amount: 0 }] })).toEqual([]);
    expect(zeroTaxReasons(null)).toEqual([]);
  });
});

describe("no step is tied to test payments any more, and none can fall back to them", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  it("the engine, the notices and refunds use the order's own payment account", () => {
    for (const f of ["src/lib/bazaarCheckout.server.ts", "src/lib/bazaarAfterSale.server.ts"]) {
      expect(read(f)).not.toContain('createStripeClient("sandbox")');
      expect(read(f)).not.toMatch(/environment: "sandbox"(?! \|)/); // a fixed test environment (the type "sandbox" | "live" is fine)
    }
    const engine = read("src/lib/bazaarCheckout.server.ts");
    expect(engine).toContain("taxRegisterDecision(");
    expect(engine).toContain('session.livemode !== (environment === "live")');
    expect(engine).toContain("bazaarNoticeApplies(known.environment, env, event.livemode)");
  });
  it("the checkout page takes its payment account from the server and names none itself", () => {
    const page = read("src/routes/bazaar.checkout.tsx");
    expect(page).toContain("useBazaarCheckoutStatus");
    expect(page).not.toContain('checkoutStripeJs("sandbox")');
    expect(page).not.toMatch(/environment: "sandbox"(?! \|)/); // a fixed test environment (the type "sandbox" | "live" is fine)
    expect(page).toContain('environment === "sandbox" && <p role="status"'); // test wording only on a test address
  });
  it("the prepared database change starts with real payments closed", () => {
    const schema = read("release-candidates/bazaar-live-payments/schema.sql");
    expect(schema).toContain("live_enabled boolean NOT NULL DEFAULT false");
    expect(schema).toContain("BAZAAR_LIVE_NOT_RELEASED");
    expect(schema).not.toMatch(/live_enabled\s*=\s*true/i);
  });
});
