import { describe, expect, it } from "vitest";
import { applyCombinedShipping, applyLiveCardShipping } from "@/lib/shippingEnforce.server";
import { liveShippingCents } from "@/lib/liveEstimate";
import { methodSaysStiff, STIFF_ENVELOPE_METHOD, NONMACHINABLE_SURCHARGE_CENTS } from "@/lib/shippingRules";
import { packagePick } from "@/components/live/LivePackagePicker";
import { presetFromMethod } from "@/lib/liveShippingSettings";
import { envelopeShortfall } from "@/lib/shippingProviders";
import { normalizeProfile, packageProfile, profileCheckoutDiscount, type ShippingProfile } from "@/lib/smartShipping";

type Row = Record<string, any>;
/** A small stand-in for the database: equality filters, updates and inserts on in-memory rows. */
function fakeDb(tables: Record<string, Row[]>, fail: string[] = []) {
  const inserts: { table: string; row: Row }[] = [];
  const db = {
    from(table: string) {
      const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null;
      const run = () => {
        if (fail.includes(table)) return { data: null, error: { code: "XX000" } };
        const hit = (tables[table] ??= []).filter((r) => tests.every((t) => t(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: hit, error: null };
      };
      const api: any = {
        select: () => api, update: (p: Row) => { patch = p; return api; },
        eq: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return api; },
        neq: (c: string, v: unknown) => { tests.push((r) => r[c] !== v); return api; },
        in: (c: string, v: unknown[]) => { tests.push((r) => v.includes(r[c])); return api; },
        insert: async (row: Row) => { inserts.push({ table, row }); return { error: null }; },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
      };
      return api;
    },
  };
  return { db, inserts };
}
const profile = (over: Row = {}): ShippingProfile => normalizeProfile({ id: "p1", name: "Promo", packageKey: "small", pricing: "calculated", ...over }) as ShippingProfile;
const SELLER = "s1";
const cardOrder = (over: Row = {}): any => ({ id: "o1", seller_id: SELLER, buyer_id: "b1", listing_id: "l1", stream_id: null, amount: 5.8, shipping_amount: 0.8, quantity: 1, payment_status: "awaiting_payment", created_at: "2026-12-19T01:00:00Z", ship_country: "US", ...over });
const cardListing = (over: Row = {}): Row => ({ id: "l1", title: "Charizard", category: "pokemon", department: "collectibles", product_details: {}, shipping_price: 0, channel: "marketplace", ...over });

describe("seller shipping profiles at checkout", () => {
  it("only ever lowers the buyer's shipping, and says the seller pays", () => {
    const promo = profileCheckoutDiscount(profile({ promoPercent: 25, promoLabel: "Holiday" }), { baseCents: 800, spendCents: 1000, nowMs: 0 });
    expect(promo).toMatchObject({ kind: "promotion", buyerCents: 600, sellerFundedCents: 200 });
    expect(promo?.note).toContain("paid by the seller");
    expect(profileCheckoutDiscount(profile({ pricing: "free" }), { baseCents: 800, spendCents: 0, nowMs: 0 })).toMatchObject({ kind: "free", buyerCents: 0, sellerFundedCents: 800 });
    expect(profileCheckoutDiscount(profile({ freeOverCents: 5000 }), { baseCents: 800, spendCents: 5000, nowMs: 0 })).toMatchObject({ kind: "free_over", buyerCents: 0 });
    expect(profileCheckoutDiscount(profile({ freeOverCents: 5000 }), { baseCents: 800, spendCents: 4999, nowMs: 0 })).toBeNull();
    // A flat price in a profile never raises or replaces the checkout price.
    expect(profileCheckoutDiscount(profile({ pricing: "flat", flatCents: 2500 }), { baseCents: 800, spendCents: 0, nowMs: 0 })).toBeNull();
    expect(profileCheckoutDiscount(profile({ pricing: "flat", flatCents: 100 }), { baseCents: 800, spendCents: 0, nowMs: 0 })).toBeNull();
    // An ended promotion gives nothing.
    expect(profileCheckoutDiscount(profile({ promoPercent: 25, promoEndsAt: "2026-01-01T00:00:00Z" }), { baseCents: 800, spendCents: 0, nowMs: Date.parse("2026-12-19T00:00:00Z") })).toBeNull();
    expect(profileCheckoutDiscount(profile({ pricing: "free" }), { baseCents: 0, spendCents: 0, nowMs: 0 })).toBeNull();
  });
  it("books postage above a discounted payment against the seller, never PullBid Live", () => {
    expect(envelopeShortfall({ postageCents: 78, buyerShippingCents: 40, nonmachinable: false, declaredStiff: false, sellerFundedCents: 40 })).toMatchObject({ cents: 38, owedBy: "seller" });
    // Without a seller discount the same difference still goes to review.
    expect(envelopeShortfall({ postageCents: 78, buyerShippingCents: 40, nonmachinable: false, declaredStiff: false })).toMatchObject({ owedBy: "review" });
    // A discount smaller than the difference does not explain all of it.
    expect(envelopeShortfall({ postageCents: 136, buyerShippingCents: 70, nonmachinable: false, declaredStiff: false, sellerFundedCents: 10 })).toMatchObject({ owedBy: "review" });
  });
  it("applies a profile only when every item in the package follows it", () => {
    const a = profile({ id: "a" }), b = profile({ id: "b" });
    expect(packageProfile([a, b], { storeDefault: "a", categories: {} }, ["collectibles", null])?.id).toBe("a");
    expect(packageProfile([a, b], { storeDefault: "a", categories: { sneakers: "b" } }, ["collectibles", "sneakers"])).toBeNull();
    expect(packageProfile([a, b], { storeDefault: null, categories: { sneakers: "b" } }, ["collectibles"])).toBeNull();
    expect(packageProfile([a], { storeDefault: "a", categories: {} }, [])).toBeNull();
  });
  it("charges the rule price when the seller has no profile", async () => {
    const order = cardOrder({ shipping_amount: 0, amount: 5 });
    const { db, inserts } = fakeDb({ orders: [order], listings: [cardListing()], seller_shipping_profiles: [] });
    await applyCombinedShipping(db, [order]);
    expect(order["shipping_amount"]).toBe(0.8); expect(order["amount"]).toBe(5.8); expect(inserts).toHaveLength(0);
  });
  it("takes a running promotion off the buyer's shipping once and records who pays", async () => {
    const order = cardOrder({ shipping_amount: 0, amount: 5 });
    const tables = { orders: [order], listings: [cardListing()], seller_shipping_profiles: [{ seller_id: SELLER, profiles: [profile({ promoPercent: 50 })], assignments: { storeDefault: "p1" } }] };
    const { db, inserts } = fakeDb(tables);
    await applyCombinedShipping(db, [order]);
    expect(order["shipping_amount"]).toBe(0.4); expect(order["amount"]).toBe(5.4);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.row).toMatchObject({ order_id: "o1", source: "shipping_profile_discount", raw: { rule_cents: 80, buyer_cents: 40, seller_funded_cents: 40 } });
    // The cart syncing again changes nothing and records nothing more.
    await applyCombinedShipping(db, [order]);
    expect(order["shipping_amount"]).toBe(0.4); expect(inserts).toHaveLength(1);
  });
  it("charges the rule price when the profile cannot be read", async () => {
    const order = cardOrder({ shipping_amount: 0, amount: 5 });
    const { db } = fakeDb({ orders: [order], listings: [cardListing()] }, ["seller_shipping_profiles"]);
    await applyCombinedShipping(db, [order]);
    expect(order["shipping_amount"]).toBe(0.8);
  });
  it("never applies one seller's profile to a package holding another seller's order", async () => {
    const a = cardOrder({ shipping_amount: 0, amount: 5 }), b = cardOrder({ id: "o2", seller_id: "s2", listing_id: "l2", shipping_amount: 0, amount: 5, created_at: "2026-12-19T02:00:00Z" });
    const { db, inserts } = fakeDb({ orders: [a, b], listings: [cardListing(), cardListing({ id: "l2" })], seller_shipping_profiles: [{ seller_id: SELLER, profiles: [profile({ pricing: "free" })], assignments: { storeDefault: "p1" } }] });
    await applyCombinedShipping(db, [a, b]);
    expect(a["shipping_amount"]).toBe(0.8); expect(inserts).toHaveLength(0);
  });
});

