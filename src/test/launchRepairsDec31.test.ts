import { describe, expect, it, vi, beforeEach } from "vitest";

const planCalls: unknown[] = [];
vi.mock("@/lib/tax/stage3/checkoutTaxPlan", () => ({
  planCheckoutTax: async (_api: unknown, p: unknown) => {
    planCalls.push(p);
    return { kind: "collect", taxCents: 22, quote: { calculationId: `calc_${planCalls.length}`, destination: { country: "US", state: "NY" }, lines: [] } };
  },
}));
vi.mock("@/lib/paymentClients.server", () => ({ getTestStripe: () => ({ tax: {} }), createStripeClient: () => ({ tax: {} }), currentPaymentMode: () => "test" }));
const decisions: unknown[] = [];
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { rpc: async (_fn: string, args: unknown) => { decisions.push(args); return { data: { action: "collect", reason: "registered" }, error: null }; } },
}));

import { offerApplicationFeeCents, OFFER_HOLD_COMMISSION_BPS } from "@/lib/liveOfferPayment.server";
import { quoteTax } from "@/lib/tax/taxProvider.server";
import { settleWithdrawalFee, type SenderDeps } from "@/lib/withdrawalSender.server";
import { freeWithdrawalAllowed } from "@/lib/withdrawalFee.server";
import { splitRevenueSummary } from "@/lib/revenueKinds";

const md = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));

describe("Live offer payments credit the seller like an auction win", () => {
  // $10.00 item, $0.80 shipping, $0.66 tax, $0.64 buyer-paid processing = $12.10
  const buyerPays = md({ subtotal_cents: 1000, shipping_cents: 80, tax_cents: 66, buyer_processing_fee_cents: 64, seller_processing_fee_cents: 0, total_cents: 1210 });
  it("seller receives item minus the selling fee; shipping, tax and buyer-paid processing stay with PullBid Live", () => {
    expect(offerApplicationFeeCents(buyerPays, 1210, 80)).toBe(1210 - 920); // 8%
    expect(offerApplicationFeeCents(buyerPays, 1210, 50)).toBe(1210 - 950); // 5%
    expect(offerApplicationFeeCents(buyerPays, 1210, 30)).toBe(1210 - 970); // 3%
  });
  it("seller-paid processing also comes out of the seller's share", () => {
    const sellerPays = md({ subtotal_cents: 1000, shipping_cents: 80, tax_cents: 66, seller_processing_fee_cents: 63, total_cents: 1146 });
    expect(offerApplicationFeeCents(sellerPays, 1146, 80)).toBe(1146 - (1000 - 80 - 63));
  });
  it("while only a hold, the highest rate is assumed so the seller can never be overpaid", () => {
    expect(OFFER_HOLD_COMMISSION_BPS).toBe(800);
    expect(offerApplicationFeeCents(buyerPays, 1210, null)).toBe(offerApplicationFeeCents(buyerPays, 1210, 80));
  });
  it("refuses to split a payment whose total is not the one the buyer authorized", () => {
    expect(() => offerApplicationFeeCents(buyerPays, 1211, 80)).toThrow();
    expect(() => offerApplicationFeeCents(null, 1210, 80)).toThrow();
  });
  it("PullBid Live's share is never negative and never more than the payment", () => {
    for (const c of [0, 1, 80, 1000, 5000]) { const f = offerApplicationFeeCents(buyerPays, 1210, c); expect(f).toBeGreaterThanOrEqual(0); expect(f).toBeLessThanOrEqual(1210); }
  });
});

