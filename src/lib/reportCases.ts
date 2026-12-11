// Report case rules shared by the case screen and the server step (pure, client-safe).
export type ReportCase = { id: string; reporter_id: string | null; subject_user_id: string | null; status: string; severity?: string | null; assigned_admin_id?: string | null };
export const OPEN_CASE_STATUSES = ["open", "investigating", "escalated"] as const;
export const CASE_STATUS_LABEL: Record<string, string> = { open: "New", investigating: "Under review", escalated: "Escalated", resolved: "Resolved", dismissed: "Closed" };
/** Decisions that end or raise a case need a written reason. */
export const REASON_REQUIRED = ["resolved", "dismissed", "escalated"] as const;
export const MIN_REASON = 10;
export const caseNumber = (id: string) => `R-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

/** Why a staff member may not take this step on a case, or null when they may. */
export function caseActionProblem(actorId: string, report: ReportCase, next: string, notes?: string | null): string | null {
  if (actorId === report.reporter_id || actorId === report.subject_user_id) return "You are part of this case, so another staff member must handle it.";
  if (!(OPEN_CASE_STATUSES as readonly string[]).includes(report.status)) return "This case has already been decided.";
  if (next === report.status) return "The case is already in that state.";
  if ((REASON_REQUIRED as readonly string[]).includes(next) && (notes ?? "").trim().length < MIN_REASON) return `Write the reason (at least ${MIN_REASON} characters).`;
  return null;
}

export type CaseFilter = { assignment?: "all" | "mine" | "unassigned"; severity?: string };
export function filterCases<T extends ReportCase>(rows: readonly T[], viewerId: string, f: CaseFilter): T[] {
  return rows.filter((r) => (f.assignment === "mine" ? r.assigned_admin_id === viewerId : f.assignment === "unassigned" ? !r.assigned_admin_id : true)
    && (!f.severity || f.severity === "all" || (r.severity ?? "") === f.severity));
}
