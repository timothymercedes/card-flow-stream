import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ provider: null as any, transactionRequests: 0, owner: "caller" }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (h: any) => h }; return b; } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/stripe.server", () => ({ getStripe: () => state.provider }));
vi.mock("@/server/email.server", () => ({ sendEmail: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  const row = table === "orders" ? { id: "order", seller_id: state.owner, buyer_id: "buyer", is_giveaway: true, ship_zip: "10001", ship_country: "US", tracking_number: null }
    : table === "profiles" ? { address_zip: "90001", address_country: "US" } : { stripe_customer_id: "cus_fixture", stripe_payment_method_id: "pm_fixture" };
  const q: any = { select: () => q, eq: () => q, single: async () => ({ data: row, error: null }), maybeSingle: async () => ({ data: row, error: null }) }; return q;
} } }));
import { buyShippoLabel } from "./shippo.functions";
const run = () => (buyShippoLabel as any)({ data: { orderId: "order", rateId: "rate" }, context: { userId: "caller" } });

beforeEach(() => {
  state.owner = "caller"; state.transactionRequests = 0;
  vi.stubEnv("SHIPPO_API_KEY", "fixture-key");
  state.provider = { customers: { retrieve: vi.fn(async () => ({ metadata: { user_id: "caller" } })) },
    paymentMethods: { retrieve: vi.fn(async () => ({ id: "pm_fixture", customer: "cus_fixture" })) }, paymentIntents: { create: vi.fn() } };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    if (input.includes("/rates/")) return Response.json({ shipment: "shipment" });
    if (input.includes("/shipments/")) return Response.json({ object_id: "shipment", address_from: { zip: "90001", country: "US" }, address_to: { zip: "10001", country: "US" } });
    if (input.includes("/transactions/")) { state.transactionRequests++; throw new Error("Fixture stopped before label purchase."); }
    throw new Error("Unexpected fixture request.");
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("giveaway saved-card authorization before carrier purchase (mock providers)", () => {
  it("denies another seller's order before any provider request", async () => {
    state.owner = "other"; await expect(run()).rejects.toThrow("Only the seller can buy a label");
    expect(fetch).not.toHaveBeenCalled(); expect(state.provider.paymentIntents.create).not.toHaveBeenCalled();
  });
  it("denies a foreign Customer before label purchase or card charge", async () => {
    state.provider.customers.retrieve.mockResolvedValue({ metadata: { user_id: "other" } });
    await expect(run()).rejects.toThrow("Payment method ownership could not be verified.");
    expect(state.transactionRequests).toBe(0); expect(state.provider.paymentIntents.create).not.toHaveBeenCalled();
  });
  it("denies mismatched attachment and provider failure before spending", async () => {
    state.provider.paymentMethods.retrieve.mockResolvedValue({ id: "pm_fixture", customer: "foreign" });
    await expect(run()).rejects.toThrow("Payment method ownership could not be verified.");
    state.provider.customers.retrieve.mockRejectedValue(new Error("Fixture provider unavailable."));
    await expect(run()).rejects.toThrow("Fixture provider unavailable."); expect(state.transactionRequests).toBe(0);
  });
  it("lets the verified host reach label purchase without changing shipping costs", async () => {
    await expect(run()).rejects.toThrow("Fixture stopped before label purchase.");
    expect(state.provider.customers.retrieve).toHaveBeenCalledOnce(); expect(state.transactionRequests).toBe(1);
  });
});