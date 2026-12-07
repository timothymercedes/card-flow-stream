import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { decideTimeCorrection, getOwnerShiftDetail, getOwnerTimesheets, getTimeReviewers, setTimeReviewer } from "@/lib/staffTimesheet.functions";
import { CorrectionDecision, CorrectionHistoryRow, staffName as who } from "./TimeCorrectionCards";
import { ACTIVITY_DISCLAIMER, activityLine, dayRange, easternDateTime, easternDayLabel, easternTime, easternWeekStart, formatDuration, rangeTotals, shiftTotals, type Shift } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";


function ShiftDetail({ shift }: { shift: Shift }) {
  const load = useServerFn(getOwnerShiftDetail);
  const q = useQuery({ queryKey: ["owner-shift-detail", shift.id], queryFn: () => load({ data: { id: shift.id } }), staleTime: 0, gcTime: 0 });
  if (q.isPending) return <p role="status" className="mt-2 text-xs text-muted-foreground">Loading…</p>;
  if (q.isError || q.data.error || !q.data.detail) return <p role="alert" className="mt-2 text-xs text-destructive">{q.data?.error ?? "This shift could not be loaded."}</p>;
  const { work } = q.data.detail;
  return (
    <div data-testid="shift-detail" className="mt-2 rounded-lg bg-muted p-3 text-xs">
      <p className="font-bold">Staff actions the server recorded during this shift</p>
      {work.length ? <ul className="mt-1 space-y-0.5">{work.map((w, i) => <li key={i}>{easternTime(w.at)} · {w.action.replace(/_/g, " ")}{w.record ? ` (${w.record.replace(/_/g, " ")})` : ""}</li>)}</ul> : <p className="mt-1 text-muted-foreground">No recorded staff actions in this shift.</p>}
      <p className="mt-2 text-muted-foreground">Only the action, the kind of record and the time are shown. Contents and reasons stay in the audit history.</p>
    </div>
  );
}

/** Owner only: who may decide the Owner's own correction requests. Appointments are kept after they end. */
function ReviewerSettings() {
  const load = useServerFn(getTimeReviewers), set = useServerFn(setTimeReviewer);
  const q = useQuery({ queryKey: ["time-reviewers"], queryFn: () => load(), staleTime: 0, gcTime: 0, retry: false });
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const change = async (input: { username?: string; userId?: string; active: boolean }) => {
    setBusy(true); setError(null);
    try { const res = await set({ data: input }); if (res.ok) { toast.success(input.active ? "Reviewer appointed." : "Appointment ended. The record of it is kept."); setName(""); await q.refetch(); } else setError(res.error ?? "That could not be saved."); }
    catch { setError("That could not be saved. Nothing was changed."); } finally { setBusy(false); }
  };
  return (
    <section data-testid="reviewer-settings" className="rounded-xl border bg-card p-4">
      <h2 className="font-bold">Independent reviewer for your own corrections</h2>
      <p className="mt-1 text-sm text-muted-foreground">You cannot approve a correction to your own hours. An Admin you appoint here decides those requests. They see only your correction requests, never anyone's timesheet, and they cannot decide staff corrections.</p>
      {q.isPending ? <p role="status" className="mt-2 text-sm text-muted-foreground">Loading…</p> : !q.data?.available ? (
        <p role="status" data-testid="reviewer-off" className="mt-2 rounded-lg bg-muted p-3 text-sm"><strong>Not switched on yet.</strong> Independent review needs a database addition that is waiting for your approval. Until then your own correction requests stay pending and nobody, including you, can decide them.</p>
      ) : <>
        {q.data.error && <p role="alert" className="mt-2 text-sm text-destructive">{q.data.error}</p>}
        <ul className="mt-2 divide-y divide-border">{q.data.reviewers.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
            <p className="min-w-0"><span className="font-bold">{who(r)}</span> <span className="text-muted-foreground">· {r.active ? "Reviewer" : r.ended_at ? `Ended ${easternDateTime(r.ended_at)} ET` : "No longer an Admin"} · appointed {easternDateTime(r.appointed_at)} ET</span></p>
            {!r.ended_at && <Button variant="outline" className="min-h-11 shrink-0" disabled={busy} onClick={() => void change({ userId: r.staff_id, active: false })}>End</Button>}
          </li>
        ))}{!q.data.reviewers.length && <li className="py-2 text-sm text-muted-foreground">Nobody is appointed. Your own corrections will wait until someone is.</li>}</ul>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input aria-label="Admin username to appoint" placeholder="Admin username" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} className="min-h-11" />
          <Button className="min-h-11" disabled={busy || name.trim().length < 2} onClick={() => void change({ username: name.trim(), active: true })}>Appoint</Button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-destructive">{error}</p>}
      </>}
    </section>
  );
}

const shiftState = (s: Shift | undefined) => !s || s.clock_out ? "Clocked out" : s.breaks.some((b) => !b.ended_at) ? "On break" : "Clocked in";

