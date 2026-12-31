import { describe, expect, it, vi } from "vitest";
import { enforcePackage, envelopeAllowed, normalizeProfile, packageForWeight, profileCharge, resolveProfile, smartShippingApplies, duplicateProfile, type ShippingProfile } from "@/lib/smartShipping";
import { buildBundles, bundleAddOnCents, bundleable, canJoin, packageAfterAdding, type BundleOrder } from "@/lib/smartBundles";
import { UNPAID_WIN_WINDOW_MINUTES, unpaidWinDeadline, unpaidWinState, winCanExpire } from "@/lib/unpaidWin";
import { expireUnpaidWins } from "@/lib/unpaidWinExpiry.server";
import { packagePick, profilePick } from "@/components/live/LivePackagePicker";
import { classifyShipItem } from "@/lib/shippingRules";
import { addressLines, envelopeSlipHtml, slipReady } from "@/lib/envelopeSlip";
import { isUntrackedEnvelope, orderProgress, type OrderListRow } from "@/lib/orderList";

const profile = (o: Record<string, unknown>) => normalizeProfile({ id: "p1", name: "Cards", packageKey: "small", pricing: "calculated", ...o }) as ShippingProfile;

describe("the letter envelope is never the universal rate", () => {
  it("is allowed only for raw cards under $20 within letter weight", () => {
    expect(envelopeAllowed({ valueCents: 300, onlyRawCards: true, weightOz: 1 })).toBe(true);
    expect(envelopeAllowed({ valueCents: 2000, onlyRawCards: true })).toBe(false);
    expect(envelopeAllowed({ valueCents: 300, onlyRawCards: false })).toBe(false);
    expect(envelopeAllowed({ valueCents: 300, onlyRawCards: true, bulkLot: true })).toBe(false);
    expect(envelopeAllowed({ valueCents: 300, onlyRawCards: true, weightOz: 4 })).toBe(false);
  });
  it("moves a refused envelope to a tracked package and says why", () => {
    expect(enforcePackage("envelope", { valueCents: 5000, onlyRawCards: true })).toMatchObject({ key: "small", changed: true, reason: "Orders of $20 or more ship tracked." });
    expect(enforcePackage("envelope", { valueCents: 500, onlyRawCards: false, weightOz: 40 })).toMatchObject({ key: "medium", changed: true });
    expect(enforcePackage("small", { valueCents: 500, onlyRawCards: false, weightOz: 200 })).toMatchObject({ key: "large", changed: true });
    expect(enforcePackage("envelope", { valueCents: 300, onlyRawCards: true })).toMatchObject({ key: "envelope", changed: false });
    expect(packageForWeight(2000)).toBe("oversized");
  });
  it("never prices PB Bazaar or Local Pickup", () => {
    expect(smartShippingApplies("bazaar", false).applies).toBe(false);
    expect(smartShippingApplies("marketplace", true)).toEqual({ applies: false, reason: "Local Pickup has no shipping charge." });
    expect(smartShippingApplies("live", false).applies).toBe(true);
  });
});

