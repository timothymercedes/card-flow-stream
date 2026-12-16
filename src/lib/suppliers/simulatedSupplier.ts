/**
 * Rehearsal-only supplier (PB Bazaar fulfillment dress rehearsal). It implements the real SupplierAdapter contract
 * but never touches the network, never holds a supplier balance and cannot pay: every "order" lives in memory and is
 * labelled SIMULATED. It is not imported by application code; results from it are rehearsal evidence, never proof of
 * a genuine supplier order.
 */
import { CJ_MIN_NET_PROFIT_CENTS } from "./cjProfitPolicy";
import { SupplierError, type SupplierAdapter, type SupplierOrderPayload, type SupplierOrderStatus } from "./types";

export const SIMULATED_PREFIX = "SIM-";
type SimOrder = { payload: SupplierOrderPayload; status: "CREATED" | "IN_PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED"; tracking: string | null };

export function createSimulatedSupplier(catalog: { vid: string; costCents: number; stock: number }[], freightCents: (units: number) => number) {
  const orders = new Map<string, SimOrder>();
  const byNumber = new Map<string, string>();
  const stock = new Map(catalog.map((c) => [c.vid, c.stock]));
  const find = (vid: string) => { const c = catalog.find((x) => x.vid === vid); if (!c) throw new SupplierError("Unknown variant", "not_found"); return c; };
  const adapter: SupplierAdapter & { advance(id: string): SupplierOrderStatus; paymentsMade: number } = {
    kind: "cj",
    paymentsMade: 0,
    async testConnection() { return { ok: true, message: "SIMULATED supplier (no network, no balance)" }; },
    async searchProducts() { return { items: catalog.map((c) => ({ ref: c.vid, title: `SIMULATED ${c.vid}`, imageUrl: null, costCents: c.costCents, categoryName: null })), total: catalog.length }; },
    async getProductDetail(ref) { const c = find(ref); return { ref, title: `SIMULATED ${ref}`, description: null, images: [], categoryName: null, variants: [{ vid: c.vid, sku: null, name: null, costCents: c.costCents, weightGrams: null, options: {} }] }; },
    async getStock(vid) { find(vid); return [{ vid, warehouse: "SIM", countryCode: "CN", quantity: stock.get(vid) ?? 0 }]; },
    async calculateShipping(p) { p.products.forEach((x) => find(x.vid)); const units = p.products.reduce((a, x) => a + x.quantity, 0); return [{ method: "SIM Packet", costCents: freightCents(units), minDays: 7, maxDays: 12 }]; },
    async createOrder(o) {
      if (!/^PB-BZR-[A-Za-z0-9-]{4,60}$/.test(o.orderNumber)) throw new SupplierError("Invalid PullBid order reference", "blocked");
      if (!o.products.length || o.products.some((x) => !Number.isInteger(x.quantity) || x.quantity < 1)) throw new SupplierError("Invalid order lines", "blocked");
      const existing = byNumber.get(o.orderNumber);
      if (existing) return { supplierOrderId: existing, orderNumber: o.orderNumber, status: orders.get(existing)!.status };
      for (const x of o.products) if ((stock.get(x.vid) ?? 0) < x.quantity) throw new SupplierError("Out of stock", "upstream");
      for (const x of o.products) stock.set(x.vid, (stock.get(x.vid) ?? 0) - x.quantity);
      const id = `${SIMULATED_PREFIX}${orders.size + 1}`;
      orders.set(id, { payload: o, status: "CREATED", tracking: null }); byNumber.set(o.orderNumber, id);
      return { supplierOrderId: id, orderNumber: o.orderNumber, status: "CREATED" };
    },
    async getOrderStatus(id) { const o = orders.get(id); if (!o) throw new SupplierError("Unknown order", "not_found"); return { supplierOrderId: id, status: o.status, trackingNumber: o.tracking, carrier: o.tracking ? "SIMULATED" : null, raw: { simulated: true } }; },
    async cancelOrder(id) {
      const o = orders.get(id); if (!o) throw new SupplierError("Unknown order", "not_found");
      if (o.status === "SHIPPED" || o.status === "DELIVERED") return { success: false };
      if (o.status !== "CANCELLED") for (const x of o.payload.products) stock.set(x.vid, (stock.get(x.vid) ?? 0) + x.quantity);
      o.status = "CANCELLED"; return { success: true };
    },
    advance(id) {
      const o = orders.get(id); if (!o) throw new SupplierError("Unknown order", "not_found");
      const next = { CREATED: "IN_PROCESSING", IN_PROCESSING: "SHIPPED", SHIPPED: "DELIVERED", DELIVERED: "DELIVERED", CANCELLED: "CANCELLED" } as const;
      o.status = next[o.status]; if (o.status === "SHIPPED" && !o.tracking) o.tracking = `SIMTRACK${id.slice(SIMULATED_PREFIX.length)}`;
      return { supplierOrderId: id, status: o.status, trackingNumber: o.tracking, carrier: o.tracking ? "SIMULATED" : null, raw: { simulated: true } };
    },
  };
  return adapter;
}

/** Whether a paid order line may be passed to a supplier: exact cost + allocated freight must leave the Owner floor per unit. */
export function fulfillable(line: { priceCents: number; costCents: number; quantity: number }, orderFreightCents: number, orderUnits: number): boolean {
  const freightShare = Math.ceil((orderFreightCents * line.quantity) / Math.max(1, orderUnits));
  return line.priceCents * line.quantity - line.costCents * line.quantity - freightShare >= CJ_MIN_NET_PROFIT_CENTS * line.quantity;
}
