import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { allocateOrderCommissions } from "@/lib/feePolicy.server";

// The new-seller promotion step may run after either rule; the first group is about which rule prices the sale.
const pricing = (calls: { fn: string }[]) => calls.filter((c) => c.fn.startsWith("allocate_"));
const admin = (answers: Record<string, unknown>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return fn in answers ? { data: answers[fn], error: null } : { data: null, error: { message: `function ${fn} does not exist` } }; } };
};

describe("which rule prices a real sale", () => {
  it("records the allocator's actual rate, not the stale 5% stored on an order or a rate inferred from rounding", async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 16, rate_bps: 800 } });
    const rates = new Map<string, number>();
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 200 }], true, true, rates)).get("o1")).toBe(16);
    expect(rates.get("o1")).toBe(0.08);
    const tiny = admin({ allocate_seller_tier_commission: { commission_cents: 1, rate_bps: 800 } });
    await allocateOrderCommissions(tiny, "seller", [{ id: "tiny", itemCents: 10 }], true, true, rates);
    expect(rates.get("tiny")).toBe(0.08);
  });
  it("a real sale is priced by the tier step unless told otherwise (tiers active since Dec 22 2026)", async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 800, rate_bps: 800, tier: "standard", source: "tier" } });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true)).get("o1")).toBe(800);
    expect(pricing(db.calls).map((c) => c.fn)).toEqual(["allocate_seller_tier_commission"]);
  });
  it("with the tiers switched off (the kept fallback) every sale goes through the weekly rule only", async () => {
    const db = admin({ allocate_seller_weekly_commission: [{ commission_cents: 500 }] });
    const out = await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, false);
    expect(out.get("o1")).toBe(500);
    expect(pricing(db.calls).map((c) => c.fn)).toEqual(["allocate_seller_weekly_commission"]);
  });
  it("once activated, a sale is priced by the tier step and never by the weekly one", async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 700, rate_bps: 700, tier: "bronze", source: "tier" } });
    const out = await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true);
    expect(out.get("o1")).toBe(700);
    expect(pricing(db.calls)).toEqual([{ fn: "allocate_seller_tier_commission", args: { _order_id: "o1", _seller_id: "seller", _sale_cents: 10_000 } }]);
  });
  it("activated without the database step, checkout stops instead of charging under the wrong rule", async () => {
    const db = admin({ allocate_seller_weekly_commission: [{ commission_cents: 500 }] });
    await expect(allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).rejects.toThrow(/Commission allocation failed/);
    expect(pricing(db.calls).map((c) => c.fn)).toEqual(["allocate_seller_tier_commission"]);
  });
  it("an empty answer from the tier step also stops checkout", async () => {
    const db = admin({ allocate_seller_tier_commission: {} });
    await expect(allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).rejects.toThrow(/no selling fee returned/);
  });
});

describe("new-seller promotion beside the tiers: the lower valid rate", () => {
  const released = async (run: () => Promise<void>) => { const before = process.env["INTRO_PROMO_RELEASED"]; process.env["INTRO_PROMO_RELEASED"] = "true"; try { await run(); } finally { if (before === undefined) delete process.env["INTRO_PROMO_RELEASED"]; else process.env["INTRO_PROMO_RELEASED"] = before; } };
  const names = (calls: { fn: string }[]) => calls.map((c) => c.fn);
  it("records a partially covered promotion from its retained two-rate allocation", () => released(async () => {
    const base = admin({ allocate_seller_tier_commission: { commission_cents: 800, rate_bps: 800 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 650 });
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { sale_cents: 10_000, promo_cents: 5_000, promotion_enrollments: { rate_bps: 500 } }, error: null }) };
    const db = { ...base, from: () => query }, rates = new Map<string, number>();
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true, rates)).get("o1")).toBe(650);
    expect(rates.get("o1")).toBe(0.065);
  }));
  it("refuses a missing promotional snapshot instead of storing a guessed rate", () => released(async () => {
    const base = admin({ allocate_seller_tier_commission: { commission_cents: 800, rate_bps: 800 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 500 });
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: new Error("offline") }) };
    await expect(allocateOrderCommissions({ ...base, from: () => query }, "seller", [{ id: "o1", itemCents: 10_000 }], true, true, new Map())).rejects.toThrow("promotional fee rate");
  }));
  it("a Standard seller (8%) in the 5% promotion is charged the promotional fee", () => released(async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 800, rate_bps: 800 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 500 });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(500);
    expect(names(db.calls)).toEqual(["allocate_seller_tier_commission", "intro_promo_rate_bps", "apply_intro_promo_commission"]);
  }));
  it("an Elite seller (3%) in the 5% promotion keeps 3% and the promotion's allowance is not spent", () => released(async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 300, rate_bps: 300 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 500 });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(300);
    expect(names(db.calls)).toEqual(["allocate_seller_tier_commission", "intro_promo_rate_bps"]);
  }));
  it("a Gold seller (5%) in the 5% promotion gains nothing from it, so it is not drawn on", () => released(async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 500, rate_bps: 500 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 500 });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(500);
    expect(names(db.calls)).not.toContain("apply_intro_promo_commission");
  }));
  it("a seller with no promotion, or one whose rate cannot be read, pays their own tier rate", () => released(async () => {
    const none = admin({ allocate_seller_tier_commission: { commission_cents: 700, rate_bps: 700 }, intro_promo_rate_bps: null });
    expect((await allocateOrderCommissions(none, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(700);
    const broken = admin({ allocate_seller_tier_commission: { commission_cents: 700, rate_bps: 700 }, apply_intro_promo_commission: 100 });
    expect((await allocateOrderCommissions(broken, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(700);
    expect(names(broken.calls)).not.toContain("apply_intro_promo_commission");
  }));
  it("the promotional step can never make the fee higher than the seller's own rate", () => released(async () => {
    const db = admin({ allocate_seller_tier_commission: { commission_cents: 600, rate_bps: 600 }, intro_promo_rate_bps: 500, apply_intro_promo_commission: 900 });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).get("o1")).toBe(600);
  }));
  it("the weekly fallback still passes every sale to the promotion, unchanged", () => released(async () => {
    const db = admin({ allocate_seller_weekly_commission: [{ commission_cents: 500 }], apply_intro_promo_commission: 300 });
    expect((await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, false)).get("o1")).toBe(300);
    expect(names(db.calls)).toEqual(["allocate_seller_weekly_commission", "apply_intro_promo_commission"]);
  }));
});
