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

const context = {
  userId: "11111111-1111-4111-8111-111111111111",
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async () => ({ data: [{ role: "owner" }], error: null }),
        }),
      }),
    }),
  },
};

beforeEach(() => {
  state.owned = false;
  state.insertError = null;
  state.retrieve.mockReset();
  state.insert.mockClear();
});

describe("checkout confirmation ownership preflight", () => {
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
      metadata: { userId: context.userId },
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
});
