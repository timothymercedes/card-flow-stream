import { describe, expect, it } from "vitest";
import { asOrderSort, asOrderTab, orderInTab, orderMatchesSearch, sortOrders, orderProgress, canConfirmUntrackedReceipt } from "@/lib/orderList";

const o = (p: Record<string, unknown>) => ({ id: "1", title: "Charizard Holo", order_number: "PB-001002", amount: 9.5, created_at: "2026-12-16T10:00:00Z", status: "pending", payment_status: "paid", ...p });

describe("order list rules", () => {
  it("only offers receipt confirmation for an untracked mailed purchase", () => {
    const mailed = o({ status: "shipped", envelope_mailed_at: "2026-12-26T00:00:00Z" });
    expect(canConfirmUntrackedReceipt(mailed)).toBe(true);
    expect(canConfirmUntrackedReceipt({ ...mailed, tracking_number: "9400" })).toBe(false);
    expect(canConfirmUntrackedReceipt({ ...mailed, buyer_received_at: "2026-12-27" })).toBe(false);
    expect(canConfirmUntrackedReceipt(mailed, true)).toBe(false);
  });
  it("delivery does not invent preparation, label, acceptance or transit evidence", () => {
    const steps = orderProgress(o({ status: "delivered", shipping_status: "delivered", carrier_delivered_at: "2026-12-26T00:00:00Z" }));
    expect(steps.find(s => s.key === "delivered")?.state).toBe("done");
    for (const key of ["prepared", "label", "accepted", "transit"]) expect(steps.find(s => s.key === key)?.state).not.toBe("done");
  });
  it("puts refunded and cancelled orders only in their own tabs", () => {
    const refunded = o({ payment_status: "refunded", status: "cancelled" }), cancelled = o({ status: "cancelled", payment_status: "failed" });
    expect(orderInTab(refunded, "refunded")).toBe(true);
    expect(orderInTab(refunded, "cancelled")).toBe(false);
    expect(orderInTab(cancelled, "cancelled")).toBe(true);
    for (const t of ["awaiting", "to_ship", "shipped", "delivered"] as const) { expect(orderInTab(refunded, t)).toBe(false); expect(orderInTab(cancelled, t)).toBe(false); }
    expect(orderInTab(refunded, "all")).toBe(true);
  });
  it("shows a pickup order in Pickup and never in To ship", () => {
    expect(orderInTab(o({}), "pickup", true)).toBe(true);
    expect(orderInTab(o({}), "to_ship", true)).toBe(false);
    expect(orderInTab(o({}), "to_ship", false)).toBe(true);
    expect(orderInTab(o({}), "pickup", false)).toBe(false);
  });
  it("an order with no payment yet is awaiting payment", () => {
    expect(orderInTab(o({ payment_status: null }), "awaiting")).toBe(true);
    expect(orderInTab(o({ payment_status: null }), "to_ship")).toBe(false);
  });
  it("searches title, order number, tracking and extra names", () => {
    expect(orderMatchesSearch(o({}), "pb-001002")).toBe(true);
    expect(orderMatchesSearch(o({}), "#PB-0010")).toBe(true);
    expect(orderMatchesSearch(o({}), "chariz")).toBe(true);
    expect(orderMatchesSearch(o({ tracking_number: "9400111" }), "94001")).toBe(true);
    expect(orderMatchesSearch(o({}), "@timmy", ["timmy013120"])).toBe(true);
    expect(orderMatchesSearch(o({}), "pikachu")).toBe(false);
    expect(orderMatchesSearch(o({}), "  ")).toBe(true);
  });
  it("sorts by date and by price", () => {
    const rows = [o({ id: "a", amount: 5, created_at: "2026-12-01T00:00:00Z" }), o({ id: "b", amount: 20, created_at: "2026-12-10T00:00:00Z" }), o({ id: "c", amount: 1, created_at: "2026-12-05T00:00:00Z" })];
    expect(sortOrders(rows, "newest").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortOrders(rows, "oldest").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortOrders(rows, "price_high").map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(sortOrders(rows, "price_low").map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
  it("ignores unknown saved choices", () => { expect(asOrderTab("nonsense")).toBe("all"); expect(asOrderSort("x")).toBe("newest"); expect(asOrderTab("pickup")).toBe("pickup"); });
});

import { sellerWorkTab } from '@/lib/orderList';
describe('buyer and seller fulfillment parity', () => {
  it.each(['pending','paid','processing',''])('paid %s is processing for buyers and shipping work for sellers', status => {
    const o = { status, payment_status: 'paid' };
    expect(orderInTab(o,'to_ship')).toBe(true); expect(sellerWorkTab(o)).toBe('to_ship');
  });
  it('pickup work never becomes shipping and terminal or unpaid records never count as paid work', () => {
    expect(sellerWorkTab({status:'pending',payment_status:'paid'},true)).toBe('pickup');
    expect(sellerWorkTab({status:'cancelled',payment_status:'paid'})).toBeNull();
    expect(sellerWorkTab({status:'pending',payment_status:'refunded'})).toBeNull();
    expect(sellerWorkTab({status:'pending',payment_status:'awaiting_payment'})).toBe('awaiting');
  });
});