describe("stiff envelopes in Live shows", () => {
  it("is stated by the package the seller picks, and only then adds the surcharge", () => {
    expect(methodSaysStiff(STIFF_ENVELOPE_METHOD)).toBe(true);
    expect(methodSaysStiff(" stiff ENVELOPE ")).toBe(true); expect(methodSaysStiff("Stiff bubble mailer")).toBe(false); expect(methodSaysStiff("Envelope")).toBe(false); expect(methodSaysStiff("Top loader envelope")).toBe(false); expect(methodSaysStiff(null)).toBe(false);
    const pick = packagePick("envelope", 500, true, true);
    expect(pick).toMatchObject({ method: STIFF_ENVELOPE_METHOD, packageKey: "envelope", priceCents: 80 + NONMACHINABLE_SURCHARGE_CENTS });
    // Not a raw card, or $20 and over: tracked package, no envelope surcharge.
    expect(packagePick("envelope", 500, false, true).packageKey).toBe("small");
    expect(packagePick("envelope", 2000, true, true).method).not.toBe(STIFF_ENVELOPE_METHOD);
    expect(presetFromMethod(STIFF_ENVELOPE_METHOD)).toBe("stamp"); expect(presetFromMethod("Envelope")).toBe("stamp"); expect(presetFromMethod("Small package")).toBe("bubble");
  });
  it("shows the buyer the same figure before bidding", () => {
    const base = { showCents: 129, category: "pokemon", title: "Charizard", bidCents: 500 };
    expect(liveShippingCents({ ...base, method: "Envelope" })).toBe(80);
    expect(liveShippingCents({ ...base, method: STIFF_ENVELOPE_METHOD })).toBe(129);
    // From $20 the card ships tracked; the letter surcharge no longer applies.
    expect(liveShippingCents({ ...base, bidCents: 2000, method: STIFF_ENVELOPE_METHOD })).toBe(liveShippingCents({ ...base, bidCents: 2000 }));
  });
  const win = (over: Row = {}): any => ({ id: "w1", seller_id: SELLER, buyer_id: "b1", stream_id: "st1", title: "Charizard", amount: 5, shipping_amount: 0, quantity: 1, payment_status: "awaiting_payment", ship_country: "US", shipping_settings_snapshot: null, ...over });
  it("charges a win made under the stiff envelope $1.29 and an ordinary one $0.80", async () => {
    const stiff = win({ shipping_settings_snapshot: { shipping_method: STIFF_ENVELOPE_METHOD } });
    await applyLiveCardShipping(fakeDb({ orders: [stiff], live_streams: [{ id: "st1", category: "pokemon", shipping_method: "Envelope" }] }).db, stiff);
    expect(stiff["shipping_amount"]).toBe(1.29);
    const plain = win({ shipping_settings_snapshot: { shipping_method: "Envelope" } });
    // The show was switched to the stiff envelope afterwards: the earlier win keeps what was recorded when it was won.
    await applyLiveCardShipping(fakeDb({ orders: [plain], live_streams: [{ id: "st1", category: "pokemon", shipping_method: STIFF_ENVELOPE_METHOD }] }).db, plain);
    expect(plain["shipping_amount"]).toBe(0.8);
  });
  it("adds the surcharge once when a second win joins a stiff envelope", async () => {
    const first = win({ id: "w0", payment_status: "paid", amount: 6.29, shipping_amount: 1.29, shipping_settings_snapshot: { shipping_method: STIFF_ENVELOPE_METHOD } });
    const second = win({ shipping_settings_snapshot: { shipping_method: STIFF_ENVELOPE_METHOD } });
    await applyLiveCardShipping(fakeDb({ orders: [first, second], live_streams: [{ id: "st1", category: "pokemon", shipping_method: STIFF_ENVELOPE_METHOD }] }).db, second);
    // Two top-loaded cards are still the first ounce: nothing more to pay.
    expect(second["shipping_amount"]).toBe(0);
  });
});
