import { describe, expect, it } from "vitest";
import { APPEAL_REVIEW_DAYS, activeProtection, mayLiftReduction, reductionNotice, reductionReasons, reliefReviewProblem } from "@/lib/payoutRestriction";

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
  it("protects a seller for 30 days after an approved appeal, unless a documented review ended that protection", () => {
    const now = Date.parse("2026-12-20T00:00:00Z");
    const rows = [{ id: "r1", relief_until: "2027-01-17T00:00:00Z", ended_at: "2026-12-18T00:00:00Z" }, { id: "r0", relief_until: "2026-12-01T00:00:00Z", ended_at: "2026-11-01T00:00:00Z" }, { id: "r2", relief_until: null, ended_at: null }];
    expect(APPEAL_REVIEW_DAYS).toBe(30);
    expect(activeProtection(rows, [], now)).toEqual({ id: "r1", until: "2027-01-17T00:00:00Z", approvedAt: "2026-12-18T00:00:00Z" });
    expect(activeProtection(rows, ["r1"], now)).toBeNull();
    expect(activeProtection(rows, [], Date.parse("2027-01-18T00:00:00Z"))).toBeNull();
  });
  it("accepts a review only for a described incident that happened after the appeal was approved", () => {
    const base = { note: "Chargeback received today; bank letter on file", approvedAtMs: 1000, nowMs: 5000 };
    expect(reliefReviewProblem({ ...base, incidentAtMs: 3000 })).toBeNull();
    expect(reliefReviewProblem({ ...base, incidentAtMs: 900 })).toContain("after the appeal was approved");
    expect(reliefReviewProblem({ ...base, incidentAtMs: 1000 })).toContain("after the appeal was approved");
    expect(reliefReviewProblem({ ...base, incidentAtMs: 6000 })).toContain("future");
    expect(reliefReviewProblem({ ...base, note: "too short", incidentAtMs: 3000 })).toContain("20+");
  });
});
