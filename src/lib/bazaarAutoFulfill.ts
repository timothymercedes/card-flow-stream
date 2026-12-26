/**
 * PB Bazaar automatic supplier fulfillment: the decisions, with no database or supplier code in this file.
 * Owner direction (Dec 25 2026): once a customer has paid, re-check the supplier, place and pay the supplier order,
 * follow the tracking, tell the customer, never buy or pay twice, and tell staff only about exceptions.
 *
 * The database is the authority for every money decision (release-candidates/bazaar-auto-fulfillment): this file
 * may only pay an amount the database reserved for that supplier order, and it never guesses an unknown outcome.
 */

export type Stage = "claimed" | "placed" | "payment_ready" | "paid" | "shipped";
export type SupplierOrder = { id: string; orderId: string; supplierId: string; reference: string; stage: Stage; supplierOrderRef: string | null; chargeCents: number | null; quotedCostCents: number };
export type OrderForSupplier = {
  shippingMethod: string | null;
  recipient: { name: string; phone: string; address: string; address2?: string; city: string; province: string; zip: string; countryCode: string; country: string };
  lines: { vid: string; quantity: number }[];
};
export type SupplierState = { status: string; paymentGroupRef: string | null; trackingNumber: string | null; carrier: string | null };
export type PayOutcome = "paid" | "insufficient_funds" | "restricted" | "not_unpaid";

/** What automatic fulfillment needs from a supplier. A supplier that cannot do all of it is not automatic. */
export interface AutoSupplier {
  balance(): Promise<number>;
  stock(vid: string): Promise<number>;
  /** Idempotent at the supplier by our reference: placing twice returns the same supplier order. */
  place(reference: string, order: OrderForSupplier): Promise<{ supplierOrderRef: string }>;
  state(supplierOrderRef: string): Promise<SupplierState>;
  confirm(supplierOrderRef: string): Promise<void>;
  /** What the supplier will charge. Spends nothing. */
  quote(paymentGroupRef: string): Promise<{ result: number; payRef: string | null; chargeCents: number | null }>;
  /** Throws when the outcome is unknown. */
  pay(paymentGroupRef: string, payRef: string): Promise<PayOutcome>;
}

/** The database steps (each one is a reviewed function; see the release candidate). */
export interface FulfillStore {
  running(): Promise<boolean>;
  confirmCosts(order: SupplierOrder): Promise<boolean>;
  waitingOrders(limit: number): Promise<string[]>;
  claim(orderId: string): Promise<string>;
  due(limit: number, stages: Stage[]): Promise<SupplierOrder[]>;
  /** Asked immediately before an order is sent to a supplier: "ok", "off" (not running) or "order_not_open" (cancelled or refunded). */
  beginPlace(id: string): Promise<string>;
  orderFor(order: SupplierOrder): Promise<OrderForSupplier | null>;
  placed(id: string, supplierOrderRef: string, paymentGroupRef: string | null): Promise<void>;
  reserve(id: string, chargeCents: number, payRef: string): Promise<string>;
  confirmed(id: string): Promise<void>;
  refused(id: string, code: string, detail: string): Promise<boolean>;
  shipped(id: string, carrier: string, tracking: string): Promise<void>;
  delivered(id: string): Promise<void>;
  attemptFailed(id: string, error: string, retryMinutes: number): Promise<boolean>;
  wait(id: string, minutes: number): Promise<void>;
  exception(id: string, code: string, detail: string): Promise<boolean>;
  /** True when the open exception for this order and reason was written just now (so staff are told once). */
  freshException(orderId: string, code: string): Promise<boolean>;
  notifyStaff(orderId: string, body: string): Promise<void>;
}

