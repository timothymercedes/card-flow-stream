import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ confirm: false, failTable: "", failOp: "", readError: false, unresolved: 0, changes: [] as { table: string; patch: any }[], stripe: { paymentIntents: { capture: vi.fn(), cancel: vi.fn(), retrieve: vi.fn() } } }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  let op = "read", patch: any = null, count = false;
  const query: any = {
    select: (_: string, options?: any) => { count = !!options?.head; return query; },
    eq: () => query, neq: () => query, in: () => query, order: () => query,
    update: (value: any) => { op = "update"; patch = value; return query; },
    insert: (value: any) => { op = "insert"; patch = value; return query; },
    upsert: (value: any) => { op = "upsert"; patch = value; return query; },
    delete: () => { op = "delete"; return query; },
    maybeSingle: () => Promise.resolve(result()),
    then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
  };
  function result() {
    if (op !== "read") state.changes.push({ table, patch });
    const error = (op === "read" && state.readError && table === "live_checkout_items") || (table === state.failTable && op === state.failOp) ? { code: "TEST_WRITE_FAILURE" } : null;
    if (error && state.confirm) return { data: null, error };
    if (count) return { data: null, count: state.unresolved, error };
    const data = table === "live_checkout_items" ? [{ id: "item", order_id: "order", item_cents: 1000, shipping_cents: 0, tax_cents: 0, processing_cents: 0, total_cents: 1000, seller_processing_cents: 0, commission_cents: 50 }] : table === "orders" ? { id: "order", status: "pending", payment_status: "authorized", shipping_amount: 0 } : table === "profiles" ? { address_country: "US", address_state: "NY" } : {};
    if (state.confirm) {
      return { data: table === "live_checkout_sessions" ? { id: "session", stream_id: "stream", status: "open", buyer_id: "buyer" } : table === "live_checkout_items" ? { id: "item", state: "declined", total_cents: 1000 } : table === "orders" ? { id: "order", buyer_id: "buyer", stream_id: "stream", payment_status: "failed", status: "pending" } : table === "live_checkout_batches" ? { id: "batch" } : data, error };
    }
    return { data, error };
  }
  return query;
}, rpc: async () => ({ data: true, error: null }) } }));
vi.mock("@/lib/paymentClients.server", () => ({ getStripe: () => state.stripe }));
vi.mock("@/lib/stripe.server", () => ({ calculateFees: () => ({ buyerProcessingFee: 0, sellerProcessingFee: 0 }) }));
import { confirmedAuthorizationDecline } from "@/lib/liveSmartCheckout";
import { settleBatch, confirmAuthenticatedHold } from "@/lib/liveSmartCheckout.server";
const session = { id: "session", buyer_id: "buyer", seller_id: "seller" };
const batch = { id: "batch", status: "open", stripe_payment_intent_id: "pi_fixture", authorized_cents: 1000 };
beforeEach(() => { state.confirm = false; state.failTable = ""; state.failOp = ""; state.readError = false; state.unresolved = 0; state.changes = []; vi.clearAllMocks(); });
describe("Smart Checkout durable capture boundary — no provider calls", () => {
  it.each(["live_checkout_items", "orders", "live_checkout_batches"])("refuses capture when %s persistence fails", async (table) => {
    state.failTable = table; state.failOp = "update";
    await expect(settleBatch(session, batch, "test")).rejects.toThrow("reconciliation");
    expect(state.stripe.paymentIntents.capture).not.toHaveBeenCalled();
    expect(state.stripe.paymentIntents.cancel).not.toHaveBeenCalled();
  });
  it("never treats a failed item read as an empty releasable hold", async () => {
    state.readError = true;
    await expect(settleBatch(session, batch, "test")).rejects.toThrow("reconciliation");
    expect(state.stripe.paymentIntents.cancel).not.toHaveBeenCalled();
    expect(state.stripe.paymentIntents.capture).not.toHaveBeenCalled();
  });
  it("keeps unresolved financial attempts out of capture", async () => {
    state.unresolved = 1;
    await expect(settleBatch(session, batch, "test")).rejects.toThrow("reconciliation");
    expect(state.stripe.paymentIntents.capture).not.toHaveBeenCalled();
  });
  it("requests capture only after every final amount and batch state is durable", async () => {
    await expect(settleBatch(session, batch, "test")).resolves.toBe("capturing");
    expect(state.changes.filter(x => x.table !== "live_checkout_events").map(x => x.table)).toEqual(["live_checkout_items", "orders", "live_checkout_batches"]);
    expect(state.stripe.paymentIntents.capture).toHaveBeenCalledWith("pi_fixture", { amount_to_capture: 1000, application_fee_amount: 50 }, { idempotencyKey: "lsc-capture:batch:1000" });
  });
});

describe("Authorization retry outcome", () => {
  it("permits retry after an explicit provider card refusal", () => {
    expect(confirmedAuthorizationDecline({ type: "StripeCardError", code: "card_declined" })).toBe(true);
  });
  it.each([undefined, { type: "StripeConnectionError" }, { type: "StripeAPIError", code: "card_declined" }, { type: "StripeCardError", code: "unknown" }])("keeps unknown provider outcomes locked", (error) => {
    expect(confirmedAuthorizationDecline(error)).toBe(false);
  });
});

describe("Bank-check confirmation persistence — mocked provider only", () => {
  function confirmable(amount = 1000) { state.confirm = true; state.stripe.paymentIntents.retrieve.mockResolvedValue({ id: "pi_fixture", status: "requires_capture", amount_capturable: amount, payment_method: "pm_fixture", metadata: { kind: "live_smart_checkout", first_order_id: "order", buyer_id: "buyer", session_id: "session" } }); }
  const input = { orderId: "order", userId: "buyer", paymentIntentId: "pi_fixture" };
  it.each(["orders", "live_checkout_items", "live_checkout_batches"])("does not report success when %s persistence fails", async table => { confirmable(); state.failTable = table; state.failOp = table === "live_checkout_batches" ? "upsert" : "update"; expect(await confirmAuthenticatedHold(input)).toMatchObject({ status: "failed", message: expect.stringContaining("reconciliation") }); expect(state.stripe.paymentIntents.capture).not.toHaveBeenCalled(); });
  it("never claims a mismatched hold was released when cancellation is unconfirmed", async () => { confirmable(999); state.stripe.paymentIntents.cancel.mockRejectedValue(new Error("provider unavailable")); expect(await confirmAuthenticatedHold(input)).toMatchObject({ status: "failed", message: expect.stringContaining("reconciliation") }); expect(state.changes).toContainEqual({ table: "live_checkout_items", patch: { failure_message: "Payment reconciliation required; do not retry yet." } }); });
  it("reports release only after the provider confirms cancellation", async () => { confirmable(999); state.stripe.paymentIntents.cancel.mockResolvedValue({ status: "canceled" }); expect(await confirmAuthenticatedHold(input)).toMatchObject({ status: "failed", message: expect.stringContaining("hold was released") }); });
  it("confirms the authorized hold only after both order and item writes", async () => { confirmable(); expect(await confirmAuthenticatedHold(input)).toMatchObject({ status: "authorized", paymentIntentId: "pi_fixture" }); expect(state.changes.filter(x => ["orders", "live_checkout_items"].includes(x.table)).map(x => x.table)).toEqual(["live_checkout_items", "orders", "live_checkout_items"]); expect(state.stripe.paymentIntents.capture).not.toHaveBeenCalled(); });
});
