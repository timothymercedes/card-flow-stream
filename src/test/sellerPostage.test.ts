// Seller-owed postage (Owner approval Dec 19 2026): who owes postage the buyer did not pay, how it is recorded once
// per postage purchase, and that a seller is never charged for what the buyer paid or for what nobody has shown to be theirs.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sellerPostageOwed, postageStatus, postageCanDispute, postageOutstandingCents, postageKeptCents, postageTotals } from "@/lib/sellerPostage";
import { envelopeEstimate, fitsLetterEnvelope, quoteShipping } from "@/lib/shippingRules";
import { PACKAGE_PRESETS } from "@/lib/smartShipping";
import { letterDecision } from "@/lib/shippingProviders";

type Row = Record<string, any>;
const state = { tables: {} as Record<string, Row[]>, rpc: [] as { name: string; args: any }[], rpcAnswer: (_n: string, _a: any): { data?: any; error?: any } => ({ data: { recorded: true } }) };
function fakeDb() {
  const from = (table: string): any => {
    const tests: ((r: Row) => boolean)[] = [];
    const run = () => ({ data: (state.tables[table] ??= []).filter((r) => tests.every((t) => t(r))), error: null });
    const api: any = {
      select: () => api, order: () => api, limit: () => api, gt: () => api,
      eq: (c: string, v: any) => { tests.push((r) => r[c] === v); return api; }, neq: (c: string, v: any) => { tests.push((r) => r[c] !== v); return api; },
      in: (c: string, v: any[]) => { tests.push((r) => v.includes(r[c])); return api; }, is: (c: string, v: any) => { tests.push((r) => (r[c] ?? null) === v); return api; },
      not: (c: string, _op: string, v: string) => { const out = v.replace(/[()]/g, "").split(","); tests.push((r) => !out.includes(r[c])); return api; },
      insert: async (row: Row) => { (state.tables[table] ??= []).push(row); return { error: null }; },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: null }; },
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return api;
  };
  return { from, rpc: async (name: string, args: any) => { state.rpc.push({ name, args }); return { data: null, error: null, ...state.rpcAnswer(name, args) }; } };
}
const SELLER = "11111111-1111-4111-8111-111111111111", BUYER = "33333333-3333-4333-8333-333333333333", ORDER = "22222222-2222-4222-8222-222222222222", MATE = "44444444-4444-4444-8444-444444444444";
const order = (over: Row = {}): Row => ({ id: ORDER, seller_id: SELLER, buyer_id: BUYER, stream_id: null, shipping_amount: 0, is_giveaway: false, company_retail: false, payment_status: "paid", status: "pending", tracking_number: "9400", label_transaction_id: "shp_1", envelope_mailed_at: null, shipping_settings_snapshot: null, ...over });
const server = () => import("@/lib/sellerPostage.server");
beforeEach(() => { state.tables = {}; state.rpc = []; state.rpcAnswer = () => ({ data: { recorded: true } }); vi.spyOn(console, "error").mockImplementation(() => undefined); });