describe("Stripe Tax is not asked twice for the same price preview", () => {
  beforeEach(() => { planCalls.length = 0; decisions.length = 0; });
  const addr = { buyerCountry: "US", buyerState: "NY", buyerPostalCode: "10001", buyerLine1: "1 Main St", buyerCity: "New York", environment: "sandbox" as const };
  it("a repeated preview reuses Stripe's answer; the Owner's register is still consulted each time", async () => {
    const a = await quoteTax({ ...addr, itemCents: 311, shippingCents: 80, preview: true });
    const b = await quoteTax({ ...addr, itemCents: 311, shippingCents: 80, preview: true, buyerCity: " new york " });
    expect(planCalls.length).toBe(1);
    expect(decisions.length).toBe(2);
    expect(b.taxCents).toBe(a.taxCents);
  });
  it("a different amount or address asks Stripe again", async () => {
    await quoteTax({ ...addr, itemCents: 312, shippingCents: 80, preview: true });
    await quoteTax({ ...addr, itemCents: 312, shippingCents: 81, preview: true });
    await quoteTax({ ...addr, itemCents: 312, shippingCents: 80, preview: true, buyerPostalCode: "10002" });
    expect(planCalls.length).toBe(3);
  });
  it("a real payment attempt always asks Stripe afresh", async () => {
    await quoteTax({ ...addr, itemCents: 313, shippingCents: 80, preview: true });
    await quoteTax({ ...addr, itemCents: 313, shippingCents: 80, orderRef: "order-1" });
    await quoteTax({ ...addr, itemCents: 313, shippingCents: 80, orderRef: "order-1" });
    expect(planCalls.length).toBe(3);
  });
});

describe("withdrawal fee record follows the payout result", () => {
  const deps = (rpc: (fn: string, a: unknown) => unknown) => ({ db: { rpc: async (fn: string, a: unknown) => rpc(fn, a), from: () => ({}) }, provider: {}, mode: "live", worker: "t" }) as unknown as SenderDeps;
  const po = (status: string) => ({ id: "po_1", amount: 374, currency: "usd", status, livemode: true });
  it("reports paid, failed and cancelled; says nothing while the payout is still on its way", async () => {
    const seen: unknown[] = [];
    const d = deps((fn, a) => { seen.push([fn, a]); return { data: { ok: true }, error: null }; });
    for (const s of ["pending", "in_transit", "paid", "failed", "canceled"]) await settleWithdrawalFee(d, "req-1", po(s));
    expect(seen).toEqual([
      ["withdrawal_fee_settle", { _request: "req-1", _event: "paid", _provider_ref: "po_1" }],
      ["withdrawal_fee_settle", { _request: "req-1", _event: "failed", _provider_ref: "po_1" }],
      ["withdrawal_fee_settle", { _request: "req-1", _event: "canceled", _provider_ref: "po_1" }],
    ]);
  });
  it("a fault in the fee record never breaks the withdrawal itself", async () => {
    await expect(settleWithdrawalFee(deps(() => { throw new Error("down"); }), "req-1", po("paid"))).resolves.toBeUndefined();
    await expect(settleWithdrawalFee(deps(() => ({ data: null, error: { message: "x", code: "XX000" } })), "req-1", po("paid"))).resolves.toBeUndefined();
  });
});

describe("free withdrawals keep working until a fee is switched on", () => {
  const admin = (row: unknown, error: unknown = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) }) });
  const off = { standard_fee_on: false, instant_available: false, instant_fee_on: false, policy_version: null };
  it("every switch off: allowed", async () => { expect(await freeWithdrawalAllowed(admin(off), "live")).toBe(true); });
  it("a record that cannot be read does not stop today's withdrawals", async () => { expect(await freeWithdrawalAllowed(admin(null, { code: "XX" }), "live")).toBe(true); });
  it("any database switch on: refused until fee collection is connected", async () => {
    expect(await freeWithdrawalAllowed(admin({ ...off, standard_fee_on: true }), "live")).toBe(false);
    expect(await freeWithdrawalAllowed(admin({ ...off, instant_available: true }), "live")).toBe(false);
  });
});

describe("shipping adjustment fees are protected shipping money, not company income", () => {
  it("a collected adjustment fee is left out of earnings; a carrier adjustment loss still counts as a cost", () => {
    const o = splitRevenueSummary([{ kind: "marketplace_commission", total_cents: 500, count: 2 }, { kind: "shipping_adjustment_fee", total_cents: 300, count: 1 }]);
    expect(o.grossCents).toBe(500); expect(o.netCents).toBe(500); expect(o.protectedShippingCents).toBe(300); expect(o.byKind["shipping_adjustment_fee"]).toBeUndefined();
    const loss = splitRevenueSummary([{ kind: "shipping_adjustment_fee", total_cents: -120, count: 1 }]);
    expect(loss.lossesCents).toBe(-120); expect(loss.protectedShippingCents).toBe(0);
  });
});
