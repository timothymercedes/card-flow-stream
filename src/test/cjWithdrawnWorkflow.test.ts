import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb } from "./helpers/memoryDb";

/**
 * One published CJ product followed through its whole life, on stand-ins only (no CJ, no database, no
 * Stripe): CJ outage -> nothing changes; CJ answers again -> re-checked and still on sale; CJ withdraws
 * it -> off sale once, never asked about again; and a shopper who reaches checkout first is refused
 * before any order, stock hold or payment exists.
 */
const h = vi.hoisted(() => ({ db: null as any, cj: null as any, stripeCalls: 0 }));
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return h.db; } }));
vi.mock("@/lib/suppliers/cjAdapter.server", () => ({ createCJAdapterFromEnv: async () => h.cj }));
vi.mock("@/lib/stripe.server", () => ({ createStripeClient: () => { h.stripeCalls++; throw new Error("Stripe must not be reached"); }, getStripeErrorMessage: (e: unknown) => String(e) }));

import { runHostedTick } from "@/lib/suppliers/cjHostedWorker.server";
import { startBazaarCheckout } from "@/lib/bazaarCheckout.server";
import { landedPrice } from "@/lib/suppliers/cjImport";

const SUP = "sup-cj", STORE = "store-1", P = "11111111-1111-4111-8111-111111111111", PID = "cj-pid-1";
const V1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", V2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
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
      return null;
    },
  });
  const mode = { detail: "ok" as "ok" | "gone" | "outage", quote: "ok" as "ok" | "outage" | "rate" };
  const made: string[] = [];
  const cj = {
    getCategories: async () => [],
    searchProducts: async () => ({ items: [], total: 0 }),
    getProductDetail: async (ref: string) => { made.push("detail"); if (mode.detail === "gone") throw GONE(); if (mode.detail === "outage") throw OUTAGE(); return { ref, title: "Desk lamp", description: "", images: ["i"], categoryName: null, variants: [1, 2].map((n) => ({ vid: `vid-${n}`, sku: null, name: null, costCents: COST, weightGrams: null, options: {} })) }; },
    getInventoryByPid: async () => { made.push("inventory"); return [1, 2].map((n) => ({ vid: `vid-${n}`, byCountry: { US: 0, CN: 40 } })); },
    getStock: async (vid: string) => { made.push("stock"); return [{ vid, warehouse: null, countryCode: "CN", quantity: 40 }]; },
    calculateShipping: async () => { made.push("quote"); if (mode.quote === "outage") throw OUTAGE(); if (mode.quote === "rate") throw RATE(); return [{ method: "CJPacket", costCents: SHIP, minDays: 7, maxDays: 12 }]; },
  };
  h.db = db; h.cj = cj; h.stripeCalls = 0;
  const state = () => ({ product: db.tables["bazaar_products"]![0]!["status"], links: db.tables["bazaar_supplier_product_links"]!.map((l) => `${l["review_status"]}/${l["sync_status"]}`), active: db.tables["bazaar_product_variants"]!.map((v) => v["is_active"]) });
  const frozen = () => ["bazaar_products", "bazaar_product_variants", "bazaar_supplier_product_links", "bazaar_supplier_events"].map(db.snapshot).join("|");
  const tick = () => runHostedTick(db as never, { budgetMs: 50_000, cj: cj as never }) as Promise<Record<string, unknown>>;
  const buy = () => startBazaarCheckout({ userId: "u-1", email: "b@example.com", source: "buy_now", items: [{ variantId: V1, quantity: 1 }], address: { name: "Pat Buyer", line1: "1 Main St", city: "Albany", state: "NY", postalCode: "12207", country: "US" }, returnOrigin: "https://pullbidlive.com" });
  return { db, mode, made, state, frozen, tick, buy };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); vi.spyOn(console, "error").mockImplementation(() => {}); });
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
    expect(r).toEqual({ error: '"Desk lamp" is no longer offered by the supplier and has been removed. No payment was taken.' });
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
});