describe("who owes postage the buyer did not pay", () => {
  it("owes nothing when the buyer's shipping covers the postage", () => {
    expect(sellerPostageOwed({ postageCents: 78, buyerShippingCents: 80 })).toBeNull();
    expect(sellerPostageOwed({ postageCents: 705, buyerShippingCents: 705, sellerFree: true })).toBeNull();
  });
  it("free shipping the seller offered: the seller owes all of it", () => {
    expect(sellerPostageOwed({ postageCents: 78, buyerShippingCents: 0, sellerFree: true })).toMatchObject({ sellerCents: 78, reviewCents: 0, reason: "free_shipping" });
    expect(sellerPostageOwed({ postageCents: 705, buyerShippingCents: 0, sellerFree: true })).toMatchObject({ sellerCents: 705, reason: "free_shipping" });
  });
  it("a seller promotion: only what the promotion took off, never more", () => {
    expect(sellerPostageOwed({ postageCents: 78, buyerShippingCents: 40, sellerFundedCents: 40 })).toMatchObject({ sellerCents: 38, reviewCents: 0, reason: "shipping_promotion" });
    expect(sellerPostageOwed({ postageCents: 900, buyerShippingCents: 600, sellerFundedCents: 100 })).toMatchObject({ sellerCents: 100, reviewCents: 200, reason: "shipping_promotion" });
  });
  it("a stiff envelope the listing did not state: the USPS surcharge, and nothing when it was stated", () => {
    expect(sellerPostageOwed({ postageCents: 127, buyerShippingCents: 80, nonmachinable: true, declaredStiff: false })).toMatchObject({ sellerCents: 47, reviewCents: 0, reason: "packaging_information" });
    expect(sellerPostageOwed({ postageCents: 127, buyerShippingCents: 129, nonmachinable: true, declaredStiff: true })).toBeNull();
    expect(sellerPostageOwed({ postageCents: 127, buyerShippingCents: 80, nonmachinable: true, declaredStiff: true })).toMatchObject({ sellerCents: 0, reviewCents: 47, reason: null });
  });
  it("a difference no seller choice explains is never charged to the seller", () => {
    expect(sellerPostageOwed({ postageCents: 136, buyerShippingCents: 109 })).toMatchObject({ sellerCents: 0, reviewCents: 27, reason: null });
    // Zero shipping on an order is not proof of free shipping (the buyer's package may have paid on another order).
    expect(sellerPostageOwed({ postageCents: 705, buyerShippingCents: 0 })).toMatchObject({ sellerCents: 0, reviewCents: 705 });
  });
  it("never more than the postage the buyer did not pay, whatever the records say", () => {
    for (const funded of [0, 10, 500, 5000]) for (const buyer of [0, 40, 77]) {
      const r = sellerPostageOwed({ postageCents: 78, buyerShippingCents: buyer, sellerFundedCents: funded, sellerFree: true, nonmachinable: true });
      expect((r?.sellerCents ?? 0) + (r?.reviewCents ?? 0)).toBe(78 - buyer);
    }
    expect(sellerPostageOwed({ postageCents: Number.NaN, buyerShippingCents: 0, sellerFree: true })).toBeNull();
  });
});

