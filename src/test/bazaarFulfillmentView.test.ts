import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: () => { throw new Error("the database must not be reached"); }, from: () => { throw new Error("the database must not be reached"); } } }));

import { automaticMargin, fulfillmentView } from "@/lib/bazaarFulfillmentView";

describe("Owner fulfillment dashboard figures", () => {
  it("profit margin is revenue for goods and shipping less what suppliers were paid, to one decimal", () => {
    expect(automaticMargin({ automaticRevenueCents: 8500, supplierPaidCents: 3950 })).toEqual({ profitCents: 4550, marginPct: 53.5 });
  });
  it("shows no margin (a dash), never 0%, before any supplier has been paid automatically", () => {
    expect(automaticMargin({ automaticRevenueCents: 0, supplierPaidCents: 0 })).toBeNull();
    expect(automaticMargin({ automaticRevenueCents: 8500, supplierPaidCents: 0 })).toBeNull();
  });
  it("reads the database answer: an unread balance and an unknown supplier charge stay unknown, not zero", () => {
    const v = fulfillmentView({
      control: { auto_enabled: true, paused: true, per_order_limit_cents: 3000, daily_limit_cents: 20000, max_cost_increase_bps: 500, min_profit_cents: 100 },
      suppliers: [{ id: "s1", name: "CJdropshipping", kind: "cj", auto_order: true, auto_pay: false, check: { can_order: true, can_pay: false, balance_cents: null, detail: "d", checked_at: "2026-12-25T00:00:00Z", fresh: true } }, { id: "s2", name: "Shopify", kind: "other", auto_order: false, auto_pay: false, check: null }],
      money: { paid_orders: 9, revenue_cents: 29500, tax_cents: 900, refunded_cents: 0, supplier_paid_cents: 3950, supplier_reserved_cents: 2050, spent_24h_cents: 6000, automatic_revenue_cents: 8500 },
      stages: { held: 4, shipped: 1 }, waiting_manual: 3,
      exceptions: [{ id: 7, order_id: "o1", order_number: "BZ-1", supplier_order_id: null, code: "mixed_suppliers", detail: "x", created_at: "2026-12-25T00:00:00Z" }],
      orders: [{ id: "so1", order_number: "BZ-1", supplier: "CJdropshipping", stage: "placed", held_reason: null, quoted_cost_cents: 1000, charge_cents: null, revenue_cents: 3000, carrier: null, tracking_number: null, attempts: 0, last_error: null, created_at: "2026-12-25T00:00:00Z" }],
    });
    if (!v.applied) throw new Error("expected the applied view");
    expect(v.control).toMatchObject({ autoEnabled: true, paused: true, dailyLimitCents: 20000 });
    expect(v.suppliers[0]?.check?.balanceCents).toBeNull();
    expect(v.suppliers[1]?.check).toBeNull();
    expect(v.orders[0]?.chargeCents).toBeNull();
    expect(v.exceptions[0]).toMatchObject({ id: 7, canRetry: false });
    expect(v.money.taxCents).toBe(900);
  });
});

describe("a preview can never order from or pay a supplier", () => {
  it("away from the published site the scheduled run does nothing and never reaches the database", async () => {
    const { runBazaarAutoFulfillment } = await import("@/lib/bazaarAutoFulfill.server");
    expect(await runBazaarAutoFulfillment()).toEqual({ skipped: "not_live_site" });
  });
});
