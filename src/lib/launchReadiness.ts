/** Launch Readiness checklist: shared types and counting. The records themselves stay on the server (Owner-only). */
export const READINESS_STATUSES = ["not_tested", "partial", "passed", "failed", "blocked", "ready"] as const;
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];
export const READINESS_LABEL: Record<ReadinessStatus, string> = {
  not_tested: "Not Tested", partial: "Partially Verified", passed: "Passed", failed: "Failed", blocked: "Blocked", ready: "Ready for Production",
};
export type ReadinessRow = {
  id: string; phase: string; item: string; status: ReadinessStatus;
  /** What was actually run and what it showed. Empty for Not Tested. */
  evidence: string;
  /** "simulated" = sample or locally signed data; "sandbox" = real test-mode provider round trip; "isolated" = this draft's own data or a throwaway database. */
  kind?: "simulated" | "sandbox" | "isolated" | "browser" | "read-only";
  date?: string; environment?: string; commit?: string;
  dependency?: string; blocker?: string;
  /** Separate from status: is the code finished, or is only outside verification left? Never promotes status. */
  development?: DevelopmentState;
  /** The exact action the Owner or an outside party must take next. */
  ownerAction?: string;
};
export type DevelopmentState = "complete" | "external_pending" | "incomplete";
export const DEVELOPMENT_LABEL: Record<DevelopmentState, string> = {
  complete: "Development complete", external_pending: "Development complete — external verification pending", incomplete: "Development incomplete",
};
/** One of the Owner's 18 launch systems. "complete" = everything testable before release passed on recorded evidence. */
export type LaunchSystem = { n: number; name: string; status: "complete" | "partial" | "failed" | "blocked"; remaining: string };
export const SYSTEM_LABEL: Record<LaunchSystem["status"], string> = { complete: "Complete", partial: "Partially verified", failed: "Failed", blocked: "Blocked" };
export const systemsComplete = (systems: readonly LaunchSystem[]) => systems.filter((s) => s.status === "complete").length;
export type ReadinessView = { generatedAt: string; commit: string; environment: string; rows: ReadinessRow[]; systems?: LaunchSystem[] };

export function readinessCounts(rows: ReadinessRow[]): Record<ReadinessStatus, number> {
  const out: Record<ReadinessStatus, number> = { not_tested: 0, partial: 0, passed: 0, failed: 0, blocked: 0, ready: 0 };
  for (const r of rows) out[r.status] += 1;
  return out;
}
/** A row may be called Passed or Ready only with recorded evidence, a date and an environment; otherwise it is Not Tested. */
export function honestStatus(r: ReadinessRow): ReadinessStatus {
  if ((r.status === "passed" || r.status === "ready") && !(r.evidence.trim() && r.date && r.environment)) return "not_tested";
  return r.status;
}
/** Nothing is ready to launch while any row is failed, blocked or untested. */
export function launchVerdict(rows: ReadinessRow[]): { ready: boolean; reason: string } {
  const c = readinessCounts(rows.map((r) => ({ ...r, status: honestStatus(r) })));
  if (!rows.length) return { ready: false, reason: "No checks are recorded." };
  if (c.failed) return { ready: false, reason: `${c.failed} failed` };
  if (c.blocked) return { ready: false, reason: `${c.blocked} blocked` };
  if (c.not_tested) return { ready: false, reason: `${c.not_tested} not tested` };
  if (c.partial) return { ready: false, reason: `${c.partial} partially verified` };
  if (c.passed) return { ready: false, reason: `${c.passed} passed in testing but not yet approved for production` };
  return { ready: true, reason: "Every check is approved for production." };
}