const PAID_AT_SUPPLIER = new Set(["UNSHIPPED", "PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "COMPLETED"]);
const GONE_AT_SUPPLIER = new Set(["CANCELLED", "CANCELED", "TRASH"]);
/** Claim answers that mean "a person must approve this order by hand". */
export const MANUAL_CLAIM_ANSWERS = ["mixed_suppliers", "supplier_not_automatic", "no_cost_record"] as const;

/** Plain words for staff, one sentence per reason. Customers never see these. */
export const EXCEPTION_NOTICE: Record<string, string> = {
  mixed_suppliers: "has items from more than one supplier and needs manual fulfillment approval.",
  supplier_not_automatic: "comes from a supplier that is not bought automatically and needs manual fulfillment approval.",
  no_cost_record: "has no recorded supplier cost and needs manual fulfillment approval.",
  inventory_unavailable: "could not be bought: the supplier no longer has enough stock. Refund the customer or choose another source.",
  order_incomplete: "could not be sent to the supplier: its shipping method or address is incomplete.",
  supplier_blocked: "was blocked by the supplier before payment and needs a person to look at it.",
  supplier_cancelled: "was cancelled at the supplier and needs a person to look at it.",
  paid_outside: "shows as paid at the supplier, but not by the automation. Check it before anything else is paid.",
  costs_unverified: "has no confirmed payment fee or cost breakdown and was not purchased automatically.",
  funds_unverified: "has an unreadable supplier balance and was not purchased automatically.",
  insufficient_funds: "was not paid: the supplier balance is too low. Top up the balance, then let it continue.",
  payment_restricted: "was not paid: the supplier does not allow balance payment for this account.",
  pay_not_enabled: "is placed at the supplier and waits for payment: automatic paying is off or not verified for this supplier.",
  over_order_limit: "was not paid: the supplier charge is above the per-order spending limit.",
  over_daily_limit: "is waiting: the 24-hour supplier spending limit is reached.",
  price_increase: "was not paid: the supplier price went up since checkout.",
  unprofitable: "was not paid: paying the supplier would leave less than the minimum profit.",
  amount_changed: "was not paid: the supplier changed the amount after a payment was started.",
  order_not_open: "was stopped: the customer's order was cancelled or refunded. Nothing more is ordered or paid; cancel anything already placed at the supplier.",
  fulfillment_failed: "could not be completed: the supplier did not answer after several tries.",
};
export const exceptionNotice = (orderNumber: string, code: string) => `PB Bazaar order ${orderNumber} ${EXCEPTION_NOTICE[code] ?? "needs a person to look at its fulfillment."}`;

type Deps = { store: FulfillStore; supplier: AutoSupplier };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function hold(d: Deps, o: SupplierOrder, code: string, detail: string): Promise<string> {
  if (await d.store.exception(o.id, code, detail)) await d.store.notifyStaff(o.orderId, code);
  return code;
}

/** Moves one supplier order forward by as much as is safe right now. Returns what happened (for the run report). */
export async function advance(d: Deps, o: SupplierOrder): Promise<string> {
  let ref = o.supplierOrderRef;
  const balanceEnough = async (needed: number) => {
    try {
      const available = await d.supplier.balance();
      if (!Number.isSafeInteger(available) || available < 0) return "funds_unverified";
      return available >= needed ? null : "insufficient_funds";
    } catch { return "funds_unverified"; }
  };
  if (o.stage === "claimed") {
    // The database decides, at this moment, whether the customer's order may still be sent to a supplier.
    const go = await d.store.beginPlace(o.id);
    if (go !== "ok") {
      if (go !== "off" && await d.store.freshException(o.orderId, go)) await d.store.notifyStaff(o.orderId, go);
      return go;
    }
    if (!await d.store.confirmCosts(o)) return hold(d, o, "costs_unverified", "The paid order's processing fee or cost breakdown could not be confirmed. Nothing was ordered.");
    const funds = await balanceEnough(o.quotedCostCents);
    if (funds) return hold(d, o, funds, "The supplier's available funds do not cover the recorded cost, or its balance could not be confirmed. Nothing was ordered.");
    const order = await d.store.orderFor(o);
    if (!order || !order.shippingMethod || !order.lines.length) return hold(d, o, "order_incomplete", "The order's shipping method, address or supplier item is missing.");
    // Re-check the supplier's stock now, not at checkout time.
    for (const line of order.lines) {
      if ((await d.supplier.stock(line.vid)) < line.quantity) return hold(d, o, "inventory_unavailable", "The supplier no longer has enough stock for this order.");
    }
    // Stock and fee reads take time: recheck the emergency pause at the actual purchase boundary.
    const beforePlace = await d.store.beginPlace(o.id);
    if (beforePlace !== "ok") return beforePlace;
    ref = (await d.supplier.place(o.reference, order)).supplierOrderRef;
    if (!ref) throw new Error("The supplier returned no order number");
    await d.store.placed(o.id, ref, null);
  }
  if (!ref) throw new Error("The supplier order number is missing");

  if (o.stage === "claimed" || o.stage === "placed" || o.stage === "payment_ready") {
    let state = await d.supplier.state(ref);
    if (GONE_AT_SUPPLIER.has(state.status)) return hold(d, o, "supplier_cancelled", "The supplier shows this order as cancelled.");
    if (PAID_AT_SUPPLIER.has(state.status)) {
      // The supplier already has the money. That is ours only if the database reserved it.
      try { await d.store.confirmed(o.id); return "paid"; }
      catch { return hold(d, o, "paid_outside", "The supplier shows this order as paid, but no payment was reserved for it here."); }
    }
    if (state.status !== "UNPAID") { await d.supplier.confirm(ref); state = await d.supplier.state(ref); }
    if (state.status !== "UNPAID" || !state.paymentGroupRef) throw new Error(`The supplier order is not ready for payment (${state.status})`);
    await d.store.placed(o.id, ref, state.paymentGroupRef);

    const quote = await d.supplier.quote(state.paymentGroupRef);
    if (quote.result === 5 || quote.result === 9) throw new Error("The supplier is recalculating the payment");
    if (quote.result !== 0 || !quote.payRef || !quote.chargeCents) return hold(d, o, "supplier_blocked", `The supplier blocked this order before payment (answer ${quote.result}).`);

    if (!await d.store.confirmCosts(o)) return hold(d, o, "costs_unverified", "The paid order's processing fee or cost breakdown could not be confirmed. Nothing was paid to the supplier.");
    const funds = await balanceEnough(quote.chargeCents);
    if (funds) return hold(d, o, funds, "The supplier's available funds do not cover its confirmed charge, or its balance could not be confirmed. Nothing was paid.");

    // The only way to a payment: the database reserves exactly this amount for exactly this supplier order.
    const answer = await d.store.reserve(o.id, quote.chargeCents, quote.payRef);
    if (answer === "already_paid") return "paid";
    if (answer !== "reserved" && answer !== "already_reserved") {
      if (answer !== "off" && await d.store.freshException(o.orderId, answer)) await d.store.notifyStaff(o.orderId, answer);
      return answer;
    }
    if (!await d.store.running()) return "off";
    const outcome = await d.supplier.pay(state.paymentGroupRef, quote.payRef);
    if (outcome === "paid") { await d.store.confirmed(o.id); return "paid"; }
    if (outcome === "not_unpaid") {
      const now = await d.supplier.state(ref);
      if (PAID_AT_SUPPLIER.has(now.status)) { await d.store.confirmed(o.id); return "paid"; }
      throw new Error(`The supplier refused the payment and shows the order as ${now.status}`);
    }
    const code = outcome === "insufficient_funds" ? "insufficient_funds" : "payment_restricted";
    if (await d.store.refused(o.id, code, outcome === "insufficient_funds" ? "The supplier balance is too low to pay this order." : "The supplier does not allow balance payment for this account.")) await d.store.notifyStaff(o.orderId, code);
    return code;
  }

  const state = await d.supplier.state(ref);
  if (o.stage === "paid") {
    if (GONE_AT_SUPPLIER.has(state.status)) return hold(d, o, "supplier_cancelled", "The supplier cancelled this order after it was paid.");
    if ((state.status === "SHIPPED" || state.status === "DELIVERED") && state.trackingNumber) {
      await d.store.shipped(o.id, state.carrier ?? "Carrier", state.trackingNumber);
      return "shipped";
    }
    await d.store.wait(o.id, 60);
    return "waiting_to_ship";
  }
  if (state.status === "DELIVERED" || state.status === "COMPLETED") { await d.store.delivered(o.id); return "delivered"; }
  await d.store.wait(o.id, 360);
  return "in_transit";
}

export type RunReport = { running: boolean; claimed: number; manual: number; advanced: Record<string, number>; failed: number };

/**
 * One scheduled run. While automatic buying is off or paused nothing is claimed, placed or paid; orders the supplier
 * already holds paid are still followed, so customers keep getting their tracking.
 */
export async function runAutoFulfillment(p: { store: FulfillStore; supplierFor: (supplierId: string, withPayments: boolean) => Promise<AutoSupplier | null>; deadline: number; now?: () => number }): Promise<RunReport> {
  const now = p.now ?? Date.now;
  const report: RunReport = { running: await p.store.running(), claimed: 0, manual: 0, advanced: {}, failed: 0 };
  if (report.running) {
    for (const orderId of await p.store.waitingOrders(20)) {
      if (now() > p.deadline) break;
      const answer = await p.store.claim(orderId);
      if (answer === "claimed") report.claimed++;
      else if ((MANUAL_CLAIM_ANSWERS as readonly string[]).includes(answer)) {
        report.manual++;
        if (await p.store.freshException(orderId, answer)) await p.store.notifyStaff(orderId, answer);
      }
    }
  }
  const stages: Stage[] = report.running ? ["claimed", "placed", "payment_ready", "paid", "shipped"] : ["paid", "shipped"];
  for (const order of await p.store.due(20, stages)) {
    if (now() > p.deadline) break;
    try {
      const supplier = await p.supplierFor(order.supplierId, report.running);
      const result = supplier ? await advance({ store: p.store, supplier }, order) : await hold({ store: p.store, supplier: null as never }, order, "supplier_not_automatic", "This supplier cannot be ordered from automatically.");
      report.advanced[result] = (report.advanced[result] ?? 0) + 1;
    } catch (e) {
      report.failed++;
      // Unknown outcome or a supplier that did not answer: nothing is assumed. Try again later, a little slower each time.
      if (await p.store.attemptFailed(order.id, message(e), 10)) await p.store.notifyStaff(order.orderId, "fulfillment_failed");
    }
  }
  return report;
}
