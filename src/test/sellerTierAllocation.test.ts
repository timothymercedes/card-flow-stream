import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { allocateOrderCommissions } from "@/lib/feePolicy.server";

// The new-seller promotion step may run after either rule; these checks are about which rule prices the sale.
const pricing = (calls: { fn: string }[]) => calls.filter((c) => c.fn.startsWith("allocate_"));
const admin = (answers: Record<string, unknown>) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return { calls, rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return fn in answers ? { data: answers[fn], error: null } : { data: null, error: { message: `function ${fn} does not exist` } }; } };
};

describe("which rule prices a real sale", () => {
  it("today (monthly tiers not activated) every sale goes through the weekly rule only", async () => {
    const db = admin({ allocate_seller_weekly_commission: [{ commission_cents: 500 }] });
    const out = await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true);
    expect(out.get("o1")).toBe(500);
    expect(pricing(db.calls).map((c) => c.fn)).toEqual(["allocate_seller_weekly_commission"]);
  });
  it("once activated, a sale is priced by the monthly step and never by the weekly one", async () => {
    const db = admin({ allocate_seller_monthly_commission: { commission_cents: 700, rate_bps: 700, tier: "bronze", source: "tier" } });
    const out = await allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true);
    expect(out.get("o1")).toBe(700);
    expect(pricing(db.calls)).toEqual([{ fn: "allocate_seller_monthly_commission", args: { _order_id: "o1", _seller_id: "seller", _sale_cents: 10_000 } }]);
  });
  it("activated without the database step, checkout stops instead of charging under the wrong rule", async () => {
    const db = admin({ allocate_seller_weekly_commission: [{ commission_cents: 500 }] });
    await expect(allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).rejects.toThrow(/Commission allocation failed/);
    expect(pricing(db.calls).map((c) => c.fn)).toEqual(["allocate_seller_monthly_commission"]);
  });
  it("an empty answer from the monthly step also stops checkout", async () => {
    const db = admin({ allocate_seller_monthly_commission: {} });
    await expect(allocateOrderCommissions(db, "seller", [{ id: "o1", itemCents: 10_000 }], true, true)).rejects.toThrow(/no selling fee returned/);
  });
});
