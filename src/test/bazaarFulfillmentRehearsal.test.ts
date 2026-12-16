import { afterEach, describe, expect, it, vi } from "vitest";
import { createSimulatedSupplier, fulfillable } from "@/lib/suppliers/simulatedSupplier";

// Figures from the genuine read-only CJ check (docs/verification/cj-read-only-2026-12-14.json): cost $2.70, freight $5.08 / $6.89.
const freight = (u: number) => (u <= 1 ? 508 : 689);
const order = (n: string, quantity: number) => ({ orderNumber: n, shippingMethod: "SIM Packet", recipient: { name: "Test Buyer", phone: "0", address: "1 Test St", city: "Buffalo", province: "NY", zip: "14215", countryCode: "US", country: "United States" }, products: [{ vid: "v1", quantity }] });
const fetchSpy = vi.spyOn(globalThis, "fetch");
afterEach(() => expect(fetchSpy).not.toHaveBeenCalled());

describe("PB Bazaar simulated supplier fulfillment rehearsal (no network, no money)", () => {
  it("runs a paid order through create → processing → shipped with tracking → delivered", async () => {
    const s = createSimulatedSupplier([{ vid: "v1", costCents: 270, stock: 5 }], freight);
    const [quote] = await s.calculateShipping({ startCountryCode: "CN", endCountryCode: "US", products: [{ vid: "v1", quantity: 1 }] });
    expect(fulfillable({ priceCents: 1079, costCents: 270, quantity: 1 }, quote!.costCents, 1)).toBe(true);
    const made = await s.createOrder(order("PB-BZR-REH-0001", 1));
    expect(made.supplierOrderId).toMatch(/^SIM-/);
    expect((await s.getStock("v1"))[0]!.quantity).toBe(4);
    expect(s.advance(made.supplierOrderId).status).toBe("IN_PROCESSING");
    const shipped = s.advance(made.supplierOrderId);
    expect(shipped).toMatchObject({ status: "SHIPPED", carrier: "SIMULATED" });
    expect(shipped.trackingNumber).toMatch(/^SIMTRACK/);
    expect(s.advance(made.supplierOrderId).status).toBe("DELIVERED");
    expect(s.paymentsMade).toBe(0);
  });
  it("a retried submission never creates a second supplier order or takes stock twice", async () => {
    const s = createSimulatedSupplier([{ vid: "v1", costCents: 270, stock: 5 }], freight);
    const a = await s.createOrder(order("PB-BZR-REH-0002", 3));
    const b = await s.createOrder(order("PB-BZR-REH-0002", 3));
    expect(b.supplierOrderId).toBe(a.supplierOrderId);
    expect((await s.getStock("v1"))[0]!.quantity).toBe(2);
  });
  it("refuses below-floor lines, bad references, zero quantities and missing stock", async () => {
    const s = createSimulatedSupplier([{ vid: "v1", costCents: 270, stock: 1 }], freight);
    expect(fulfillable({ priceCents: 1077, costCents: 270, quantity: 1 }, 508, 1)).toBe(false);
    await expect(s.createOrder(order("bad", 1))).rejects.toMatchObject({ code: "blocked" });
    await expect(s.createOrder(order("PB-BZR-REH-0003", 0))).rejects.toMatchObject({ code: "blocked" });
    await expect(s.createOrder(order("PB-BZR-REH-0004", 2))).rejects.toMatchObject({ code: "upstream" });
  });
  it("cancelling before shipment returns stock; a shipped order cannot be cancelled", async () => {
    const s = createSimulatedSupplier([{ vid: "v1", costCents: 270, stock: 5 }], freight);
    const a = await s.createOrder(order("PB-BZR-REH-0005", 2));
    expect(await s.cancelOrder(a.supplierOrderId)).toEqual({ success: true });
    expect((await s.getStock("v1"))[0]!.quantity).toBe(5);
    const b = await s.createOrder(order("PB-BZR-REH-0006", 1)); s.advance(b.supplierOrderId); s.advance(b.supplierOrderId);
    expect(await s.cancelOrder(b.supplierOrderId)).toEqual({ success: false });
  });
});