describe("seller shipping profiles", () => {
  const now = Date.parse("2026-12-19T00:00:00Z");
  it("refuses unusable values instead of guessing", () => {
    expect(normalizeProfile({ id: "x", name: "", packageKey: "small", pricing: "flat", flatCents: 500 })).toBeNull();
    expect(normalizeProfile({ id: "x", name: "A", packageKey: "small", pricing: "flat" })).toBeNull();
    expect(normalizeProfile({ id: "x", name: "A", packageKey: "crate", pricing: "free" })).toBeNull();
    expect(profile({ handlingDays: 9 }).handlingDays).toBe(3);
    expect(profile({ weightOz: 9999 }).weightOz).toBeNull();
  });
  it("a calculated profile waits for the carrier's rate and never invents a price", () => {
    expect(profileCharge(profile({}), { carrierCents: null, itemCount: 1, spendCents: 0, nowMs: now })).toMatchObject({ buyerCents: null, needsCarrierRate: true });
    expect(profileCharge(profile({}), { carrierCents: 612, itemCount: 1, spendCents: 0, nowMs: now })).toMatchObject({ buyerCents: 612, sellerFundedCents: 0, funder: "buyer" });
  });
  it("flat price adds the additional-item rate once per further item", () => {
    const p = profile({ pricing: "flat", flatCents: 500, additionalItemCents: 100 });
    expect(profileCharge(p, { carrierCents: null, itemCount: 3, spendCents: 0, nowMs: now }).buyerCents).toBe(700);
    expect(profileCharge(profile({ pricing: "flat", flatCents: 500 }), { carrierCents: null, itemCount: 3, spendCents: 0, nowMs: now }).buyerCents).toBe(500);
  });
  it("free shipping, a reached threshold and a promotion are all paid by the seller", () => {
    expect(profileCharge(profile({ pricing: "free" }), { carrierCents: 600, itemCount: 1, spendCents: 0, nowMs: now })).toMatchObject({ buyerCents: 0, sellerFundedCents: 600, funder: "seller" });
    const t = profile({ pricing: "flat", flatCents: 500, freeOverCents: 5000 });
    expect(profileCharge(t, { carrierCents: 600, itemCount: 1, spendCents: 4999, nowMs: now }).buyerCents).toBe(500);
    expect(profileCharge(t, { carrierCents: 600, itemCount: 1, spendCents: 5000, nowMs: now })).toMatchObject({ buyerCents: 0, funder: "seller" });
    const promo = profile({ pricing: "flat", flatCents: 500, promoPercent: 50, promoEndsAt: "2026-12-20T00:00:00Z", promoLabel: "Holiday" });
    expect(profileCharge(promo, { carrierCents: null, itemCount: 1, spendCents: 0, nowMs: now })).toMatchObject({ buyerCents: 250, sellerFundedCents: 250 });
    expect(profileCharge(promo, { carrierCents: null, itemCount: 1, spendCents: 0, nowMs: Date.parse("2026-12-21T00:00:00Z") }).buyerCents).toBe(500);
  });
  it("the most specific assignment wins and copies get a new name", () => {
    const a = profile({ id: "a", name: "A" }), b = profile({ id: "b", name: "B" }), c = profile({ id: "c", name: "C" });
    const assign = { storeDefault: "a", categories: { pokemon: "b" } };
    expect(resolveProfile([a, b, c], assign, { category: "pokemon" })?.id).toBe("b");
    expect(resolveProfile([a, b, c], assign, { category: "pokemon", productProfileId: "c" })?.id).toBe("c");
    expect(resolveProfile([a, b, c], assign, { category: "pokemon", productProfileId: "c", showProfileId: "a" })?.id).toBe("a");
    expect(resolveProfile([a, b, c], assign, { category: "shoes" })?.id).toBe("a");
    expect(duplicateProfile(a, "z", ["A", "A copy"]).name).toBe("A copy 2");
  });
});

