import { describe, expect, it } from "vitest";
import { honestStatus, launchVerdict, readinessCounts, type ReadinessRow } from "./launchReadiness";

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
});
