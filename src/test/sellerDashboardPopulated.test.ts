import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * The Seller Growth Dashboard with sales in it, in isolation. No genuine seller sale exists yet, so the live dashboard
 * correctly shows zero. This feeds a made-up seller's orders to the same code the Seller Hub runs and checks the
 * figures and the screen. The saved tier is the answer the database step would give for these orders, supplied here by
 * hand. It reads and writes no database and proves nothing about a real sale.
 */
const NOW = new Date("2027-03-01T12:00:00Z"), DAY = 86_400_000, ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
const fake = vi.hoisted(() => ({ orders: [] as Record<string, unknown>[], followers: { all: 0, new30: 0, new60: 0 }, delivered: 0, cut30: 0, saved: null as Record<string, unknown> | null, events: [] as Record<string, unknown>[] }));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (fn: string) => (fn === "seller_selling_rate" ? { data: fake.saved, error: null } : { data: null, error: { message: `unexpected ${fn}` } }),
    from(table: string) {
      const st = { head: false, gte: null as string | null, range: null as [number, number] | null };
      const answer = () => {
        if (table === "orders") return st.head ? { count: fake.delivered, error: null } : { data: st.range ? fake.orders.slice(st.range[0], st.range[1] + 1) : fake.orders, error: null };
        if (table === "follows") return { count: !st.gte ? fake.followers.all : Date.parse(st.gte) >= fake.cut30 ? fake.followers.new30 : fake.followers.new60, error: null };
        if (table === "seller_tier_events") return { data: fake.events, error: null };
        return { data: [], error: null };
      };
      const q: Record<string, unknown> = {};
      for (const m of ["eq", "or", "in", "not", "is", "order", "limit"]) q[m] = () => q;
      q["select"] = (_c: string, o?: { head?: boolean }) => { if (o?.head) st.head = true; return q; };
      q["gte"] = (_c: string, v: string) => { st.gte = v; return q; };
      q["range"] = (a: number, b: number) => { st.range = [a, b]; return q; };
      q["then"] = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, bad);
      return q;
    },
  },
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/sellerRate.functions", () => ({ getMySellingRate: async () => ({ ok: false }) }));
vi.mock("@tanstack/react-router", () => ({ Link: (p: { children?: unknown }) => createElement("a", null, p.children as never) }));

import { mySellingRate } from "@/lib/sellerRate.server";
import { SellerGrowthDashboard } from "@/components/seller/SellerGrowthDashboard";
import { sellingRateQuery } from "@/components/seller/SellerRatePanel";

const order = (id: string, amount: number, deliveredDaysAgo: number | null, paidDaysAgo: number, extra: Record<string, unknown> = {}) => ({
  id, seller_id: "sim-seller", amount, shipping_amount: 0, refunded_amount: null, refunded_at: null, status: deliveredDaysAgo == null ? "paid" : "delivered", payment_status: "paid",
  delivered_at: deliveredDaysAgo == null ? null : ago(deliveredDaysAgo), paid_at: ago(paidDaysAgo), company_retail: false, is_giveaway: false, commission_amount: null, listings: { channel: "marketplace" }, ...extra,
});

async function populated() {
  fake.cut30 = NOW.getTime() - 30 * DAY - 1000;
  fake.followers = { all: 120, new30: 25, new60: 40 };
  fake.delivered = 6;
  fake.orders = [
    order("a", 9005, 40, 42, { shipping_amount: 5 }),                       // $9,000, now outside the 30 days
    order("b", 10010, 25, 27, { shipping_amount: 10, commission_amount: 800 }), // $10,000: with A this reaches Bronze
    order("c", 6000, 10, 12, { commission_amount: 480 }),
    order("d", 2000, 5, 6, { commission_amount: 140 }),
    order("e", 1500, null, 1, { commission_amount: 105 }),                  // paid, on the way
    order("f", 500, 8, 9, { refunded_at: ago(2), status: "refunded" }),     // refunded: never counts
    order("g", 300, 7, 8, { is_giveaway: true }),                           // giveaway: never counts
  ];
  // Bronze reached on the delivery 25 days ago, protected for 30 days from then.
  const until = new Date(NOW.getTime() + 5 * DAY).toISOString();
  fake.saved = { tier: "bronze", rate_bps: 700, tier_rate_bps: 700, source: "tier", earned_at: ago(25), protected_until: until, evaluated_at: NOW.toISOString(), rolling_cents: 1_800_000 };
  fake.events = [{ at: ago(25), kind: "upgrade", from_tier: "standard", to_tier: "bronze", from_rate_bps: 800, to_rate_bps: 700, rolling_cents: 1_900_000, protected_until: until }];
  return mySellingRate("sim-seller", NOW);
}

