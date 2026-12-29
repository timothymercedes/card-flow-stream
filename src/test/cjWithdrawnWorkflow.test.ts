import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb } from "./helpers/memoryDb";

/**
 * One published CJ product followed through its whole life, on stand-ins only (no CJ, no database, no
 * Stripe): CJ outage -> nothing changes; CJ answers again -> re-checked and still on sale; CJ withdraws
 * it -> off sale once, never asked about again; and a shopper who reaches checkout first is refused
 * before any order, stock hold or payment exists.
 */
const verifyAddress = vi.hoisted(() => vi.fn());
vi.mock("@/lib/easypost.server", () => ({ validateEasyPostAddress: verifyAddress }));
const h = vi.hoisted(() => ({ db: null as any, cj: null as any, stripe: null as any, stripeCalls: 0, taxDecision: null as any, taxAsked: [] as any[] }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return h.db; } }));
vi.mock("@/lib/suppliers/cjAdapter.server", () => ({ createCJAdapterFromEnv: async () => h.cj }));
vi.mock("@/lib/paymentClients.server", () => ({ createStripeClient: () => { h.stripeCalls++; if (!h.stripe) throw new Error("Stripe must not be reached"); return h.stripe; }, getStripeErrorMessage: (e: unknown) => String(e) }));
vi.mock("@/lib/stripeOwnership", () => ({ resolveOwnedCustomer: async () => "cus_test" }));

import { runHostedTick } from "@/lib/suppliers/cjHostedWorker.server";
import { startBazaarCheckout } from "@/lib/bazaarCheckout.server";
import { landedPrice } from "@/lib/suppliers/cjImport";

const SUP = "sup-cj", STORE = "store-1", P = "11111111-1111-4111-8111-111111111111", PID = "cj-pid-1";
const V1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", V2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const ORDER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const rule = { scope: "default", markup_percent: 30, markup_fixed_cents: 0, min_profit_cents: 200, min_margin_percent: 0, fee_percent: 2.9, fee_fixed_cents: 30, shipping_cost_cents: 0, other_cost_cents: 0, round_to_cents: 1 };
const COST = 500, SHIP = 300, PRICE = landedPrice(COST, SHIP, rule as never).priceCents;
const T0 = Date.parse("2026-12-05T12:00:00Z"), hours = (n: number) => n * 3600_000;
const GONE = () => Object.assign(new Error("Product has been removed from shelves, pid:cj-pid-1"), { code: "upstream", retryable: false });
const OUTAGE = () => Object.assign(new Error("CJ unavailable (502)"), { code: "upstream", retryable: true });
const RATE = () => Object.assign(new Error("CJ rate limit"), { code: "rate_limited", retryable: true });

