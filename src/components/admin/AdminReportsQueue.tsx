import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { assignReportToMeFn, listReportsFn, updateReportStatusFn } from "@/lib/moderation.functions";
import { CASE_STATUS_LABEL, MIN_REASON, OPEN_CASE_STATUSES, REASON_REQUIRED, caseActionProblem, caseNumber, filterCases, type CaseFilter, type ReportCase } from "@/lib/reportCases";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { UserLink } from "./UserLink";
import { AdminUserDossier } from "./AdminUserDossier";

const STATUSES = ["open", "investigating", "escalated", "resolved", "dismissed"] as const;
type Status = (typeof STATUSES)[number];
type Row = ReportCase & { subject_type?: string | null; subject_ref_id?: string | null; category?: string | null; description?: string | null; resolution_notes?: string | null; created_at: string; resolved_at?: string | null };
const field = "h-11 rounded-lg border border-border bg-card px-3 text-sm outline-hidden focus-visible:border-primary";
const NEXT_LABEL: Record<string, string> = { investigating: "Take under review", escalated: "Escalate", resolved: "Resolve", dismissed: "Close without action" };

/**
 * Report cases: filters for status, assignment and priority, and one workspace per case with its number, reason,
 * people, related item, assignment and history note. Decisions need a written reason, a decided case cannot be decided
 * again, and a staff member who is part of a case cannot handle it; the server applies the same rules.
 */