describe("Seller Growth Dashboard with sales (isolated, made-up seller)", () => {
  it("works out tier, protection, outlook, fees and pace from the orders", async () => {
    const r = await populated();
    expect(r.tiersActive).toBe(true);
    expect(r.weeklyRule).toBeNull();
    expect(r.current.tier).toBe("bronze");
    expect(r.current.rateBps).toBe(700);
    // Bronze was reached on the delivery 25 days ago, so the rate is protected for 5 more days.
    expect(r.current.protectedUntil).toBe(new Date(NOW.getTime() + 5 * DAY).toISOString());
    expect(r.outlook.rollingCents).toBe(1_800_000);            // B + C + D; shipping, refund and giveaway left out
    expect(r.outlook.nextTier).toBe("silver");
    expect(r.outlook.neededForNextCents).toBe(1_700_000);
    expect(r.outlook.balanceAtReviewCents).toBe(800_000);      // B has aged out by the review
    expect(r.outlook.projectedTier).toBe("standard");
    expect(r.outlook.neededToKeepCents).toBe(700_000);
    expect(r.notices.map((n) => n.kind)).toContain("at_risk");
    expect(r.awaitingDeliveryCents).toBe(150_000);
    expect(r.last30.feesChargedCents).toBe(152_500);
    expect(r.last30.savingsCents).toBe(3_500);                 // 8% of $19,500 is $1,560
    expect(r.growth.pace.dailyCents).toBe(Math.round(800_000 / 14));
    expect(r.growth.community).toEqual({ followers: 120, new30: 25, previous30: 15 });
    expect(r.growth.deliveredOrders).toBe(6);
    expect(r.growth.series).toHaveLength(60);
    expect(r.growth.series.at(-1)?.balanceCents).toBe(1_800_000);
    expect(r.growth.projection.at(-1)?.balanceCents).toBe(0);
    expect(r.history.some((e) => e.toTier === "bronze")).toBe(true);
    expect(r.promo).toBeNull();
  });
  it("shows those figures on the dashboard", async () => {
    const rate = await populated();
    const client = new QueryClient();
    client.setQueryData(sellingRateQuery.queryKey, { ok: true, rate });
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(SellerGrowthDashboard, { onOpenRate: () => {} })));
    expect(html).toContain("seller-growth-dashboard");
    for (const text of ["Bronze", "7%", "18,000", "17,000", "1,500", "7,000", "Silver", "120", "+25", "+15"]) expect(html, text).toContain(text);
    expect(html).not.toContain("no pace to forecast");
    expect(html).not.toContain("could not be loaded");
  });
  it("shows zero, not an error, for a seller with no sales (today's real state)", async () => {
    fake.orders = []; fake.delivered = 0; fake.followers = { all: 0, new30: 0, new60: 0 }; fake.events = [];
    fake.saved = { tier: "standard", rate_bps: 800, tier_rate_bps: 800, source: "tier", earned_at: NOW.toISOString(), protected_until: null, evaluated_at: NOW.toISOString(), rolling_cents: 0 };
    const r = await mySellingRate("sim-seller", NOW);
    expect(r.current.tier).toBe("standard");
    expect(r.outlook.rollingCents).toBe(0);
    expect(r.awaitingDeliveryCents).toBe(0);
    expect(r.notices).toEqual([]);
  });
});
