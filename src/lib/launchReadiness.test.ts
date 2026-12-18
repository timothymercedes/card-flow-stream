import { describe, expect, it } from "vitest";
import { honestStatus, launchVerdict, readinessCounts, systemsComplete, type ReadinessRow } from "./launchReadiness";
import { launchReadinessView } from "./launchReadiness.server";

const row = (status: ReadinessRow["status"], extra: Partial<ReadinessRow> = {}): ReadinessRow => ({ id: Math.random().toString(36), phase: "1", item: "x", status, evidence: "ran 3 checks", date: "2026-12-12", environment: "draft", ...extra });
describe("launch readiness", () => {
  it("never shows Passed without evidence, a date and an environment", () => {
    expect(honestStatus(row("passed"))).toBe("passed");
    expect(honestStatus(row("passed", { evidence: " " }))).toBe("not_tested");
    expect(honestStatus({ id: "a", phase: "1", item: "x", status: "passed", evidence: "ran", environment: "draft" })).toBe("not_tested");
    expect(honestStatus({ id: "a", phase: "1", item: "x", status: "ready", evidence: "ran", date: "2026-12-12" })).toBe("not_tested");
    expect(honestStatus(row("failed", { evidence: "" }))).toBe("failed");
  });
  it("counts each status", () => expect(readinessCounts([row("passed"), row("passed"), row("blocked"), row("not_tested")])).toEqual({ not_tested: 1, partial: 0, passed: 2, failed: 0, blocked: 1, ready: 0 }));
  it("is not ready while anything is failed, blocked, untested or only passed in testing", () => {
    expect(launchVerdict([]).ready).toBe(false);
    expect(launchVerdict([row("ready"), row("failed")])).toEqual({ ready: false, reason: "1 failed" });
    expect(launchVerdict([row("ready"), row("blocked")]).ready).toBe(false);
    expect(launchVerdict([row("ready"), row("not_tested")]).ready).toBe(false);
    expect(launchVerdict([row("partial")])).toEqual({ ready: false, reason: "1 partially verified" });
    expect(launchVerdict([row("ready"), row("passed")]).ready).toBe(false);
    expect(launchVerdict([row("ready"), row("ready", { evidence: "" })]).ready).toBe(false);
  });
  it("is ready only when every row is approved for production with evidence", () => expect(launchVerdict([row("ready"), row("ready")]).ready).toBe(true));
  it("keeps the reconciled totals (Dec 18: the closed $9.50 record counts): 68 of 79 checks and 11 of 18 systems", () => {
    const view = launchReadinessView();
    const counts = readinessCounts(view.rows.map((r) => ({ ...r, status: honestStatus(r) })));
    expect(view.rows).toHaveLength(79);
    expect(counts.passed).toBe(68);
    expect(view.systems).toHaveLength(18);
    expect(systemsComplete(view.systems ?? [])).toBe(11);
    // Registration is complete on published-site records; Apple stays deferred, so its row is still not passed.
    expect(view.systems?.find((s) => s.n === 4)?.status).toBe("complete");
    expect(view.systems?.find((s) => s.n === 8)?.remaining).toMatch(/CJ/);
    // Shipping is complete on the physical delivery. Payouts: every real account is on request (Dec 18 2026), which lifts
    // the failure but is not a pass until a delivered sale reaches a confirmed bank payout.
    expect(view.systems?.find((s) => s.n === 14)?.status).toBe("complete");
    expect(view.systems?.find((s) => s.n === 11)?.status).toBe("partial");
    expect(view.rows.find((r) => r.id === "p4-auto-payouts")?.status).toBe("partial");
    expect(view.rows.find((r) => r.id === "p2-social")?.status).toBe("not_tested");
  });
});
