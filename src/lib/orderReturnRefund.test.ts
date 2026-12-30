import { describe, expect, it, vi } from "vitest";
import { planOrderRefund } from "./orderRefundAllocation";
import { returnChargeCents, returnCommissionCents } from "./orderReturns";
import { recordOrderRefunded } from "./orderRefund.server";

const mocks = vi.hoisted(() => ({ stripe: null as any }));
vi.mock("./paymentClients.server", () => ({ getStripe: () => mocks.stripe }));
import { completeOrderReturnRefund } from "./orderReturnRefund.server";

describe("delivered return refunds", () => {
  it("keeps the original shipping out of the return charge", () => {
    expect(returnChargeCents({ amount: 100, shipping_amount: 10, tax_cents: 500, final_charged_total_cents: 10500 })).toBe(9500);
    expect(returnCommissionCents({ commissionCents: 500, refundCents: 9000, chargeCents: 9500 })).toBe(473);
  });

  it("plans a partial share without touching the remaining share", () => {
    const plan = planOrderRefund({ orderId: "a", orders: [{ id: "a", final_charged_total_cents: 10500 }], chargeCents: 10500, chargeRefundedCents: 0, refunds: [], routing: null, requestedCents: 9000 });
    expect(plan).toMatchObject({ kind: "refund", refundCents: 9000, allocatedCents: 10500 });
    const retry = planOrderRefund({ orderId: "a", orders: [{ id: "a", final_charged_total_cents: 10500 }], chargeCents: 10500, chargeRefundedCents: 9000, refunds: [{ id: "re_1", amountCents: 9000, status: "succeeded", orderId: "a" }], routing: null, requestedCents: 9000 });
    expect(retry).toMatchObject({ kind: "already", refundCents: 9000, refundIds: ["re_1"] });
  });

  it("refunds only after return delivery and records a partial order refund", async () => {
    const order = { id: "order-1", title: "Test card", buyer_id: "buyer-1", seller_id: "seller-1", amount: 100, shipping_amount: 10, tax_cents: 500, commission_amount: 5, company_retail: false, stripe_payment_intent_id: "pi_1", payment_status: "paid", final_charged_total_cents: 10500, seller_payout_amount: 90, refunded_amount: 0, refunded_tax_cents: 0 };
    const ret = { id: "return-1", order_id: order.id, status: "delivered", label_postage_cents: 500, refund_cents: null, refund_id: null };
    const updates: any[] = [], ledger: any[] = [], refunds: any[] = [];
    const query = (table: string) => {
      const q: any = { table, filters: {}, values: null,
        select(c: string) { q.columns = c; return q; },
        eq(k: string, v: unknown) { q.filters[k] = v; return q; },
        in(k: string, v: unknown) { q.filters[k] = v; return q; },
        update(v: unknown) { q.values = v; return q; },
        maybeSingle: async () => q.result(true),
        then: (resolve: (v: any) => unknown) => resolve(q.result(false)),
        result(single: boolean) {
          if (table === "order_returns") return { data: single ? ret : [ret], error: null };
          if (table === "orders" && q.values) { updates.push(q.values); Object.assign(order, q.values); return { data: [{ id: order.id }], error: null }; }
          if (table === "orders" && q.filters.stripe_payment_intent_id) return { data: [order], error: null };
          if (table === "orders") return { data: single ? order : [order], error: null };
          return { data: single ? null : [], error: null };
        },
      };
      return q;
    };
    const db: any = { from: query, rpc: async (name: string, args: any) => { if (name === "log_platform_revenue") ledger.push(args); return { data: true, error: null }; } };
    mocks.stripe = {
      paymentIntents: { retrieve: async () => ({ id: "pi_1", livemode: false, latest_charge: { id: "ch_1", amount: 10500, amount_refunded: 0, transfer: null, application_fee: null }, transfer_data: null, transfer_group: null }) },
      refunds: { list: async () => ({ data: [], has_more: false }), create: async (args: any) => { refunds.push(args); return { id: "re_1", amount: args.amount, status: "succeeded" }; }, retrieve: async () => ({ id: "re_1", amount: 9000, status: "succeeded" }) },
      applicationFees: { retrieve: async () => ({}), createRefund: async () => ({ id: "afr_1", amount: 0 }) },
    };
    const result = await completeOrderReturnRefund(db, ret.id);
    expect(result).toEqual({ ok: true, refundId: "re_1", refundCents: 9000 });
    expect(refunds[0]).toMatchObject({ payment_intent: "pi_1", amount: 9000, metadata: { order_id: "order-1", scope: "order_return", return_id: "return-1" } });
    expect(updates[0]).toMatchObject({ payment_status: "partial_refund", refunded_amount: 90, refunded_tax_cents: 500 });
    expect(ledger.map((x) => [x._kind, x._amount_cents])).toEqual([["sales_tax_refund", -500], ["refund_loss", -473]]);
    Object.assign(ret, { status: "refunded", refund_id: "re_1", refund_cents: 9000 });
    await expect(completeOrderReturnRefund(db, ret.id)).resolves.toMatchObject({ ok: true, refundCents: 9000 });
    expect(updates[1]).toMatchObject({ refunded_amount: 90, refunded_tax_cents: 500 });
    expect(refunds).toHaveLength(1);
  });

  it("does not call the payment provider before carrier delivery", async () => {
    const db: any = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "r", status: "in_transit" }, error: null }) }) }) }) };
    await expect(completeOrderReturnRefund(db, "r")).resolves.toMatchObject({ ok: false, error: "The carrier has not confirmed delivery back to the seller yet." });
  });

  it("keeps a return recoverable when required refund accounting fails", async () => {
    const q: any = { update: () => q, eq: () => q, in: () => q, select: async () => ({ data: [{ id: "o" }], error: null }) };
    const db: any = { from: () => q, rpc: async () => ({ error: { message: "isolated accounting failure" } }) };
    await expect(recordOrderRefunded(db, { id: "o", tax_cents: 500 }, "pi_1", "re_1", "app", true, {
      eventKey: "return-1", paymentStatus: "partial_refund", refundedAmountCents: 9000, taxCents: 500, shippingRefunded: false, notify: false,
    })).rejects.toThrow("accounting needs another recovery attempt");
  });
});