function world() {
  const checked = new Date(T0 - hours(30)).toISOString();
  const db = memoryDb({
    bazaar_suppliers: [{ id: SUP, name: "CJdropshipping", kind: "cj", is_demo: false }],
    bazaar_stores: [{ id: STORE, slug: "pb-bazaar-direct", status: "active" }],
    bazaar_scan_coordinator: [{ supplier_id: SUP, last_error: null, last_run_at: null }],
    bazaar_pricing_rules: [rule],
    bazaar_products: [{ id: P, title: "Desk lamp", images: ["i"], status: "published", store_id: STORE }],
    bazaar_product_variants: [V1, V2].map((id) => ({ id, product_id: P, price_cents: PRICE, quantity: 9, is_active: true, options: { Color: id === V1 ? "Black" : "White" } })),
    bazaar_supplier_product_links: [V1, V2].map((v, i) => ({ id: `link-${i + 1}`, supplier_id: SUP, product_id: P, variant_id: v, supplier_item_ref: PID, supplier_sku: `vid-${i + 1}`, review_status: "approved", sync_status: "ok", last_synced_at: checked, created_at: checked, price_override_cents: null })),
    bazaar_supplier_events: [], bazaar_scan_outcomes: [], bazaar_backfill_queue: [], bazaar_orders: [],
  }, {
    expand: {
      bazaar_supplier_product_links: (r, t) => ({ ...r, bazaar_products: t["bazaar_products"]!.find((p) => p["id"] === r["product_id"]), bazaar_suppliers: t["bazaar_suppliers"]!.find((s) => s["id"] === r["supplier_id"]) }),
      bazaar_product_variants: (r, t) => { const p = t["bazaar_products"]!.find((x) => x["id"] === r["product_id"])!; return { ...r, bazaar_products: { ...p, bazaar_stores: t["bazaar_stores"]!.find((s) => s["id"] === p["store_id"]) } }; },
    },
    rpc: (fn, a) => {
      if (fn === "bazaar_acquire_scan_lease") return [{ checkpoint: { cursor: { catIndex: 0, page: 1, offset: 0, done: true }, totals: {}, categoriesTotal: 1, categories: [{ id: "c", name: "N", parent: "P", top: "T", topId: "t" }] } }];
      if (fn === "bazaar_save_scan_progress") { const c = db.tables["bazaar_scan_coordinator"]![0]!; if (a["p_release"]) { c["last_error"] = a["p_error"] ?? null; c["last_run_at"] = new Date().toISOString(); } return true; }
      // The Owner's state register (database rule): what the tax answer means for this state.
      if (fn === "tax_checkout_decision") { h.taxAsked.push(a); return h.taxDecision; }
      return null;
    },
  });
  const baseFrom = db.from;
  db.from = (table: string) => {
    const query = baseFrom(table);
    if (table === "bazaar_orders") {
      const insert = query.insert;
      query.insert = (payload: any) => insert({ ...payload, id: ORDER });
    }
    return query;
  };
  const mode = { detail: "ok" as "ok" | "gone" | "outage", quote: "ok" as "ok" | "outage" | "rate" };
  const made: string[] = [];
  const quotes: any[] = [];
  const cj = {
    getCategories: async () => [],
    searchProducts: async () => ({ items: [], total: 0 }),
    getProductDetail: async (ref: string) => { made.push("detail"); if (mode.detail === "gone") throw GONE(); if (mode.detail === "outage") throw OUTAGE(); return { ref, title: "Desk lamp", description: "", images: ["i"], categoryName: null, variants: [1, 2].map((n) => ({ vid: `vid-${n}`, sku: null, name: null, costCents: COST, weightGrams: null, options: {} })) }; },
    getInventoryByPid: async () => { made.push("inventory"); return [1, 2].map((n) => ({ vid: `vid-${n}`, byCountry: { US: 0, CN: 40 } })); },
    getStock: async (vid: string) => { made.push("stock"); return [{ vid, warehouse: null, countryCode: "CN", quantity: 40 }]; },
    calculateShipping: async (input: any) => { made.push("quote"); quotes.push(input); if (mode.quote === "outage") throw OUTAGE(); if (mode.quote === "rate") throw RATE(); return [{ method: "CJPacket", costCents: SHIP, minDays: 7, maxDays: 12 }]; },
  };
  h.db = db; h.cj = cj; h.stripe = null; h.stripeCalls = 0; h.taxDecision = { action: "collect", reason: "registered" }; h.taxAsked = [];
  const state = () => ({ product: db.tables["bazaar_products"]![0]!["status"], links: db.tables["bazaar_supplier_product_links"]!.map((l) => `${l["review_status"]}/${l["sync_status"]}`), active: db.tables["bazaar_product_variants"]!.map((v) => v["is_active"]) });
  const frozen = () => ["bazaar_products", "bazaar_product_variants", "bazaar_supplier_product_links", "bazaar_supplier_events"].map(db.snapshot).join("|");
  const tick = () => runHostedTick(db as never, { budgetMs: 50_000, cj: cj as never }) as Promise<Record<string, unknown>>;
  const buy = (quantity = 1) => startBazaarCheckout({ userId: "u-1", email: "b@example.com", environment: "sandbox", source: "buy_now", items: [{ variantId: V1, quantity }], address: { name: "Pat Buyer", line1: "1 Main St", city: "Albany", state: "NY", postalCode: "12207", country: "US" }, returnOrigin: "https://pullbidlive.com" });
  return { db, mode, made, quotes, state, frozen, tick, buy };
}