describe("Smart Bundles", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const o = (x: Partial<BundleOrder>): BundleOrder => ({ id: "1", seller_id: "s", buyer_id: "b", status: "pending", payment_status: "paid", paid_at: "2026-12-19T10:00:00Z", shipping_due_at: "2026-12-22T10:00:00Z", ship_zip: "14201", ship_address: "1 Main St", shipping_amount: 0.8, amount: 3, ...x });
  it("joins Marketplace purchases and wins from several shows of one seller", () => {
    const b = buildBundles([o({ id: "1" }), o({ id: "2", stream_id: "show1" }), o({ id: "3", stream_id: "show2", shipping_amount: 0 })], { nowMs: now });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ sources: { marketplace: 1, live: 2, shows: 2 }, shippingPaidCents: 160, itemCount: 3, valueCents: 900 });
  });
  it("refuses bundling when address reads fail or a destination is incomplete", () => {
    for (const missing of [{ ship_address: " " }, { ship_zip: " " }, { ship_address: null, ship_zip: null }]) {
      const incomplete = o(missing);
      expect(bundleable(incomplete)).toBe(false);
      expect(canJoin([o({})], incomplete, now).ok).toBe(false);
      expect(buildBundles([incomplete, o({ id: "2", ...missing })], { nowMs: now })).toHaveLength(0);
    }
  });
  it("never combines unrelated sellers, other buyers or another address", () => {
    expect(buildBundles([o({ id: "1" }), o({ id: "2", seller_id: "other" }), o({ id: "3", buyer_id: "x" }), o({ id: "4", ship_zip: "90210" })], { nowMs: now })).toHaveLength(4);
  });
  it("leaves out unpaid, labelled, mailed, pickup and company retail orders", () => {
    expect(bundleable(o({ payment_status: "awaiting_payment" }))).toBe(false);
    expect(bundleable(o({ label_purchased_at: "2026-12-19T11:00:00Z" }))).toBe(false);
    expect(bundleable(o({ envelope_mailed_at: "2026-12-19T11:00:00Z" }))).toBe(false);
    expect(bundleable(o({ status: "shipped" }))).toBe(false);
    expect(bundleable(o({}), true)).toBe(false);
    expect(bundleable(o({ company_retail: true }))).toBe(false);
  });
  it("does not let a later purchase delay a package that is already due", () => {
    const due = o({ id: "1", shipping_due_at: "2026-12-19T11:00:00Z" });
    expect(canJoin([due], o({ id: "2" }), now)).toEqual({ ok: false, reason: "The first package is already due, so it ships now" });
    expect(buildBundles([due, o({ id: "2", paid_at: "2026-12-19T11:30:00Z" })], { nowMs: now })).toHaveLength(2);
    expect(buildBundles([o({ id: "1" }), o({ id: "2", shipping_due_at: "2026-12-24T10:00:00Z" })], { nowMs: now })[0]?.shipBy).toBe("2026-12-22T10:00:00.000Z");
  });
  it("charges only what the bigger package adds, never full shipping twice", () => {
    expect(bundleAddOnCents({ packageCentsAfter: 80, alreadyPaidCents: 80 })).toBe(0);
    expect(bundleAddOnCents({ packageCentsAfter: 540, alreadyPaidCents: 80 })).toBe(460);
    expect(bundleAddOnCents({ packageCentsAfter: 540, alreadyPaidCents: 80, shownMaxCents: 300 })).toBe(300);
    expect(bundleAddOnCents({ packageCentsAfter: 80, alreadyPaidCents: 540 })).toBe(0);
  });
  it("upgrades the package when it fills up and splits what cannot fit", () => {
    expect(packageAfterAdding("envelope", 1, 1)).toMatchObject({ key: "envelope", upgraded: false });
    expect(packageAfterAdding("envelope", 3, 2)).toMatchObject({ key: "small", upgraded: true });
    expect(packageAfterAdding("small", 10, 30)).toMatchObject({ key: "medium", upgraded: true });
    expect(packageAfterAdding("large", 300, 1000).separate).toBe(true);
  });
});

