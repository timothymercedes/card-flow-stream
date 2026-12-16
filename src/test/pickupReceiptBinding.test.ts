import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { recoverPickupPayments, settlePickupSession } from "@/lib/pickupCheckout.server";
import { readFileSync } from "node:fs";

beforeEach(() => { for (const k of ["STRIPE_LIVE_API_KEY", "PAYMENTS_LIVE_WEBHOOK_SECRET", "STRIPE_SECRET_KEY"]) vi.stubEnv(k, ""); vi.stubEnv("TEAM_TEST_ENVIRONMENT", "true"); vi.stubEnv("SUPABASE_URL", "https://hfwpskyiedlcxnkvqvdt.supabase.co"); });
afterEach(() => vi.unstubAllEnvs());

const ORDER = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
function fakes(savedSession: string | null) {
  const calls: string[] = [];
  const stripe: any = {
    checkout: { sessions: { retrieve: async (id: string) => ({ id, livemode: false, payment_status: "paid", payment_intent: "pi_1", metadata: { pickup_order_id: id === "cs_other" ? OTHER : ORDER } }) } },
    paymentIntents: { retrieve: async () => ({ id: "pi_1", status: "succeeded", livemode: false, amount_received: 554, currency: "usd" }) },
  };
  const db: any = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: savedSession ? { session_reference: savedSession } : null, error: null }) }) }) }),
    rpc: async (name: string) => { calls.push(name); return { data: { tax_cents: 0 }, error: null }; },
  };
  return { stripe, db, calls };
}

describe("a buyer's receipt visit confirms only the payment saved for that order", () => {
  it("settles when the session is the one saved for the requested order", async () => {
    const f = fakes("cs_mine");
    expect((await settlePickupSession(f.db, f.stripe, "cs_mine", "sandbox", ORDER)).outcome).toBe("paid");
    expect(f.calls).toContain("pickup_checkout_paid");
  });
  it("refuses a session that belongs to a different order", async () => {
    const f = fakes("cs_other");
    expect((await settlePickupSession(f.db, f.stripe, "cs_other", "sandbox", ORDER)).outcome).toBe("pending");
    expect(f.calls).not.toContain("pickup_checkout_paid");
  });
  it("refuses a session that is not the one saved for the order", async () => {
    const f = fakes("cs_saved");
    expect((await settlePickupSession(f.db, f.stripe, "cs_mine", "sandbox", ORDER)).outcome).toBe("pending");
    expect(f.calls).not.toContain("pickup_checkout_paid");
  });
});


describe("isolated pickup settlement boundary", () => {
  it.each(["https://yklpitgmqyclscnsswte.supabase.co", "", "https://unknown.example"]) ("refuses production or unknown backend %s before provider calls", async (url) => {
    vi.stubEnv("SUPABASE_URL", url);
    const stripe = { checkout: { sessions: { retrieve: vi.fn() } } };
    const rpc = vi.fn();
    expect(await settlePickupSession({ rpc }, stripe as any, "cs_mine", "sandbox", ORDER)).toEqual({ outcome: "pending" });
    expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("refuses live settlement even on the test backend", async () => {
    const f = fakes("cs_mine");
    expect(await settlePickupSession(f.db, f.stripe, "cs_mine", "live", ORDER)).toEqual({ outcome: "pending" });
    expect(f.calls).toEqual([]);
  });
});


describe("Local Pickup payment is recorded only by the signed notice or the server's own recovery (Owner rule Dec 15 2026)", () => {
  function recoveryDb(rows: { order_id: string; session_reference: string }[]) {
    const calls: string[] = [];
    const list: any = { select: () => list, eq: () => list, not: () => list, gte: () => list, order: () => list, limit: async () => ({ data: rows, error: null }),
      maybeSingle: async () => ({ data: { session_reference: rows[0]?.session_reference ?? null }, error: null }) };
    return { db: { from: () => list, rpc: async (name: string) => { calls.push(name); return { data: { tax_cents: 0 }, error: null }; } } as any, calls };
  }
  const stripe = (paid: boolean): any => ({
    checkout: { sessions: { retrieve: async (id: string) => ({ id, livemode: false, payment_status: paid ? "paid" : "unpaid", payment_intent: "pi_1", metadata: { pickup_order_id: ORDER } }) } },
    paymentIntents: { retrieve: async () => ({ id: "pi_1", status: "succeeded", livemode: false, amount_received: 554, currency: "usd" }) },
  });
  it("settles a waiting checkout whose payment the card processor confirms", async () => {
    const f = recoveryDb([{ order_id: ORDER, session_reference: "cs_mine" }]);
    expect(await recoverPickupPayments(f.db, stripe(true))).toEqual({ checked: 1, paid: 1, returned: 0, failed: 0 });
    expect(f.calls).toEqual(["pickup_checkout_paid"]);
  });
  it("leaves an unpaid checkout untouched", async () => {
    const f = recoveryDb([{ order_id: ORDER, session_reference: "cs_mine" }]);
    expect(await recoverPickupPayments(f.db, stripe(false))).toEqual({ checked: 1, paid: 0, returned: 0, failed: 0 });
    expect(f.calls).toEqual([]);
  });
  it("does nothing outside the isolated test backend or for real payments", async () => {
    const f = recoveryDb([{ order_id: ORDER, session_reference: "cs_mine" }]);
    expect((await recoverPickupPayments(f.db, stripe(true), "live")).checked).toBe(0);
    vi.stubEnv("SUPABASE_URL", "https://unknown.example");
    expect((await recoverPickupPayments(f.db, stripe(true))).checked).toBe(0);
    expect(f.calls).toEqual([]);
  });
  it("the buyer's return visit only reads the receipt", () => {
    const src = readFileSync("src/lib/pickupCheckout.functions.ts", "utf8");
    const receipt = src.slice(src.indexOf("export const getPickupReceiptFn"), src.indexOf("export const refundPickupFn"));
    expect(receipt).not.toMatch(/settlePickupSession|stripe/);
  });
});