beforeEach(() => { verifyAddress.mockReset().mockResolvedValue({ validation_results: { is_valid: true } }); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("a published CJ product: outage, recovery and withdrawal", () => {
  it("CJ is down when the product is re-checked: nothing about the product changes and it is not taken off sale", async () => {
    const w = world(); w.mode.detail = "outage";
    const before = w.frozen();
    const r = await w.tick();
    expect(r).toMatchObject({ hidden: 0, published: 0, quotaPaused: false });
    expect(w.frozen()).toBe(before);
    expect(w.state()).toEqual({ product: "published", links: ["approved/ok", "approved/ok"], active: [true, true] });
  });

  it.each(["outage", "rate"] as const)("CJ answers the product but the shipping quote fails (%s): no option is rejected and the product stays on sale", async (kind) => {
    const w = world(); w.mode.quote = kind;
    const before = w.frozen();
    const r = await w.tick();
    expect(r).toMatchObject({ hidden: 0 });
    expect(w.frozen()).toBe(before);
  });

  it("when CJ answers again the same product is re-checked, stays approved and gets a fresh check time", async () => {
    const w = world(); w.mode.detail = "outage";
    await w.tick();
    w.mode.detail = "ok"; vi.setSystemTime(T0 + 60_000);
    const r = await w.tick();
    expect(r).toMatchObject({ published: 1, hidden: 0, error: null });
    expect(w.state()).toEqual({ product: "published", links: ["approved/ok", "approved/ok"], active: [true, true] });
    for (const l of w.db.tables["bazaar_supplier_product_links"]!) expect(l["last_synced_at"]).toBe(new Date(T0 + 60_000).toISOString());
    expect(w.db.tables["bazaar_product_variants"]!.map((v) => v["quantity"])).toEqual([40, 40]);
  });

  it("CJ withdraws the product: every option is switched off, the product is paused, one history line is written, and it is never asked about again", async () => {
    const w = world(); w.mode.detail = "gone";
    const r = await w.tick();
    expect(r).toMatchObject({ hidden: 1, error: null });
    expect(w.state()).toEqual({ product: "paused", links: ["rejected/discontinued", "rejected/discontinued"], active: [false, false] });
    expect(w.db.tables["bazaar_product_variants"]!.map((v) => v["quantity"])).toEqual([0, 0]);
    const events = w.db.tables["bazaar_supplier_events"]!;
    expect(events).toHaveLength(1);
    expect(events[0]!["details"]).toMatchObject({ reason: "discontinued", options: 2, found_by: "scan" });
    expect(w.db.tables["bazaar_products"]).toHaveLength(1); // nothing deleted
    const asked = w.made.filter((x) => x === "detail").length;
    for (const minute of [1, 2, 3]) { vi.setSystemTime(T0 + minute * 60_000); await w.tick(); }
    expect(w.made.filter((x) => x === "detail").length).toBe(asked);
    expect(events).toHaveLength(1);
  });

  it("a shopper reaches checkout after CJ withdrew the product but before the scan noticed: refused with a plain reason, product taken off sale, no order and no payment", async () => {
    const w = world(); w.mode.detail = "gone";
    const r = await w.buy();
    expect(r).toEqual({ error: '"{{title}}" is no longer offered by the supplier and has been removed. No payment was taken.', vars: { title: "Desk lamp" } });
    expect(w.state()).toEqual({ product: "paused", links: ["rejected/discontinued", "rejected/discontinued"], active: [false, false] });
    expect(w.db.tables["bazaar_supplier_events"]![0]!["details"]).toMatchObject({ reason: "discontinued", found_by: "checkout" });
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
    expect(h.stripeCalls).toBe(0);
    // A second attempt is stopped by the catalog itself, without asking CJ again.
    const calls = w.made.length;
    expect(await w.buy()).toEqual({ error: "One of these items is no longer available. Review your selection." });
    expect(w.made.length).toBe(calls);
    // And the scan has nothing left to do for it.
    await w.tick();
    expect(w.db.tables["bazaar_supplier_events"]).toHaveLength(1);
  });

  it("CJ is down at checkout: the shopper is asked to try again, nothing is taken off sale, no order and no payment", async () => {
    const w = world(); w.mode.detail = "outage";
    const before = w.frozen();
    const r = await w.buy();
    expect(r).toEqual({ error: "We couldn't confirm live stock and shipping with our supplier. Please try again shortly." });
    expect(w.frozen()).toBe(before);
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
    expect(h.stripeCalls).toBe(0);
  });

  it("an option that is not approved and freshly verified cannot be bought even when CJ still sells it", async () => {
    const w = world();
    w.db.tables["bazaar_supplier_product_links"]![0]!["sync_status"] = "discontinued";
    expect(await w.buy()).toEqual({ error: "One of these items is waiting for review and can't be bought right now." });
    expect(w.made).toEqual([]);
    expect(h.stripeCalls).toBe(0);
  });

  it("revalidates CJ detail, stock and US shipping before one simulated checkout without any supplier order", async () => {
    const w = world();
    const sessions: any[] = [];
    h.stripe = {
      tax: { calculations: { create: async () => ({ id: "taxcalc_cj", tax_amount_exclusive: 80, tax_breakdown: [{}] }) } },
      checkout: { sessions: { create: async (params: any) => {
        sessions.push(params);
        const amountTotal = params.line_items.reduce((n: number, line: any) => n + line.quantity * line.price_data.unit_amount, 0);
        return { id: "cs_test_cj", livemode: false, amount_total: amountTotal, currency: "usd", created: params.expires_at - 1800, expires_at: params.expires_at, client_secret: "secret_test" };
      } } },
    };
    const result = await w.buy();
    expect(result).toEqual({ clientSecret: "secret_test", orderId: ORDER });
    expect(w.made).toEqual(["detail", "stock", "quote"]);
    expect(w.quotes).toEqual([{ startCountryCode: "CN", endCountryCode: "US", zip: "12207", products: [{ vid: "vid-1", quantity: 1 }] }]);
    expect(w.db.tables["bazaar_orders"]![0]).toMatchObject({ environment: "sandbox", subtotal_cents: PRICE, shipping_cents: 0, tax_cents: 80, total_cents: PRICE + 80 });
    expect(w.db.tables["bazaar_order_item_fulfillments"]![0]).toMatchObject({ supplier_id: SUP, supplier_product_ref: PID, supplier_variant_ref: "vid-1", supplier_unit_cost_cents: COST, supplier_shipping_cents: SHIP });
    expect(w.db.tables["bazaar_order_private_details"]![0]["validation_snapshot"]["lines"][0]).toMatchObject({ variant_id: V1, qty: 1, unit: PRICE, item_cost: COST, ship: SHIP });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]["payment_intent_data"]["metadata"]).toEqual({ bazaar_order_id: ORDER });
    expect(h.stripeCalls).toBe(1);
    expect(w.db.tables["bazaar_orders"]).toHaveLength(1);
  });
});

