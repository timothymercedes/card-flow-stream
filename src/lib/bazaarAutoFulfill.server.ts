/**
 * PB Bazaar automatic supplier fulfillment: the database and supplier wiring for src/lib/bazaarAutoFulfill.ts.
 * Nothing here decides money: every step is one of the reviewed database functions in
 * release-candidates/bazaar-auto-fulfillment, and a missing step (the change is not applied yet) means "off".
 * Suppliers are contacted for ordering and paying only from the published site.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { exceptionNotice, MANUAL_CLAIM_ANSWERS, runAutoFulfillment, type AutoSupplier, type FulfillStore, type OrderForSupplier, type RunReport, type Stage, type SupplierOrder } from "./bazaarAutoFulfill";

// The new tables and steps are not in the generated database types until the change is applied.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabaseAdmin as any;
const call = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
};

export function fulfillStore(): FulfillStore {
  return {
    async running() {
      try { const { data, error } = await db().rpc("bazaar_fulfillment_running"); return !error && data === true; } catch { return false; }
    },
    async waitingOrders(limit) {
      const { data: orders } = await db().from("bazaar_orders").select("id").eq("environment", "live").eq("status", "awaiting_fulfillment_approval").not("paid_at", "is", null).order("paid_at", { ascending: true }).limit(60);
      const ids = ((orders ?? []) as { id: string }[]).map((o) => o.id);
      if (!ids.length) return [];
      // Orders already handed to staff are not asked about again on every run.
      const { data: handed } = await db().from("bazaar_fulfillment_exceptions").select("order_id").in("order_id", ids).in("code", [...MANUAL_CLAIM_ANSWERS]);
      const skip = new Set(((handed ?? []) as { order_id: string }[]).map((e) => e.order_id));
      return ids.filter((id) => !skip.has(id)).slice(0, limit);
    },
    async confirmCosts(order) {
      const { data: p, error } = await db().from("bazaar_order_private_details").select("stripe_payment_intent_id, validation_snapshot").eq("order_id", order.orderId).maybeSingle();
      if (error || !p?.stripe_payment_intent_id) return false;
      const costs = p.validation_snapshot?.automation_costs;
      if (!Number.isSafeInteger(costs?.other_cost_cents) || costs.other_cost_cents < 0) return false;
      try {
        const { createStripeClient } = await import("./paymentClients.server");
        const pi = await createStripeClient("live").paymentIntents.retrieve(p.stripe_payment_intent_id, { expand: ["latest_charge.balance_transaction"] });
        const charge = pi.latest_charge;
        if (!pi.livemode || pi.status !== "succeeded" || typeof charge !== "object" || !charge || charge.payment_intent !== pi.id || !charge.paid) return false;
        const fee = charge.balance_transaction;
        if (!fee || typeof fee !== "object" || fee.currency !== "usd" || !Number.isSafeInteger(fee.fee) || fee.fee < 0) return false;
        return await call<boolean>("bazaar_auto_confirm_costs", { _supplier_order_id: order.id, _payment_intent_id: pi.id, _fee_cents: fee.fee });
      } catch { return false; }
    },
    claim: (orderId) => call<string>("bazaar_auto_claim", { _order_id: orderId }),
    beginPlace: (id) => call<string>("bazaar_auto_begin_place", { _supplier_order_id: id }),
    async due(limit, stages: Stage[]) {
      const { data, error } = await db().from("bazaar_supplier_orders").select("id, order_id, supplier_id, reference, stage, supplier_order_ref, charge_cents, quoted_cost_cents")
        .is("held_reason", null).in("stage", stages).lte("next_attempt_at", new Date().toISOString()).order("next_attempt_at", { ascending: true }).limit(limit);
      if (error) return [];
      return ((data ?? []) as Record<string, unknown>[]).map((r): SupplierOrder => ({ id: String(r["id"]), orderId: String(r["order_id"]), supplierId: String(r["supplier_id"]), reference: String(r["reference"]), stage: r["stage"] as Stage,
        supplierOrderRef: typeof r["supplier_order_ref"] === "string" ? r["supplier_order_ref"] : null, chargeCents: typeof r["charge_cents"] === "number" ? r["charge_cents"] : null, quotedCostCents: Number(r["quoted_cost_cents"]) }));
    },
    async orderFor(order): Promise<OrderForSupplier | null> {
      const [{ data: o }, { data: items }, { data: priv }] = await Promise.all([
        db().from("bazaar_orders").select("shipping_name, shipping_line1, shipping_line2, shipping_city, shipping_region, shipping_postal_code, shipping_country, shipping_phone").eq("id", order.orderId).maybeSingle(),
        db().from("bazaar_order_items").select("quantity, bazaar_order_item_fulfillments(supplier_id, supplier_variant_ref)").eq("order_id", order.orderId),
        db().from("bazaar_order_private_details").select("validation_snapshot").eq("order_id", order.orderId).maybeSingle(),
      ]);
      if (!o || !items) return null;
      const lines: { vid: string; quantity: number }[] = [];
      for (const it of items as { quantity: number; bazaar_order_item_fulfillments: unknown }[]) {
        const f = (Array.isArray(it.bazaar_order_item_fulfillments) ? it.bazaar_order_item_fulfillments[0] : it.bazaar_order_item_fulfillments) as { supplier_id?: string; supplier_variant_ref?: string } | null;
        if (!f || f.supplier_id !== order.supplierId || !f.supplier_variant_ref) return null;
        lines.push({ vid: f.supplier_variant_ref, quantity: it.quantity });
      }
      const freight = (priv?.validation_snapshot as { cj_freight?: { method?: unknown } } | null)?.cj_freight;
      return {
        shippingMethod: typeof freight?.method === "string" && freight.method.trim() ? freight.method : null,
        recipient: { name: o.shipping_name, phone: o.shipping_phone ?? "", address: o.shipping_line1, ...(o.shipping_line2 ? { address2: o.shipping_line2 } : {}), city: o.shipping_city, province: o.shipping_region, zip: o.shipping_postal_code, countryCode: "US", country: "United States" },
        lines,
      };
    },
    async placed(id, ref, group) { await call("bazaar_auto_placed", { _supplier_order_id: id, _supplier_order_ref: ref, _payment_group_ref: group }); },
    reserve: (id, cents, payRef) => call<string>("bazaar_auto_reserve_payment", { _supplier_order_id: id, _charge_cents: cents, _payment_ref: payRef }),
    async confirmed(id) { await call("bazaar_auto_payment_confirmed", { _supplier_order_id: id }); },
    refused: async (id, code, detail) => (await call<boolean>("bazaar_auto_payment_refused", { _supplier_order_id: id, _code: code, _detail: detail })) === true,
    async shipped(id, carrier, tracking) { await call("bazaar_auto_shipped", { _supplier_order_id: id, _carrier: carrier.slice(0, 40), _tracking: tracking.slice(0, 80) }); },
    async delivered(id) { await call("bazaar_auto_delivered", { _supplier_order_id: id }); },
    attemptFailed: async (id, error, minutes) => (await call<boolean>("bazaar_auto_attempt_failed", { _supplier_order_id: id, _error: error, _retry_minutes: minutes })) === true,
    async wait(id, minutes) { await call("bazaar_auto_wait", { _supplier_order_id: id, _minutes: minutes }); },
    exception: async (id, code, detail) => (await call<boolean>("bazaar_auto_exception", { _supplier_order_id: id, _code: code, _detail: detail })) === true,
    async freshException(orderId, code) {
      const { data } = await db().from("bazaar_fulfillment_exceptions").select("created_at").eq("order_id", orderId).eq("code", code).is("resolved_at", null).maybeSingle();
      return !!data && Date.now() - Date.parse(data.created_at) < 2 * 60_000;
    },
    async notifyStaff(orderId, code) {
      try {
        const { data: o } = await db().from("bazaar_orders").select("order_number").eq("id", orderId).maybeSingle();
        const { data: staff } = await db().from("user_roles").select("user_id").in("role", ["admin", "owner"]);
        const body = exceptionNotice(o?.order_number ?? "", code);
        for (const uid of new Set(((staff ?? []) as { user_id: string }[]).map((r) => r.user_id))) {
          await db().rpc("notify_user", { _user_id: uid, _type: "order", _category: "orders", _body: body, _link: `/admin/bazaar-orders?order=${orderId}` });
        }
      } catch (e) { console.error("bazaar fulfillment staff notice failed", (e as Error).message); }
    },
  };
}

/** The supplier steps for one supplier, or null when that supplier cannot be ordered from automatically. */
async function supplierFor(supplierId: string, running: boolean): Promise<AutoSupplier | null> {
  const [{ data: s }, { data: a }] = await Promise.all([
    db().from("bazaar_suppliers").select("kind, status, is_demo").eq("id", supplierId).maybeSingle(),
    db().from("bazaar_supplier_automation").select("auto_order, auto_pay").eq("supplier_id", supplierId).maybeSingle(),
  ]);
  if (!s || s.is_demo || s.status !== "connected" || s.kind !== "cj") return null;
  const { createCJAdapterFromEnv } = await import("@/lib/suppliers/cjAdapter.server");
  const cj = await createCJAdapterFromEnv({ minIntervalMs: 1100, automation: { orders: running && a?.auto_order === true, payments: running && a?.auto_pay === true } });
  return {
    balance: async () => (await cj.getBalance()).amountCents,
    stock: async (vid) => (await cj.getStock(vid)).reduce((n, x) => n + x.quantity, 0),
    place: async (reference, order) => ({ supplierOrderRef: (await cj.createOrder({ orderNumber: reference, shippingMethod: order.shippingMethod ?? "", recipient: order.recipient, products: order.lines })).supplierOrderId }),
    state: (ref) => cj.getOrder(ref),
    confirm: (ref) => cj.confirmOrder(ref),
    quote: (group) => cj.generatePayment(group),
    pay: (group, payRef) => cj.payBalance(group, payRef),
  };
}