/**
 * Every staff member's hours for one week, for the Owner only: the server refuses anyone else, so this
 * shows "access denied" rather than data when another role opens it. `compact` is the short summary
 * used inside the Roles tab; the full view adds each shift, the work done in it and correction decisions.
 */
export function OwnerTimesheetsPanel({ compact = false, onOpenFull }: { compact?: boolean; onOpenFull?: () => void }) {
  const { user, loading } = useAuth();
  const load = useServerFn(getOwnerTimesheets), decide = useServerFn(decideTimeCorrection);
  const thisMonday = easternWeekStart(new Date());
  const [from, setFrom] = useState(thisMonday), [to, setTo] = useState(() => shiftCalendarDay(thisMonday, 6));
  const [staff, setStaff] = useState("all"), [status, setStatus] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to && shiftCalendarDay(from, 92) >= to;
  const q = useQuery({ queryKey: ["owner-timesheets", user?.id, from, to], enabled: !!user && !loading && valid, queryFn: () => load({ data: dayRange(from, to) }), staleTime: 0, gcTime: 0, retry: false, refetchInterval: 60_000, placeholderData: (prev) => prev });
  const [open, setOpen] = useState<string | null>(null);
  const everyone = useMemo(() => {
    const by = new Map<string, Shift[]>();
    for (const s of q.data?.shifts ?? []) by.set(s.staff_id, [...(by.get(s.staff_id) ?? []), s]);
    return [...by.entries()].flatMap(([id, shifts]) => { const first = shifts[0]; return first ? [{ id, shifts, name: who(first), role: first.staff_role, total: rangeTotals(shifts, from, to, now) }] : []; });
  }, [q.data, from, to, now]);
  const people = staff === "all" ? everyone : everyone.filter((p) => p.id === staff);

  if (loading || (user && valid && q.isPending)) return <p role="status" className="text-sm text-muted-foreground">Checking owner access…</p>;
  if (!user || q.isError || (valid && !q.data)) return <p role="alert" className="text-sm">Access denied. Only the Owner can see staff hours.</p>;
  if (q.data && !q.data.installed) return <p role="status" data-testid="timesheets-off" className="rounded-xl border bg-card p-4 text-sm"><strong>Staff hours are not being recorded.</strong> The time-clock records are not in the database. Nothing is being recorded about staff working time.</p>;
  if (q.data?.error) return <p role="alert" className="text-sm text-destructive">{q.data.error}</p>;
  const data = q.data ?? { shifts: [], corrections: [], pending: [], viewerId: user.id };
  const move = (days: number) => { setFrom(shiftCalendarDay(from, days)); setTo(shiftCalendarDay(to, days)); };
  const span = Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000) + 1;
  const range = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{compact ? "Staff hours" : "Company timesheet"} · {easternDayLabel(from)} to {easternDayLabel(to)} <span className="text-xs font-semibold text-muted-foreground">Eastern Time</span></h2>
        <div className="flex gap-1"><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Earlier dates" disabled={!valid} onClick={() => move(-span)}><ChevronLeft /></Button><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Later dates" disabled={!valid || to >= easternDate(new Date())} onClick={() => move(span)}><ChevronRight /></Button></div></div>
      {!compact && <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="text-xs font-semibold">From<Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 min-h-11" /></label>
        <label className="text-xs font-semibold">To<Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="mt-1 min-h-11" /></label>
        <label className="text-xs font-semibold">Staff member<select value={staff} onChange={(e) => setStaff(e.target.value)} className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="all">Everyone</option>{everyone.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === data.viewerId ? " (you)" : ""}</option>)}</select></label>
      </div>}
      {!valid && <p role="alert" className="text-sm font-semibold text-destructive">Choose a start date on or before the end date, at most 3 months apart.</p>}
    </div>
  );
  if (compact) return (
    <section data-testid="staff-hours-summary" className="pb-panel space-y-3 p-4">
      {range}
      {!people.length ? <p className="text-sm text-muted-foreground">No one has clocked in this week.</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-xs">
          <thead className="text-muted-foreground"><tr><th className="p-2">Staff</th><th className="p-2">Role</th><th className="p-2">Now</th><th className="p-2">Last clock-in</th><th className="p-2">Last clock-out</th><th className="p-2 text-right">Hours this week</th></tr></thead>
          <tbody>{people.map((p) => { const last = p.shifts[p.shifts.length - 1]; return (
            <tr key={p.id} className="border-t border-border"><td className="p-2 font-bold">{p.name}{p.id === data.viewerId ? " (you)" : ""}</td><td className="p-2 capitalize">{p.role}</td><td className="p-2">{shiftState(last)}</td>
              <td className="p-2 whitespace-nowrap">{last ? easternDateTime(last.clock_in) : "—"}</td><td className="p-2 whitespace-nowrap">{last?.clock_out ? easternDateTime(last.clock_out) : "—"}</td><td className="p-2 text-right font-bold tabular-nums">{formatDuration(p.total.working)}</td></tr>
          ); })}</tbody>
        </table></div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Only you can see this. Times are Eastern. {data.pending.length ? `${data.pending.length} correction${data.pending.length === 1 ? "" : "s"} waiting.` : ""}</p>
        {onOpenFull && <Button variant="outline" className="min-h-11" onClick={onOpenFull}>Open full timesheets</Button>}</div>
    </section>
  );
  const history = data.corrections.filter((c) => (status === "all" || c.status === status) && (staff === "all" || c.staff_id === staff));
  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-4"><h2 className="font-bold">Corrections waiting <span className="text-muted-foreground">({data.pending.length})</span></h2>
        {data.pending.length ? <ul className="divide-y divide-border">{data.pending.map((c) => <CorrectionDecision key={c.id} c={c} decide={decide} onDone={() => void q.refetch()}
          blocked={c.staff_id === data.viewerId ? "This is your own request. You cannot decide it; it waits for the independent reviewer." : undefined} />)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Nothing waiting.</p>}
      </section>
      <section className="rounded-xl border bg-card p-4">
        {range}
        {!people.length ? <p className="mt-3 text-sm text-muted-foreground">No shifts in these dates.</p> : <ul className="mt-3 space-y-4">{people.map((p) => (
          <li key={p.id} data-testid="staff-week" className="rounded-lg border border-border p-3">
            <p className="text-sm font-black">{p.name}{p.id === data.viewerId ? " (you)" : ""} <span className="font-semibold capitalize text-muted-foreground">· {p.role} · {shiftState(p.shifts[p.shifts.length - 1])}</span></p>
            <p className="text-sm">Total hours: <strong>{formatDuration(p.total.working)}</strong> <span className="text-muted-foreground">(clocked {formatDuration(p.total.clocked)}, breaks {formatDuration(p.total.breaks)})</span></p>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-xs">
              <thead className="text-muted-foreground"><tr><th className="p-2">Date</th><th className="p-2">Clock in</th><th className="p-2">Clock out</th><th className="p-2">Breaks</th><th className="p-2">Hours</th><th className="p-2"><span className="sr-only">Details</span></th></tr></thead>
              <tbody>{p.shifts.map((s) => { const t = shiftTotals(s, now); return [
                <tr key={s.id} className="border-t border-border align-top">
                  <td className="p-2 whitespace-nowrap font-semibold">{easternDayLabel(easternDate(new Date(s.clock_in)))}</td>
                  <td className="p-2 whitespace-nowrap">{easternTime(s.clock_in)}</td>
                  <td className="p-2 whitespace-nowrap">{s.clock_out ? easternTime(s.clock_out) : "Still clocked in"}</td>
                  <td className="p-2">{s.breaks.length ? s.breaks.map((b, i) => <span key={i} className="block whitespace-nowrap">{easternTime(b.started_at)} – {b.ended_at ? easternTime(b.ended_at) : "now"}</span>) : "—"}</td>
                  <td className="p-2 whitespace-nowrap font-bold">{formatDuration(t.working)}</td>
                  <td className="p-2 text-right"><Button variant="outline" className="min-h-11 shrink-0" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>Recorded actions</Button></td>
                </tr>,
                <tr key={`${s.id}-a`}><td colSpan={6} className="px-2 pb-2 text-muted-foreground">
                  {(s.corrected || s.from_correction) && <span className="block font-semibold text-primary">{s.from_correction ? "Added by an approved correction (never clocked)." : `Corrected. First recorded as ${easternDateTime(s.recorded_clock_in)} – ${s.recorded_clock_out ? easternTime(s.recorded_clock_out) : ""}; that record is kept.`}</span>}
                  {s.pending_correction && <span className="block font-semibold">A correction for this shift is waiting.</span>}
                  {activityLine(s, now)}{open === s.id && <ShiftDetail shift={s} />}</td></tr>,
              ]; })}</tbody>
            </table></div>
          </li>
        ))}</ul>}
        <p className="mt-3 text-xs text-muted-foreground">Hours are clocked time minus breaks, nothing else. {ACTIVITY_DISCLAIMER}</p>
      </section>
      <section data-testid="correction-history" className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Correction history</h2>
          <label className="text-xs font-semibold">Show <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="ml-1 min-h-11 rounded-md border border-input bg-background px-3 text-sm"><option value="all">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label></div>
        {history.length ? <ul className="mt-1 divide-y divide-border">{history.map((c) => <CorrectionHistoryRow key={c.id} c={c} />)}</ul> : <p className="mt-1 text-sm text-muted-foreground">No correction requests{status === "all" ? "" : ` marked ${status}`}.</p>}
        <p className="mt-2 text-xs text-muted-foreground">Requests and decisions are permanent. They cannot be edited or deleted, and the times first recorded are always kept.</p>
      </section>
      <ReviewerSettings />
    </div>
  );
}