describe("PB Bazaar sales tax follows the Owner's state register", () => {
  it("asks the register with the tax service's answer for the delivery state, as a test payment here", async () => {
    const w = world(); allowMockCheckout();
    expect(await w.buy()).toMatchObject({ orderId: ORDER });
    expect(h.taxAsked).toHaveLength(1);
    expect(h.taxAsked[0]).toMatchObject({ _code: "NY", _provider_collecting: true, _tax_cents: 80, _environment: "sandbox", _record: true });
    expect(String(h.taxAsked[0]["_order_ref"])).toMatch(/^bazaar:[0-9a-f-]{36}$/);
  });
  it("a state the register blocks stops checkout before any order, stock hold or payment form", async () => {
    const w = world(); allowMockCheckout(); h.taxDecision = { action: "block", reason: "unknown_obligation" };
    expect(await w.buy()).toEqual({ error: "Sales tax is not set up for this delivery address yet, so this payment cannot start. No payment was taken." });
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
  });
  it("an unclear register answer stops checkout the same way", async () => {
    const w = world(); allowMockCheckout(); h.taxDecision = null;
    expect("error" in (await w.buy())).toBe(true);
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
  });
  it("tax worked out for a state the register says is not collected in is a disagreement, never a sale", async () => {
    const w = world(); allowMockCheckout(); h.taxDecision = { action: "allow_no_tax", reason: "no_obligation: recorded reason" };
    expect("error" in (await w.buy())).toBe(true); // the tax service answered $0.80
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
  });
  it("a state with no obligation and a $0 answer sells without tax", async () => {
    const w = world(); allowMockCheckout(); h.taxDecision = { action: "allow_no_tax", reason: "no_obligation: recorded reason" };
    h.stripe.tax.calculations.create = async () => ({ id: "taxcalc_zero", tax_amount_exclusive: 0, tax_breakdown: [{ amount: 0, taxability_reason: "not_collecting" }] });
    expect(await w.buy()).toMatchObject({ orderId: ORDER });
    expect(h.taxAsked[0]).toMatchObject({ _provider_collecting: false, _tax_cents: 0 });
    expect(w.db.tables["bazaar_orders"]![0]).toMatchObject({ tax_cents: 0, environment: "sandbox" });
  });
});