/** initialReport opens that exact case (whatever its status) and brings it into view. */
export function AdminReportsQueue({ initialReport, openOnly = false }: { initialReport?: string; openOnly?: boolean } = {}) {
  const { user } = useAuth();
  const me = user?.id ?? "";
  const [status, setStatus] = useState<Status | "">(initialReport || openOnly ? "" : "open");
  const [filter, setFilter] = useState<CaseFilter>({ assignment: "all", severity: "all" });
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [openUser, setOpenUser] = useState<string | null>(null);
  const [openCase, setOpenCase] = useState<string | null>(initialReport ?? null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useServerFn(listReportsFn), update = useServerFn(updateReportStatusFn), assign = useServerFn(assignReportToMeFn);

  async function refresh() {
    setState("loading");
    try { const r = await list({ data: { ...(status ? { status } : {}), ...(openOnly && !status ? { openOnly: true } : {}), limit: 200 } }); setRows(r.rows as Row[]); setState("ready"); }
    catch { setState("error"); }
  }
  useEffect(() => { void refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [status]);

  async function act(r: Row, next: Status) {
    const problem = caseActionProblem(me, r, next, notes);
    if (problem) return toast.error(problem);
    setBusy(true);
    try { await update({ data: { reportId: r.id, status: next, ...(notes.trim() ? { notes: notes.trim() } : {}) } }); toast.success(`Case ${caseNumber(r.id)}: ${CASE_STATUS_LABEL[next]?.toLowerCase()}`); setNotes(""); await refresh(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "The case could not be updated."); await refresh(); }
    finally { setBusy(false); }
  }
  async function take(r: Row) {
    setBusy(true);
    try { await assign({ data: { reportId: r.id } }); toast.success(`Case ${caseNumber(r.id)} is assigned to you`); await refresh(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "The case could not be assigned."); }
    finally { setBusy(false); }
  }

  const shown = filterCases(rows, me, filter);
  const wantedMissing = !!initialReport && state === "ready" && !rows.some((r) => r.id === initialReport);
  useEffect(() => {
    if (!initialReport || state !== "ready") return;
    document.getElementById(`case-${initialReport}`)?.scrollIntoView({ block: "center" });
  }, [initialReport, state]);
  return (
    <div className="space-y-3" data-testid="report-cases">
      <div className="flex flex-wrap gap-2">
        <label><span className="sr-only">Status</span><select value={status} onChange={(e) => setStatus(e.target.value as Status | "")} className={field}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{CASE_STATUS_LABEL[s]}</option>)}</select></label>
        <label><span className="sr-only">Assignment</span><select value={filter.assignment} onChange={(e) => setFilter({ ...filter, assignment: e.target.value as NonNullable<CaseFilter["assignment"]> })} className={field}><option value="all">Everyone’s cases</option><option value="mine">Assigned to me</option><option value="unassigned">Unassigned</option></select></label>
        <label><span className="sr-only">Priority</span><select value={filter.severity} onChange={(e) => setFilter({ ...filter, severity: e.target.value })} className={field}><option value="all">All priorities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <span className="ml-auto self-center text-sm text-muted-foreground">{state === "ready" ? `${shown.length} ${shown.length === 1 ? "case" : "cases"}` : ""}</span>
      </div>
      {wantedMissing && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">That case is not among the newest 200 with this status. Choose “All statuses” or search by the member instead.</p>}
      {state === "loading" ? <p role="status" className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">Loading cases…</p>
        : state === "error" ? <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">Cases couldn’t load. <Button variant="outline" size="sm" className="ml-2" onClick={() => void refresh()}>Try again</Button></div>
        : shown.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No cases match these filters.</p>
        : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            <PagedRecords rows={shown} as="li" label="cases" reveal={(r) => r.id === initialReport}>{(page) => page.map((r) => {
              const expanded = openCase === r.id, open = (OPEN_CASE_STATUSES as readonly string[]).includes(r.status);
              const conflict = me === r.reporter_id || me === r.subject_user_id;
              return (
                <li key={r.id} id={`case-${r.id}`}>
                  <button type="button" onClick={() => { setOpenCase(expanded ? null : r.id); setNotes(""); }} aria-expanded={expanded} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-foreground/5">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{caseNumber(r.id)} · {r.category ?? "Report"}</span>
                      <span className="block truncate text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()} · {r.severity ?? "normal"} priority · {r.assigned_admin_id ? (r.assigned_admin_id === me ? "assigned to you" : "assigned") : "unassigned"}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{CASE_STATUS_LABEL[r.status] ?? r.status}</span>
                  </button>
                  {expanded && (
                    <div className="space-y-3 border-t border-border px-4 py-4 text-sm">
                      <p className="whitespace-pre-wrap break-words">{r.description || "No description was given."}</p>
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                        <dt className="text-muted-foreground">Reported by</dt><dd>{r.reporter_id ? <UserLink userId={r.reporter_id} onOpen={setOpenUser} /> : "—"}</dd>
                        <dt className="text-muted-foreground">Reported member</dt><dd>{r.subject_user_id ? <UserLink userId={r.subject_user_id} onOpen={setOpenUser} /> : "—"}</dd>
                        <dt className="text-muted-foreground">About</dt><dd className="break-all">{r.subject_type ?? "—"}{r.subject_ref_id ? ` · ${r.subject_ref_id}` : ""}</dd>
                        <dt className="text-muted-foreground">Assigned to</dt><dd>{r.assigned_admin_id ? <UserLink userId={r.assigned_admin_id} onOpen={setOpenUser} /> : "Nobody yet"}</dd>
                        {r.resolution_notes && <><dt className="text-muted-foreground">Decision note</dt><dd className="break-words">{r.resolution_notes}</dd></>}
                      </dl>
                      <p className="text-xs text-muted-foreground">Open a member’s name to see their account history, earlier reports and restrictions. Never tell the reported member who reported them.</p>
                      {conflict ? <p role="alert" className="text-sm text-destructive">You are part of this case, so another staff member must handle it.</p>
                        : open ? (
                          <div className="space-y-2 border-t border-border pt-3">
                            {r.assigned_admin_id !== me && <Button variant="outline" size="sm" disabled={busy} onClick={() => void take(r)}>Assign to myself</Button>}
                            <label className="block"><span className="mb-1 block font-medium">Reason or note (required to resolve, close or escalate)</span>
                              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} className="w-full rounded-lg border border-border bg-background p-2 text-sm outline-hidden focus-visible:border-primary" /></label>
                            <div className="flex flex-wrap gap-2">
                              {(["investigating", "escalated", "resolved", "dismissed"] as const).filter((s) => s !== r.status).map((s) => (
                                <Button key={s} size="sm" variant={s === "resolved" ? "default" : "outline"} disabled={busy || ((REASON_REQUIRED as readonly string[]).includes(s) && notes.trim().length < MIN_REASON)} onClick={() => void act(r, s)}>{NEXT_LABEL[s]}</Button>
                              ))}
                            </div>
                          </div>
                        ) : <p className="text-sm text-muted-foreground">This case was decided{r.resolved_at ? ` on ${new Date(r.resolved_at).toLocaleDateString()}` : ""}.</p>}
                    </div>
                  )}
                </li>
              );
            })}</PagedRecords>
          </ul>
        )}
      {openUser && <AdminUserDossier userId={openUser} onClose={() => setOpenUser(null)} onOpenUser={setOpenUser} />}
    </div>
  );
}
