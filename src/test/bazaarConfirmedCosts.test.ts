import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupplierOrder } from "@/lib/bazaarAutoFulfill";
const fake = vi.hoisted(() => ({ retrieve: vi.fn(), rpc: vi.fn(), privateRow: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  rpc: fake.rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: fake.privateRow }) }) }),
} }));
vi.mock("@/lib/paymentClients.server", () => ({ createStripeClient: () => ({ paymentIntents: { retrieve: fake.retrieve } }) }));
import { fulfillStore } from "@/lib/bazaarAutoFulfill.server";
const order: SupplierOrder = { id: "so1", orderId: "order1", supplierId: "supplier1", reference: "PB-BZR-1", stage: "claimed", supplierOrderRef: null, chargeCents: null, quotedCostCents: 1000 };
const paid = () => ({ id: "pi_own", livemode: true, status: "succeeded", latest_charge: { paid: true, payment_intent: "pi_own", balance_transaction: { currency: "usd", fee: 89 } } });
beforeEach(() => {
  vi.clearAllMocks();
  fake.privateRow.mockResolvedValue({ data: { stripe_payment_intent_id: "pi_own", validation_snapshot: { automation_costs: { other_cost_cents: 20 } } }, error: null });
  fake.retrieve.mockResolvedValue(paid());
  fake.rpc.mockResolvedValue({ data: true, error: null });
});
describe("automatic purchasing uses the paid order's confirmed card fee", () => {
  it("reads the stored payment and binds its exact fee to this supplier order", async () => {
    expect(await fulfillStore().confirmCosts(order)).toBe(true);
    expect(fake.retrieve).toHaveBeenCalledWith("pi_own", { expand: ["latest_charge.balance_transaction"] });
    expect(fake.rpc).toHaveBeenCalledWith("bazaar_auto_confirm_costs", { _supplier_order_id: "so1", _payment_intent_id: "pi_own", _fee_cents: 89 });
  });
  it("never estimates missing historical other costs", async () => {
    fake.privateRow.mockResolvedValue({ data: { stripe_payment_intent_id: "pi_own", validation_snapshot: {} }, error: null });
    expect(await fulfillStore().confirmCosts(order)).toBe(false);
    expect(fake.retrieve).not.toHaveBeenCalled();
    expect(fake.rpc).not.toHaveBeenCalled();
  });
  it.each(["sandbox", "not_paid", "another_payment", "fee_not_ready"])('%s cannot confirm costs', async (why) => {
    const pi = paid();
    if (why === "sandbox") pi.livemode = false;
    if (why === "not_paid") pi.status = "processing";
    if (why === "another_payment") pi.latest_charge.payment_intent = "pi_other";
    if (why === "fee_not_ready") pi.latest_charge.balance_transaction.fee = NaN;
    fake.retrieve.mockResolvedValue(pi);
    expect(await fulfillStore().confirmCosts(order)).toBe(false);
    expect(fake.rpc).not.toHaveBeenCalled();
  });
  it("an unanswered provider or refused proof stays unverified", async () => {
    fake.retrieve.mockRejectedValue(new Error("provider unavailable"));
    expect(await fulfillStore().confirmCosts(order)).toBe(false);
    expect(fake.rpc).not.toHaveBeenCalled();
    fake.retrieve.mockResolvedValue(paid());
    fake.rpc.mockResolvedValue({ data: false, error: null });
    expect(await fulfillStore().confirmCosts(order)).toBe(false);
  });
});