describe("unpaid live wins: expire at official show end", () => {
  const ended = "2026-12-19T01:00:00Z";
  it("has no clock while live, then expires immediately", () => {
    expect(UNPAID_WIN_WINDOW_MINUTES).toBe(0);
    expect(unpaidWinDeadline(null)).toBeNull();
    expect(unpaidWinDeadline(ended)).toBe("2026-12-19T01:00:00.000Z");
    expect(unpaidWinState(null, Date.parse(ended))).toBe("in_show");
    expect(unpaidWinState(ended, Date.parse("2026-12-19T00:59:59Z"))).toBe("recovery");
    expect(unpaidWinState(ended, Date.parse("2026-12-19T01:00:00Z"))).toBe("expired");
  });
  it("only an open unpaid live win can expire", () => {
    expect(winCanExpire({ stream_id: "s", payment_status: "failed", status: "pending" })).toBe(true);
    expect(winCanExpire({ stream_id: "s", payment_status: "paid", status: "pending" })).toBe(false);
    expect(winCanExpire({ stream_id: "s", payment_status: "processing", status: "pending" })).toBe(false);
    expect(winCanExpire({ stream_id: null, payment_status: "awaiting_payment" })).toBe(false);
    expect(winCanExpire({ stream_id: "s", payment_status: "failed", status: "cancelled" })).toBe(false);
  });

  function fakeDb(orders: Record<string, unknown>[], shows: Record<string, unknown>[], changed = true) {
    const calls: { table: string; op: string; args?: unknown }[] = [];
    const chain = (table: string, result: unknown, op = "select") => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "not", "in", "eq", "order", "limit"]) q[m] = () => q;
      q["then"] = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      calls.push({ table, op });
      return q;
    };
    const db = {
      from: (table: string) => ({
        select: () => chain(table, { data: table === "orders" ? orders : shows, error: null }),
        update: (args: unknown) => { calls.push({ table, op: "update", args }); return chain(table, { data: changed ? [{ id: "o1" }] : [], error: null }, "updated"); },
        insert: (args: unknown) => { calls.push({ table, op: "insert", args }); return Promise.resolve({ error: null }); },
      }),
      rpc: (name: string, args: unknown) => { calls.push({ table: name, op: "rpc", args }); return Promise.resolve({ data: null, error: null }); },
    };
    return { db: db as never, calls };
  }
  const win = { id: "o1", buyer_id: "b", seller_id: "s", stream_id: "show", title: "Charizard", status: "pending", payment_status: "failed", stripe_payment_intent_id: "pi_1" };
  const env = { UNPAID_WIN_EXPIRY_RELEASED: "true" };
  const late = Date.parse("2026-12-19T05:00:00Z");

  it("does nothing until the Owner switches it on", async () => {
    const { db, calls } = fakeDb([win], [{ id: "show", ended_at: ended }]);
    expect(await expireUnpaidWins(db, { env: {}, nowMs: late, close: vi.fn() })).toMatchObject({ enabled: false, expired: 0 });
    expect(calls).toHaveLength(0);
  });
  it("keeps a win while live or before official end time", async () => {
    const close = vi.fn();
    for (const [endedAt, now] of [[null, late], [ended, Date.parse("2026-12-19T00:59:59Z")]] as const) {
      const { db } = fakeDb([win], [{ id: "show", ended_at: endedAt }]);
      expect(await expireUnpaidWins(db, { env, nowMs: now, close })).toMatchObject({ expired: 0, kept: 1 });
    }
    expect(close).not.toHaveBeenCalled();
  });
  it("blocks activation until atomic recovery is installed, without payment or database side effects", async () => {
    const { db, calls } = fakeDb([win], [{ id: "show", ended_at: ended }]);
    const close = vi.fn(async () => ({ ok: true as const }));
    const r = await expireUnpaidWins(db, { env, nowMs: late, close });
    expect(r).toMatchObject({ expired: 0, skipped: [{ orderId: "o1", why: "atomic_recovery_not_installed" }] });
    expect(close).not.toHaveBeenCalled();
    // The only database call is the question "is the recovery step installed?", asked without the processor's all-clear, which changes nothing.
    expect(calls.some((c) => c.op === "update" || c.op === "insert")).toBe(false);
    expect(calls.filter((c) => c.op === "rpc").every((c) => JSON.stringify(c).includes('"_provider_clear":false'))).toBe(true);
  });

});