describe("recording the seller's part of a tracked label", () => {
  it("charges free shipping recorded at checkout, once per postage purchase", async () => {
    state.tables = { orders: [order()], shipment_events: [{ order_id: ORDER, source: "shipping_seller_funded", raw: { seller_funded_cents: 650, free: true }, created_at: "2026-12-20T10:00:00Z" }] };
    const s = await server();
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: "production" })).toBe("recorded");
    expect(state.rpc).toEqual([{ name: "seller_postage_charge", args: expect.objectContaining({ _order_id: ORDER, _environment: "production", _reason: "free_shipping", _postage_cents: 705, _buyer_paid_cents: 0, _amount_cents: 705, _reference: "label:shp_1" }) }]);
  });
  it("counts shipping the buyer paid on another order of the same package", async () => {
    // The buyer's combined package paid its shipping on the other order; this order shows zero.
    state.tables = { orders: [order(), order({ id: MATE, shipping_amount: 7.05, tracking_number: null, label_transaction_id: null })], shipment_events: [] };
    const s = await server();
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: "production" })).toBe("skipped");
    expect(state.rpc).toHaveLength(0);
  });
  it("sends an unexplained difference to the Owner and charges the seller nothing", async () => {
    state.tables = { orders: [order({ shipping_amount: 5 })], shipment_events: [] };
    const s = await server();
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: "production" })).toBe("skipped");
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["financial_integrity_alerts"]).toEqual([expect.objectContaining({ kind: "postage_shortfall_for_review", severity: "warning", amount_cents: 205 })]);
  });
  it("never reads a Live show's stored zero price as free shipping: it goes to the Owner, not the seller", async () => {
    state.tables = { orders: [order({ stream_id: "s1", shipping_settings_snapshot: { shipping_price_cents: 0 } })], shipment_events: [] };
    const s = await server();
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: "production" })).toBe("skipped");
    expect(state.rpc).toHaveLength(0);
    expect(state.tables["financial_integrity_alerts"]).toEqual([expect.objectContaining({ kind: "postage_shortfall_for_review", amount_cents: 705 })]);
  });
  it("leaves giveaway labels, company retail orders and unknown postage alone", async () => {
    const s = await server();
    for (const o of [order({ is_giveaway: true }), order({ company_retail: true }), order({ payment_status: "refunded" })]) {
      state.tables = { orders: [o], shipment_events: [{ order_id: ORDER, source: "shipping_seller_funded", raw: { seller_funded_cents: 650, free: true }, created_at: "x" }] };
      expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: "production" })).toBe("skipped");
    }
    state.tables = { orders: [order()] };
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: null, costCents: 705, environment: "production" })).toBe("skipped");
    expect(await s.chargePackagePostage(fakeDb(), { orderId: ORDER, transactionId: "shp_1", costCents: 705, environment: null })).toBe("skipped");
    expect(state.rpc).toHaveLength(0);
  });
  it("uses the newest record per order and kind, so a retried checkout is not counted twice", async () => {
    state.tables = { shipment_events: [
      { order_id: ORDER, source: "shipping_profile_discount", raw: { seller_funded_cents: 40, kind: "promotion" }, created_at: "2026-12-20T10:00:00Z" },
      { order_id: ORDER, source: "shipping_profile_discount", raw: { seller_funded_cents: 40, kind: "promotion" }, created_at: "2026-12-20T09:00:00Z" },
    ] };
    expect(await (await server()).sellerFundedFacts(fakeDb(), [ORDER])).toEqual({ sellerFundedCents: 40, sellerFree: false });
  });
  it("a repeat of the same postage is reported as already recorded, and a missing step changes nothing", async () => {
    const s = await server();
    const input = { orderId: ORDER, environment: "production" as const, transactionId: "shp_1", postageCents: 78, buyerShippingCents: 0, sellerFundedCents: 0, owed: sellerPostageOwed({ postageCents: 78, buyerShippingCents: 0, sellerFree: true })! };
    state.rpcAnswer = () => ({ data: { recorded: false, reason: "already" } });
    expect(await s.chargeSellerPostage(fakeDb(), input)).toBe("already");
    state.rpcAnswer = () => ({ error: { code: "PGRST202" } });
    expect(await s.chargeSellerPostage(fakeDb(), input)).toBe("not_installed");
    expect(state.tables["financial_integrity_alerts"]).toBeUndefined();
    state.rpcAnswer = () => ({ error: { code: "XX000", message: "boom" } });
    expect(await s.chargeSellerPostage(fakeDb(), input)).toBe("failed");
    expect(state.tables["financial_integrity_alerts"]).toEqual([expect.objectContaining({ kind: "seller_postage_not_recorded", severity: "warning" })]);
  });
  it("collection and refunds never throw into a payout or a label refund", async () => {
    const s = await server();
    state.rpcAnswer = () => ({ error: { code: "XX000", message: "boom" } });
    expect(await s.collectSellerPostage(fakeDb(), SELLER, "k")).toBe(0);
    await expect(s.sellerPostageRefunded(fakeDb(), ORDER, "shp_1")).resolves.toBeUndefined();
    state.rpcAnswer = () => ({ data: { kept_cents: 78 } });
    expect(await s.collectSellerPostage(fakeDb(), SELLER, "k")).toBe(78);
    expect(state.rpc.at(-1)).toEqual({ name: "seller_postage_collect", args: { _seller: SELLER, _key: "k" } });
  });
});