/** The scheduled run. Away from the published site it does nothing at all, so a preview can never spend. */
export async function runBazaarAutoFulfillment(budgetMs = 45_000): Promise<RunReport | { skipped: "not_live_site" }> {
  const { onLiveSite } = await import("./paymentClients.server");
  if (!onLiveSite()) return { skipped: "not_live_site" };
  const cache = new Map<string, Promise<AutoSupplier | null>>();
  return runAutoFulfillment({
    store: fulfillStore(), deadline: Date.now() + budgetMs,
    supplierFor: (id, running) => { const key = `${id}:${running}`; if (!cache.has(key)) cache.set(key, supplierFor(id, running)); return cache.get(key)!; },
  });
}

/**
 * Called when a payment has just been confirmed: takes the order into automatic fulfillment if that is running.
 * Never throws; any answer but "claimed" means the order waits for manual approval as before.
 */
export async function claimPaidBazaarOrder(orderId: string): Promise<string> {
  try {
    const { data, error } = await db().rpc("bazaar_auto_claim", { _order_id: orderId });
    return error || typeof data !== "string" ? "off" : data;
  } catch { return "off"; }
}

export type CapabilityResult = { canOrder: boolean; canPay: boolean; balanceCents: number | null; detail: string };
/**
 * Asks a supplier, without ordering or paying anything, whether it can take our orders and our payment, and records
 * the answer. Automatic buying and paying can be switched on only after a recent answer said yes.
 */