describe("order stages", () => {
  const row = (o: Partial<OrderListRow>): OrderListRow => ({ status: "pending", payment_status: "paid", ...o });
  const now = (o: Partial<OrderListRow>) => orderProgress(row({ packed_at: "2026-12-19T00:00:00Z", ...o })).find((s) => s.state === "current")?.key ?? "done";
  it("an unpaid order never reads Payment confirmed", () => {
    const steps = orderProgress(row({ payment_status: "awaiting_payment" }));
    expect(steps[0]).toMatchObject({ label: "Awaiting payment", state: "current" });
    expect(steps.some((s) => s.label === "Payment confirmed")).toBe(false);
    expect(orderProgress(row({}))[0]?.label).toBe("Payment confirmed");
  });
  it("a label is not a shipment: the carrier's scan is", () => {
    expect(now({ packed_at: null })).toBe("prepared");
    expect(now({ label_purchased_at: "2026-12-19T00:00:00Z", shipping_status: "label_created" })).toBe("accepted");
    expect(now({ label_purchased_at: "2026-12-19T00:00:00Z", shipping_status: "shipped", status: "shipped", first_scan_at: "2026-12-19T00:05:00Z" })).toBe("transit");
    expect(now({ shipping_status: "in_transit", status: "shipped", label_purchased_at: "2026-12-19T00:01:00Z", first_scan_at: "2026-12-19T00:05:00Z" })).toBe("delivered");
    expect(orderProgress(row({ shipping_status: "delivered", status: "delivered", carrier_delivered_at: "2026-12-20T00:00:00Z" })).find(s => s.key === "delivered")?.state).toBe("done");
    expect(orderProgress(row({ shipping_status: "delivered", status: "delivered", payout_paid_at: "2026-12-25T00:00:00Z" })).find(s => s.key === "completed")?.state).toBe("done");
    // A delivered package that the carrier accepted never reads "In transit" as its current step.
    const arrived = orderProgress(row({ packed_at: "2026-12-19T00:00:00Z", tracking_number: "9400", first_scan_at: "2026-12-19T10:00:00Z", shipping_status: "delivered", status: "delivered", carrier_delivered_at: "2026-12-20T00:00:00Z" }));
    expect(arrived.find(s => s.key === "transit")?.state).toBe("done");
    expect(arrived.find(s => s.state === "current")?.key).toBe("completed");
    // A mailed envelope or a carrier-accepted package never reads "Preparing shipment", packed mark or not.
    expect(orderProgress(row({ carrier: "USPS (untracked)", envelope_mailed_at: "2026-12-19T00:13:58Z", status: "shipped" })).find(s => s.state === "current")?.key).toBe("delivered");
    expect(orderProgress(row({ tracking_number: "9400", first_scan_at: "2026-12-19T10:00:00Z", shipping_status: "shipped", status: "shipped" })).find(s => s.state === "current")?.key).toBe("transit");
  });
  it("an untracked envelope moves only on the seller's and the buyer's confirmations", () => {
    expect(isUntrackedEnvelope(row({ carrier: "USPS (untracked)" }))).toBe(true);
    const steps = orderProgress(row({ carrier: "USPS (untracked)", packed_at: "2026-12-19T00:00:00Z", envelope_mailed_at: "2026-12-19T00:13:58Z", status: "shipped" }));
    expect(steps.map((s) => s.key)).toEqual(["paid", "prepared", "mailed", "delivered", "completed"]);
    expect(steps.find((s) => s.state === "current")?.label).toBe("Received");
    expect(steps.some((s) => s.key === "accepted" || s.key === "label")).toBe(false);
  });
});

describe("envelope address sheet", () => {
  const slip = { orderNumber: "PB-1", item: `Card <script>alert(1)</script>`, quantity: 1, to: { name: "A & B", line1: "1 Main St", city: "Buffalo", state: "NY", zip: "14201", country: "US" }, from: { name: "Seller", line1: "2 Oak Ave", city: "Erie", state: "PA", zip: "16501" } };
  it("needs a complete destination and never prints raw markup", () => {
    expect(slipReady(slip)).toBe(true);
    expect(slipReady({ to: { name: "A" } })).toBe(false);
    const html = envelopeSlipHtml(slip);
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("A &amp; B");
    expect(html).toContain("this is not postage");
    expect(addressLines(slip.to)).toEqual(["A & B", "1 Main St", "Buffalo, NY 14201"]);
  });
});

