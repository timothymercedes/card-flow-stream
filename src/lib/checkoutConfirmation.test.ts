import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  owned: false,
  insertError: null as null | { message: string },
  retrieve: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder: any = { middleware: () => builder, inputValidator: () => builder, handler: (handler: any) => handler };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/paymentClients.server", () => ({
  createStripeClient: () => ({
    checkout: { sessions: { retrieve: state.retrieve } },
    customers: { search: vi.fn(), create: vi.fn() },
  }),
  getStripeErrorMessage: (error: unknown) => error instanceof Error ? error.message : "Payment failed",
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== "checkout_verification_sessions") throw new Error(`Unexpected table ${table}`);
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: state.owned ? { session_id: "cs_test_owned" } : null, error: null }),
        insert: (row: unknown) => { state.insert(row); return Promise.resolve({ error: state.insertError }); },
      };
      return query;
    },
  },
}));

import { getCheckoutConfirmation } from "./checkoutConfirmation.functions";

const ORDER = "33333333-3333-4333-8333-333333333333";
const db = { roles: [{ role: "owner" }] as unknown[], orders: [{ id: ORDER }] as unknown[] };
const context = {
  userId: "11111111-1111-4111-8111-111111111111",
  supabase: {
    from: (table: string) => table === "orders"
      ? { select: () => ({ in: () => ({ eq: async () => ({ data: db.orders, error: null }) }) }) }
      : { select: () => ({ eq: () => ({ in: async () => ({ data: db.roles, error: null }) }) }) },
  },
};

beforeEach(() => {
  state.owned = false;
  state.insertError = null;
  state.retrieve.mockReset();
  state.insert.mockClear();
  db.roles = [{ role: "owner" }];
  db.orders = [{ id: ORDER }];
});

describe("checkout confirmation ownership preflight", () => {
  it("confirms a purchase using the buyer's legacy saved-card Customer", async () => {
    state.owned = true;
    state.retrieve.mockResolvedValue({
      payment_status: "paid", livemode: true,
      metadata: { buyer_id: context.userId, order_ids: ORDER },
      customer: { metadata: { user_id: context.userId } },
    });
    expect(await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "live" }, context }))
      .toEqual({ status: "paid", test: false });
  });
  it("refuses conflicting current and legacy Customer ownership", async () => {
    state.owned = true;
    state.retrieve.mockResolvedValue({
      payment_status: "paid", livemode: true,
      metadata: { buyer_id: context.userId, order_ids: ORDER },
      customer: { metadata: { user_id: context.userId, userId: "other" } },
    });
    expect(await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "live" }, context }))
      .toEqual({ error: "This payment does not belong to your account." });
  });
  it("does not ask Stripe about an unrecorded caller-selected session", async () => {
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_other", environment: "sandbox" }, context });
    expect(result).toEqual({ error: "This payment does not belong to your account." });
    expect(state.retrieve).not.toHaveBeenCalled();
  });

  it("retrieves only the caller's server-recorded session and still verifies Stripe ownership", async () => {
    state.owned = true;
    state.retrieve.mockResolvedValue({
      payment_status: "paid",
      livemode: false,
      metadata: { userId: context.userId, verification_only: "true" },
      customer: { metadata: { userId: context.userId } },
    });
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "sandbox" }, context });
    expect(result).toEqual({ status: "paid", test: true });
    expect(state.retrieve).toHaveBeenCalledWith("cs_test_owned", { expand: ["customer"] });
  });

  it("refuses a recorded session when Stripe says its account belongs to someone else", async () => {
    state.owned = true;
    state.retrieve.mockResolvedValue({
      payment_status: "paid",
      livemode: false,
      metadata: { userId: context.userId },
      customer: { metadata: { userId: "22222222-2222-4222-8222-222222222222" } },
    });
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "sandbox" }, context });
    expect(result).toEqual({ error: "This payment does not belong to your account." });
  });

  const purchase = (extra: Record<string, string> = {}) => ({
    payment_status: "paid", livemode: false,
    metadata: { buyer_id: context.userId, order_ids: ORDER, ...extra },
    customer: { metadata: { userId: context.userId } },
  });
  it("confirms an ordinary member's own recorded purchase without any staff role", async () => {
    state.owned = true; db.roles = [];
    state.retrieve.mockResolvedValue(purchase());
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "sandbox" }, context });
    expect(result).toEqual({ status: "paid", test: true });
  });
  it("refuses a purchase whose orders are not all the caller's", async () => {
    state.owned = true; db.orders = [];
    state.retrieve.mockResolvedValue(purchase());
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "sandbox" }, context });
    expect(result).toEqual({ error: "This payment does not belong to your account." });
  });
  it("still requires a staff role for a verification payment", async () => {
    state.owned = true; db.roles = [];
    state.retrieve.mockResolvedValue({ payment_status: "paid", livemode: false, metadata: { userId: context.userId, verification_only: "true" }, customer: { metadata: { userId: context.userId } } });
    const result = await (getCheckoutConfirmation as any)({ data: { sessionId: "cs_test_owned", environment: "sandbox" }, context });
    expect(result).toEqual({ error: "This payment does not belong to your account." });
  });
});
