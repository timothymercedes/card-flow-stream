import { describe, expect, it } from "vitest";
import { advance, exceptionNotice, runAutoFulfillment, type AutoSupplier, type FulfillStore, type OrderForSupplier, type PayOutcome, type Stage, type SupplierOrder, type SupplierState } from "./bazaarAutoFulfill";

const ORDER: OrderForSupplier = { shippingMethod: "CJPacket", recipient: { name: "Pat Buyer", phone: "", address: "1 Main St", city: "Buffalo", province: "NY", zip: "14202", countryCode: "US", country: "United States" }, lines: [{ vid: "V1", quantity: 2 }] };
const so = (over: Partial<SupplierOrder> = {}): SupplierOrder => ({ id: "so1", orderId: "o1", supplierId: "cj", reference: "PB-BZR-BZ-1", stage: "claimed", supplierOrderRef: null, chargeCents: null, quotedCostCents: 1000, ...over });

/** A supplier that behaves like the documented flow: created, confirmed (unpaid), paid, shipped. */
function supplier(over: { stock?: number; status?: string; quote?: { result: number; payRef: string | null; chargeCents: number | null }; pay?: PayOutcome | Error; balance?: number | Error; tracking?: string | null } = {}) {
  const log: string[] = [];
  let status = over.status ?? "CREATED";
  const s: AutoSupplier = {
    balance: async () => { if (over.balance instanceof Error) throw over.balance; return over.balance ?? 50000; },
    stock: async () => over.stock ?? 5,
    place: async (reference) => { log.push(`place ${reference}`); return { supplierOrderRef: "CJ1" }; },
    state: async (): Promise<SupplierState> => ({ status, paymentGroupRef: status === "UNPAID" ? "SD1" : null, trackingNumber: over.tracking ?? null, carrier: over.tracking ? "USPS" : null }),
    confirm: async () => { log.push("confirm"); status = "UNPAID"; },
    quote: async () => { log.push("quote"); return over.quote ?? { result: 0, payRef: "PAY1", chargeCents: 1050 }; },
    pay: async (group, payRef) => { log.push(`pay ${group} ${payRef}`); if (over.pay instanceof Error) throw over.pay; const out = over.pay ?? "paid"; if (out === "paid") status = "UNSHIPPED"; return out; },
  };
  return { s, log, set: (v: string) => { status = v; } };
}

function store(over: { begin?: string; costs?: boolean; reserve?: string; running?: boolean; waiting?: string[]; claim?: string; due?: SupplierOrder[]; fresh?: boolean; confirmFails?: boolean } = {}) {
  const log: string[] = [];
  const st: FulfillStore = {
    confirmCosts: async () => over.costs ?? true,
    running: async () => over.running ?? true,
    waitingOrders: async () => over.waiting ?? [],
    claim: async (id) => { log.push(`claim ${id}`); return over.claim ?? "claimed"; },
    due: async (_limit, stages: Stage[]) => (over.due ?? []).filter((o) => stages.includes(o.stage)),
    beginPlace: async () => over.begin ?? "ok",
    orderFor: async () => ORDER,
    placed: async (id, ref, group) => { log.push(`placed ${id} ${ref} ${group}`); },
    reserve: async (id, cents, payRef) => { log.push(`reserve ${id} ${cents} ${payRef}`); return over.reserve ?? "reserved"; },
    confirmed: async (id) => { if (over.confirmFails) throw new Error("NO_RESERVED_PAYMENT"); log.push(`confirmed ${id}`); },
    refused: async (id, code) => { log.push(`refused ${id} ${code}`); return true; },
    shipped: async (id, carrier, tracking) => { log.push(`shipped ${id} ${carrier} ${tracking}`); },
    delivered: async (id) => { log.push(`delivered ${id}`); },
    attemptFailed: async (id, error) => { log.push(`failed ${id} ${error}`); return false; },
    wait: async (id, minutes) => { log.push(`wait ${id} ${minutes}`); },
    exception: async (id, code) => { log.push(`exception ${id} ${code}`); return true; },
    freshException: async () => over.fresh ?? true,
    notifyStaff: async (orderId, code) => { log.push(`notify ${orderId} ${code}`); },
  };
  return { st, log };
}

