import { describe, expect, it } from "vitest";
import { mayLiftReduction, reductionNotice, reductionReasons } from "@/lib/payoutRestriction";

describe("temporary payout reductions", () => {
  it("tells the seller the share, the reason, that outside-control orders are not counted and that 100% returns by itself", () => {
    const n = reductionNotice({ id: "r1", pct: 10, reasons: ["refund_rate", "late_rate"], started_at: "2026-12-18T00:00:00Z" });
    expect(n.label).toBe("Payout share temporarily reduced to 10%");
    expect(n.detail).toContain("refunded orders");
    expect(n.detail).toContain("late shipments");
    expect(n.detail).toContain("outside your control are not counted");
    expect(n.detail).toContain("returns to 100% automatically");
  });
  it("never shows an internal code to the seller", () => {
    expect(reductionReasons(["something_new"])).toEqual(["Account risk indicators"]);
    expect(reductionReasons(null)).toEqual([]);
  });
  it("lets staff approve an appeal only for the appealing seller's own reduction, and never their own", () => {
    expect(mayLiftReduction({ appealUserId: "s1", reductionSellerId: "s1", staffId: "a1" })).toBe(true);
    expect(mayLiftReduction({ appealUserId: "s1", reductionSellerId: "s2", staffId: "a1" })).toBe(false);
    expect(mayLiftReduction({ appealUserId: "s1", reductionSellerId: null, staffId: "a1" })).toBe(false);
    expect(mayLiftReduction({ appealUserId: "a1", reductionSellerId: "a1", staffId: "a1" })).toBe(false);
  });
});