import { fundsBalanced, shippingFundsLine, shippingFundsTotals } from "@/lib/shippingFunds";
describe("shipping funds are accounted for on their own", () => {
  const paid = { id: "o", payment_status: "paid", status: "pending", shipping_amount: 0.8 };
  it("an envelope mailed with no postage bought leaves the buyer's payment unassigned, never profit or earnings", () => {
    const l = shippingFundsLine({ ...paid, status: "shipped", envelope_mailed_at: "2026-12-19T00:13:58Z", carrier: "USPS (untracked)" });
    expect(l).toMatchObject({ state: "no_postage_purchased", buyerPaidCents: 80, postageCents: 0, unassignedCents: 80, overCents: 0 });
  });
  it("separates postage, overpayment, underpayment, seller-funded and awaiting", () => {
    expect(shippingFundsLine(paid)).toMatchObject({ state: "awaiting_fulfillment", unassignedCents: 0 });
    expect(shippingFundsLine({ ...paid, shipping_amount: 8, label_purchased_at: "x", label_cost_cents: 500 })).toMatchObject({ state: "postage_purchased", overCents: 300, underCents: 0 });
    expect(shippingFundsLine({ ...paid, label_purchased_at: "x", label_cost_cents: 200 })).toMatchObject({ underCents: 120, overCents: 0 });
    expect(shippingFundsLine({ ...paid, shipping_amount: 0, label_purchased_at: "x", label_cost_cents: 450 })).toMatchObject({ sellerFundedCents: 0, underCents: 450 });
    expect(shippingFundsLine({ ...paid, payment_status: "refunded" }).state).toBe("refunded_or_cancelled");
  });
  it("every open order's shipping money sits in exactly one place", () => {
    const lines = [paid, { ...paid, id: "2", status: "shipped", envelope_mailed_at: "x" }, { ...paid, id: "3", shipping_amount: 8, label_purchased_at: "x", label_cost_cents: 500 }, { ...paid, id: "4", label_purchased_at: "x", label_cost_cents: 200 }, { ...paid, id: "5", payment_status: "refunded" }].map(shippingFundsLine);
    expect(shippingFundsTotals(lines)).toMatchObject({ buyerPaidCents: 1040, awaitingCents: 80, unassignedCents: 80, overCents: 300, underCents: 120, refundedOrCancelled: 1 });
    expect(fundsBalanced(lines)).toBe(true);
  });
});

describe("Live package and profile protection", () => {
  it("does not treat sealed goods, slabs or unknown items as raw cards", () => {
    for (const title of ["Booster box", "Charizard PSA 10", "100 cards bulk lot"]) {
      const raw = classifyShipItem({ category: "pokemon", title }) === "single_card";
      expect(packagePick("envelope", 500, raw).packageKey).toBe("small");
    }
    expect(packagePick("envelope", 500).packageKey).toBe("small");
    expect(packagePick("envelope", 500, true).packageKey).toBe("envelope");
    expect(packagePick("envelope", 2000, true).packageKey).toBe("small");
  });
  it("refuses an unsafe envelope profile including account-wide Live defaults", () => {
    const p = profile({ packageKey: "envelope", pricing: "flat", flatCents: 80 });
    expect(profilePick(p)).toBeNull();
    expect(profilePick(p, { valueCents: 2000, onlyRawCards: true })).toBeNull();
    expect(profilePick(p, { valueCents: 500, onlyRawCards: false })).toBeNull();
    expect(profilePick(p, { valueCents: 500, onlyRawCards: true })?.packageKey).toBe("envelope");
  });
});