export async function checkBazaarSupplier(supplierId: string): Promise<CapabilityResult | { error: string }> {
  const { data: s } = await db().from("bazaar_suppliers").select("kind, name, status, is_demo").eq("id", supplierId).maybeSingle();
  if (!s || s.is_demo || s.status !== "connected") return { error: "This supplier is not connected." };
  let result: CapabilityResult;
  if (s.kind === "cj") {
    try {
      const { createCJAdapterFromEnv } = await import("@/lib/suppliers/cjAdapter.server");
      const cj = await createCJAdapterFromEnv();
      const connection = await cj.testConnection();
      if (!connection.ok) result = { canOrder: false, canPay: false, balanceCents: null, detail: "The supplier connection failed, so it cannot take orders." };
      else {
        try {
          const { amountCents } = await cj.getBalance();
          result = amountCents > 0
            ? { canOrder: true, canPay: true, balanceCents: amountCents, detail: "Connected. Orders can be placed and the balance can be read and paid from. Whether this account is allowed to pay from its balance is proven only by the first real payment." }
            : { canOrder: true, canPay: false, balanceCents: 0, detail: "Connected and orders can be placed, but the supplier balance is empty, so nothing can be paid. Add funds at the supplier, then check again." };
        } catch { result = { canOrder: true, canPay: false, balanceCents: null, detail: "Connected and orders can be placed, but the balance could not be read, so payment is not proven." }; }
      }
    } catch { result = { canOrder: false, canPay: false, balanceCents: null, detail: "The supplier connection is not set up, so it cannot take orders." }; }
  } else {
    result = { canOrder: false, canPay: false, balanceCents: null, detail: "This supplier's connection only reads its catalog, stock and shipping prices. It gives no way to place or pay an order, so its orders stay manual." };
  }
  try { await call("bazaar_record_supplier_capability", { _supplier_id: supplierId, _can_order: result.canOrder, _can_pay: result.canPay, _balance_cents: result.balanceCents, _detail: result.detail }); }
  catch { return { error: "The check could not be recorded. Nothing was changed." }; }
  return result;
}