function allowMockCheckout() {
  h.stripe = {
    tax: { calculations: { create: async () => ({ id: "taxcalc_exact_freight", tax_amount_exclusive: 80, tax_breakdown: [{}] }) } },
    checkout: { sessions: { create: async (params: any) => ({ id: "cs_test_exact_freight", livemode: false, amount_total: params.line_items.reduce((sum: number, line: any) => sum + line.quantity * line.price_data.unit_amount, 0), currency: "usd", created: params.expires_at - 1800, expires_at: params.expires_at, client_secret: "test-only-secret" }) } },
  };
}
describe("Exact CJ freight before any payment — server rehearsal only", () => {
  it("quotes all actual cart quantities together and records exact freight once", async () => {
    const w = world(); allowMockCheckout(); h.cj.createOrder = vi.fn();
    h.cj.calculateShipping = async (input: any) => { w.quotes.push(input); return [{ method: "CJPacket", costCents: 502, minDays: 7, maxDays: 12 }]; };
    expect(await startBazaarCheckout({ userId: "u-1", email: "b@example.com", environment: "sandbox", source: "cart", items: [{ variantId: V1, quantity: 1 }, { variantId: V2, quantity: 2 }], address: { name: "Pat Buyer", line1: "1 Main St", city: "Albany", state: "NY", postalCode: "12207", country: "US" }, returnOrigin: "https://pullbidlive.com" })).toEqual({ clientSecret: "test-only-secret", orderId: ORDER });
    expect(w.quotes).toEqual([{ startCountryCode: "CN", endCountryCode: "US", zip: "12207", products: [{ vid: "vid-1", quantity: 1 }, { vid: "vid-2", quantity: 2 }] }]);
    const details = w.db.tables["bazaar_order_private_details"]![0]!;
    expect(details["landed_cost_cents"]).toBe(2002);
    expect(details["validation_snapshot"]["cj_freight"]).toMatchObject({ method: "CJPacket", cost_cents: 502 });
    expect(details["validation_snapshot"]["lines"].map((x: any) => x.freight_total_cents)).toEqual([168, 334]);
    expect(w.db.tables["bazaar_orders"]![0]).toMatchObject({ shipping_cents: 0, subtotal_cents: PRICE * 3 });
    expect(h.cj.createOrder).not.toHaveBeenCalled();
  });
  it("refuses a missing whole-order quote before tax, inventory or payment", async () => {
    const w = world(); h.cj.calculateShipping = async (input: any) => { w.quotes.push(input); return []; };
    expect(await w.buy(2)).toEqual({ error: "Shipping for this order couldn't be confirmed. No payment was taken." });
    expect(w.quotes[0].products).toEqual([{ vid: "vid-1", quantity: 2 }]); expect(h.stripeCalls).toBe(0); expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
  });
  it("refuses confirmed whole-order costs below the profit floor without changing listed prices", async () => {
    const w = world(); h.cj.calculateShipping = async () => [{ method: "CJPacket", costCents: 2000 }];
    expect(await w.buy(2)).toMatchObject({ error: expect.stringContaining("price") }); expect(h.stripeCalls).toBe(0); expect(w.db.tables["bazaar_orders"]).toHaveLength(0);
    expect(w.db.tables["bazaar_product_variants"]![0]!["price_cents"]).toBe(PRICE);
  });
});

// Address verification is a real prerequisite; provider stand-ins above cannot bypass it.
describe("Bazaar refuses unverified delivery before any supplier/payment work", () => {
  it("refuses a carrier rejection without an order or stock change", async () => {
    const w = world(); const before = w.frozen();
    verifyAddress.mockResolvedValue({ validation_results: { is_valid: false } });
    expect(await w.buy()).toMatchObject({ error: expect.stringContaining("could not verify") });
    expect(w.frozen()).toBe(before); expect(w.made).toEqual([]);
    expect(w.db.tables["bazaar_orders"]).toHaveLength(0); expect(h.stripeCalls).toBe(0);
  });
  it("refuses an outage rather than attempting payment", async () => {
    const w = world(); verifyAddress.mockRejectedValue(new Error("offline"));
    expect(await w.buy()).toMatchObject({ error: expect.stringContaining("unavailable") });
    expect(w.made).toEqual([]); expect(h.stripeCalls).toBe(0);
  });
});