describe("automatic supplier fulfillment: one paid order", () => {
  it("requires confirmed costs before placing a supplier order", async () => {
    const sup = supplier(), db = store({ costs: false });
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("costs_unverified");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual(["exception so1 costs_unverified", "notify o1 costs_unverified"]);
  });
  it("insufficient funds stop purchasing before placing anything", async () => {
    const sup = supplier({ balance: 999 }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("insufficient_funds");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual(["exception so1 insufficient_funds", "notify o1 insufficient_funds"]);
  });
  it("an unreadable balance never allows purchasing", async () => {
    const sup = supplier({ balance: new Error("unavailable") }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("funds_unverified");
    expect(sup.log).toEqual([]);
  });
  it("checks funds again against the actual supplier charge before payment", async () => {
    const sup = supplier({ balance: 1000 }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("insufficient_funds");
    expect(sup.log.some(x => x.startsWith("pay"))).toBe(false);
  });
  it("a pause after cost and stock checks prevents placing the order", async () => {
    const sup = supplier(), db = store();
    let checks = 0;
    db.st.beginPlace = async () => ++checks === 1 ? "ok" : "off";
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("off");
    expect(checks).toBe(2);
    expect(sup.log).toEqual([]);
  });
  it("a pause after reservation prevents supplier payment", async () => {
    const sup = supplier(), db = store({ running: false });
    expect(await advance({ store: db.st, supplier: sup.s }, so({ stage: "placed", supplierOrderRef: "CJ1" }))).toBe("off");
    expect(db.log).toContain("reserve so1 1050 PAY1");
    expect(sup.log.some(x => x.startsWith("pay"))).toBe(false);
  });
  it("re-checks stock, places the order, has the exact charge reserved, then pays once and tells no one", async () => {
    const sup = supplier(), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("paid");
    expect(sup.log).toEqual(["place PB-BZR-BZ-1", "confirm", "quote", "pay SD1 PAY1"]);
    expect(db.log).toEqual(["placed so1 CJ1 null", "placed so1 CJ1 SD1", "reserve so1 1050 PAY1", "confirmed so1"]);
  });
  it("a cancelled or refunded order is never sent to the supplier, and staff are told once", async () => {
    const sup = supplier(), db = store({ begin: "order_not_open" });
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("order_not_open");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual(["notify o1 order_not_open"]);
    const again = store({ begin: "order_not_open", fresh: false });
    await advance({ store: again.st, supplier: supplier().s }, so());
    expect(again.log).toEqual([]);
  });
  it("an order paused between being taken and being sent is not sent, and no one is told", async () => {
    const sup = supplier(), db = store({ begin: "off" });
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("off");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual([]);
  });
  it("unavailable inventory: nothing is ordered or paid, and staff are told", async () => {
    const sup = supplier({ stock: 1 }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("inventory_unavailable");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual(["exception so1 inventory_unavailable", "notify o1 inventory_unavailable"]);
  });
  it.each(["price_increase", "over_order_limit", "unprofitable", "pay_not_enabled", "order_not_open", "amount_changed"])("when the database refuses the money (%s), the supplier is never paid and staff are told once", async (answer) => {
    const sup = supplier(), db = store({ reserve: answer });
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe(answer);
    expect(sup.log.some((l) => l.startsWith("pay"))).toBe(false);
    expect(db.log.at(-1)).toBe(`notify o1 ${answer}`);
    const again = store({ reserve: answer, fresh: false });
    await advance({ store: again.st, supplier: supplier().s }, so());
    expect(again.log.some((l) => l.startsWith("notify"))).toBe(false);
  });
  it("while paused the database answers off: nothing is paid and no one is told", async () => {
    const sup = supplier(), db = store({ reserve: "off" });
    expect(await advance({ store: db.st, supplier: sup.s }, so({ stage: "placed", supplierOrderRef: "CJ1" }))).toBe("off");
    expect(sup.log.some((l) => l.startsWith("pay"))).toBe(false);
    expect(db.log.some((l) => l.startsWith("notify"))).toBe(false);
  });
  it("insufficient funds: the reservation is given back and staff are told", async () => {
    const sup = supplier({ pay: "insufficient_funds" }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("insufficient_funds");
    expect(db.log.slice(-2)).toEqual(["refused so1 insufficient_funds", "notify o1 insufficient_funds"]);
    expect(db.log.some((l) => l.startsWith("confirmed"))).toBe(false);
  });
  it("a payment whose outcome is unknown is neither confirmed nor given back", async () => {
    const sup = supplier({ pay: new Error("timeout") }), db = store();
    await expect(advance({ store: db.st, supplier: sup.s }, so())).rejects.toThrow("timeout");
    expect(db.log.some((l) => l.startsWith("confirmed") || l.startsWith("refused"))).toBe(false);
  });
  it("after an unknown outcome, a supplier that shows the order paid is confirmed without paying again", async () => {
    const sup = supplier({ status: "UNSHIPPED" }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so({ stage: "payment_ready", supplierOrderRef: "CJ1", chargeCents: 1050 }))).toBe("paid");
    expect(sup.log).toEqual([]);
    expect(db.log).toEqual(["confirmed so1"]);
  });
  it("an order paid at the supplier without a reservation here is held for a person, never recorded as ours", async () => {
    const sup = supplier({ status: "UNSHIPPED" }), db = store({ confirmFails: true });
    expect(await advance({ store: db.st, supplier: sup.s }, so({ stage: "placed", supplierOrderRef: "CJ1" }))).toBe("paid_outside");
    expect(db.log).toEqual(["exception so1 paid_outside", "notify o1 paid_outside"]);
  });
  it("an order already reserved is paid with the supplier's latest payment reference only", async () => {
    const sup = supplier({ status: "UNPAID" }), db = store({ reserve: "already_reserved" });
    expect(await advance({ store: db.st, supplier: sup.s }, so({ stage: "payment_ready", supplierOrderRef: "CJ1", chargeCents: 1050 }))).toBe("paid");
    expect(sup.log).toEqual(["quote", "pay SD1 PAY1"]);
  });
  it("a supplier that blocks the order before payment is held and never paid", async () => {
    const sup = supplier({ quote: { result: 2, payRef: null, chargeCents: null } }), db = store();
    expect(await advance({ store: db.st, supplier: sup.s }, so())).toBe("supplier_blocked");
    expect(db.log.some((l) => l.startsWith("reserve"))).toBe(false);
  });
  it("tracking: a paid order waits until the supplier ships, then the customer's order is shipped with the tracking number", async () => {
    const db = store();
    expect(await advance({ store: db.st, supplier: supplier({ status: "UNSHIPPED" }).s }, so({ stage: "paid", supplierOrderRef: "CJ1" }))).toBe("waiting_to_ship");
    expect(await advance({ store: db.st, supplier: supplier({ status: "SHIPPED", tracking: "9400111" }).s }, so({ stage: "paid", supplierOrderRef: "CJ1" }))).toBe("shipped");
    expect(await advance({ store: db.st, supplier: supplier({ status: "DELIVERED", tracking: "9400111" }).s }, so({ stage: "shipped", supplierOrderRef: "CJ1" }))).toBe("delivered");
    expect(db.log).toEqual(["wait so1 60", "shipped so1 USPS 9400111", "delivered so1"]);
  });
});

describe("automatic supplier fulfillment: a scheduled run", () => {
  const far = Date.now() + 60_000;
  it("while off or paused nothing is claimed, placed or paid, but paid orders are still followed", async () => {
    const db = store({ running: false, waiting: ["o9"], due: [so({ stage: "placed", supplierOrderRef: "CJ1" }), so({ id: "so2", stage: "paid", supplierOrderRef: "CJ2" })] });
    const sup = supplier({ status: "SHIPPED", tracking: "T1234" });
    const r = await runAutoFulfillment({ store: db.st, supplierFor: async () => sup.s, deadline: far });
    expect(r).toMatchObject({ running: false, claimed: 0, advanced: { shipped: 1 } });
    expect(db.log).toEqual(["shipped so2 USPS T1234"]);
    expect(sup.log).toEqual([]);
  });
  it("orders that need manual approval tell staff once and are counted", async () => {
    const db = store({ waiting: ["o3"], claim: "supplier_not_automatic" });
    const r = await runAutoFulfillment({ store: db.st, supplierFor: async () => null, deadline: far });
    expect(r).toMatchObject({ claimed: 0, manual: 1 });
    expect(db.log).toEqual(["claim o3", "notify o3 supplier_not_automatic"]);
  });
  it("a supplier that does not answer is counted as a failed try, not as a refusal", async () => {
    const db = store({ due: [so({ stage: "placed", supplierOrderRef: "CJ1" })] });
    const broken: AutoSupplier = { ...supplier().s, state: async () => { throw new Error("CJ unavailable (503)"); } };
    const r = await runAutoFulfillment({ store: db.st, supplierFor: async () => broken, deadline: far });
    expect(r.failed).toBe(1);
    expect(db.log).toEqual(["failed so1 CJ unavailable (503)"]);
  });
  it("stops starting new work once the time allowed for the run is used", async () => {
    const db = store({ waiting: ["o1", "o2"], due: [so()] });
    const r = await runAutoFulfillment({ store: db.st, supplierFor: async () => supplier().s, deadline: Date.now() - 1 });
    expect(r).toMatchObject({ claimed: 0, advanced: {} });
    expect(db.log).toEqual([]);
  });
  it("staff notices are plain sentences that never name a price or a supplier account", () => {
    expect(exceptionNotice("BZ-1", "insufficient_funds")).toBe("PB Bazaar order BZ-1 was not paid: the supplier balance is too low. Top up the balance, then let it continue.");
    expect(exceptionNotice("BZ-1", "something_new")).toBe("PB Bazaar order BZ-1 needs a person to look at its fulfillment.");
  });
});
