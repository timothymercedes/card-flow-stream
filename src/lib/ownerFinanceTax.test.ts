import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
import { getOwnerFinanceOverviewFn } from "./owner-finance.functions";

const handler = getOwnerFinanceOverviewFn as unknown as (input: unknown) => Promise<any>;
const ledger = [
  { kind: "marketplace_commission", total_cents: 1500, count: 2 },
  { kind: "refund_loss", total_cents: -200, count: 1 },
  { kind: "sales_tax_collected", total_cents: 1310, count: 4 },
  { kind: "sales_tax_refund", total_cents: -300, count: 1 },
];
function db(taxReport: { data: unknown; error: unknown }, balance: Record<string, number>) {
  const calls: string[] = [];
  return {
    calls,
    from: () => { const q: any = { select: () => q, eq: () => Promise.resolve({ data: [{ role: "owner" }], error: null }) }; return q; },
    rpc: async (name: string) => {
      calls.push(name);
      if (name === "admin_revenue_summary") return { data: ledger, error: null };
      if (name === "compute_platform_available") return { data: [balance], error: null };
      if (name === "admin_sales_tax_summary") return taxReport;
      return { data: [{}], error: null };
    },
  };
}

describe("owner finance overview keeps sales tax out of earnings", () => {
  it("before the database change: removes held tax from earnings and the withdrawable amount", async () => {
    const supabase = db({ data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      { net_earnings_cents: 2310, payouts_pending_cents: 0, payouts_completed_cents: 0, available_cents: 2310 });
    const o = await handler({ data: {}, context: { userId: "owner", supabase } });
    expect(o.netCents).toBe(1300);
    expect(o.byKind.sales_tax_collected).toBeUndefined();
    expect(o.platform).toMatchObject({ netEarningsCents: 1300, availableCents: 1300 });
    expect(o.salesTax).toMatchObject({ protectionActive: false, allTimeHeldCents: 1010, periodCollectedCents: 1310, periodRefundedCents: 300 });
  });

  it("after the database change: trusts the database balance and does not subtract tax twice", async () => {
    const supabase = db({ data: [{ division: "marketplace", environment: "production", collected_cents: 1310, refunded_cents: 300, held_cents: 1010, entry_count: 5, all_time_held_cents: 1010 }], error: null },
      { net_earnings_cents: 1300, payouts_pending_cents: 0, payouts_completed_cents: 0, available_cents: 1300 });
    const o = await handler({ data: {}, context: { userId: "owner", supabase } });
    expect(o.platform).toMatchObject({ netEarningsCents: 1300, availableCents: 1300 });
    expect(o.salesTax).toMatchObject({ protectionActive: true, allTimeHeldCents: 1010 });
    expect(o.netCents).toBe(1300);
  });

  it("fails loudly on any other tax report error instead of showing unverified numbers", async () => {
    const supabase = db({ data: null, error: { code: "42501", message: "permission denied" } },
      { net_earnings_cents: 1300, payouts_pending_cents: 0, payouts_completed_cents: 0, available_cents: 1300 });
    await expect(handler({ data: {}, context: { userId: "owner", supabase } })).rejects.toThrow("permission denied");
  });
});

describe("owner finance overview: shipping margin revenue", () => {
  const balance = { net_earnings_cents: 1300, payouts_pending_cents: 0, payouts_completed_cents: 0, available_cents: 1300 };
  const tax = { data: [], error: null };
  function withShipping(report: { data: unknown; error: unknown }) {
    const base = db(tax, balance);
    return { ...base, rpc: async (name: string) => (name === "admin_shipping_revenue_summary" ? report : base.rpc(name)) };
  }
  it("before the database change is approved: says tracking is not switched on and invents no numbers", async () => {
    const o = await handler({ data: {}, context: { userId: "owner", supabase: withShipping({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) } });
    expect(o.shippingRevenue).toMatchObject({ active: false, marginCents: 0, netCents: 0, lines: [] });
  });
  it("after: reports collected, label cost, margin, expense and available for real money only", async () => {
    const o = await handler({ data: {}, context: { userId: "owner", supabase: withShipping({ error: null, data: [
      { division: "marketplace", environment: "production", label_count: 1, order_count: 1, shipping_collected_cents: 800, label_cost_cents: 500, margin_cents: 300, expense_cents: 0, net_cents: 300, available_cents: 300 },
      { division: "live", environment: "production", label_count: 1, order_count: 1, shipping_collected_cents: 400, label_cost_cents: 650, margin_cents: 0, expense_cents: 0, net_cents: 0, available_cents: -250, seller_shortfall_cents: 250, shortfall_outstanding_cents: 250 },
      { division: "marketplace", environment: "test", label_count: 1, order_count: 1, shipping_collected_cents: 800, label_cost_cents: 500, margin_cents: 300, net_cents: 300, available_cents: 300 },
    ] }) } });
    expect(o.shippingRevenue).toMatchObject({ active: true, collectedCents: 1200, labelCostCents: 1150, marginCents: 300, expenseCents: 0, netCents: 300, availableCents: 50, sellerShortfallCents: 250, shortfallOutstandingCents: 250 });
  });
  it("fails loudly on any other shipping report error", async () => {
    await expect(handler({ data: {}, context: { userId: "owner", supabase: withShipping({ data: null, error: { code: "42501", message: "permission denied" } }) } })).rejects.toThrow("permission denied");
  });
});