describe("what the seller is shown", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const c = (over: Row = {}) => ({ state: "open" as const, amountCents: 78, keptCents: 0, disputeUntil: "2026-12-23T12:00:00Z", test: false, originalCents: 78, returnDueCents: 0, ...over });
  it("names each stage, and a kept amount is only held until the dispute time ends", () => {
    expect(postageStatus(c(), now)).toBe("waiting");
    expect(postageStatus(c({ keptCents: 30 }), now)).toBe("part_kept");
    expect(postageStatus(c({ keptCents: 78 }), now)).toBe("held");
    expect(postageStatus(c({ keptCents: 78, disputeUntil: "2026-12-20T11:00:00Z" }), now)).toBe("collected");
    expect(postageStatus(c({ state: "disputed", keptCents: 78 }), now)).toBe("disputed");
    expect(postageStatus(c({ state: "cancelled", amountCents: 0 }), now)).toBe("cancelled");
  });
  it("offers a dispute only on an open charge inside its dispute time", () => {
    expect(postageCanDispute(c(), now)).toBe(true);
    expect(postageCanDispute(c({ disputeUntil: "2026-12-20T11:59:59Z" }), now)).toBe(false);
    expect(postageCanDispute(c({ state: "disputed" }), now)).toBe(false);
    expect(postageCanDispute(c({ state: "cancelled", amountCents: 0 }), now)).toBe(false);
  });
  it("adds up what is owed without test postage, disputed or cancelled charges", () => {
    const rows = [c({ keptCents: 30 }), c({ state: "disputed", keptCents: 20 }), c({ state: "cancelled", amountCents: 0 }), c({ test: true })];
    expect(postageOutstandingCents(rows)).toBe(48);
    expect(postageKeptCents(rows)).toBe(50);
    expect(postageTotals(rows)).toEqual({ charges: 3, chargedCents: 234, owedCents: 156, keptCents: 50, outstandingCents: 48, disputedCents: 78, returnDueCents: 0 });
  });
});

describe("no fixed number of cards per envelope (Owner rule Dec 19 2026)", () => {
  it("decides by the envelope's expected weight and thickness, not by a card count", () => {
    for (let n = 1; n <= 12; n++) {
      const e = envelopeEstimate(n);
      expect(fitsLetterEnvelope(n)).toBe(e.weightOz <= 3.5 && e.thicknessIn <= 0.25);
    }
    // Seven and eight top-loaded cards are still under 3.5 oz and 1/4 inch, so they are no longer refused for their number.
    expect(fitsLetterEnvelope(7)).toBe(true);
    expect(fitsLetterEnvelope(8)).toBe(true);
    expect(envelopeEstimate(9).weightOz).toBeGreaterThan(3.5);
    expect(quoteShipping([{ kind: "single_card", quantity: 8, valueCents: 1600 }]).packaging).toBe("envelope");
    expect(quoteShipping([{ kind: "single_card", quantity: 9, valueCents: 1800 }]).packaging).toBe("bubble");
  });
  it("still moves cards worth $20 or more to tracked shipping, whatever their number", () => {
    expect(quoteShipping([{ kind: "single_card", quantity: 1, valueCents: 2000 }]).tracked).toBe(true);
    expect(quoteShipping([{ kind: "single_card", quantity: 2, valueCents: 1999 }]).tracked).toBe(false);
  });
  it("lets the finished envelope's own measurements decide when postage is printed", () => {
    const base = { lengthIn: 9.5, heightIn: 4.125, valueCents: 1500, onlyRawCards: true, domestic: true };
    expect(letterDecision({ ...base, weightOz: 3.4, thicknessIn: 0.24, rigid: false })).toMatchObject({ eligible: true, nonmachinable: false });
    expect(letterDecision({ ...base, weightOz: 3.4, thicknessIn: 0.24, rigid: true })).toMatchObject({ eligible: true, nonmachinable: true });
    expect(letterDecision({ ...base, weightOz: 3.6, thicknessIn: 0.2, rigid: false }).eligible).toBe(false);
    expect(letterDecision({ ...base, weightOz: 2, thicknessIn: 0.26, rigid: false }).eligible).toBe(false);
    expect(letterDecision({ ...base, weightOz: 2, thicknessIn: 0.2, rigid: false, valueCents: 2000 }).eligible).toBe(false);
  });
  it("describes the envelope by its limits, with no card count", () => {
    expect(PACKAGE_PRESETS.envelope.holds).not.toMatch(/\d\s*[–-]\s*\d\s*raw cards|\b[1-9]\d? (raw )?cards\b/);
    expect(PACKAGE_PRESETS.envelope.holds).toMatch(/3\.5 oz/);
  });
});
