import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { decideTimeCorrection, getOwnerShiftDetail, getOwnerTimesheets } from "@/lib/staffTimesheet.functions";
import { ACTIVITY_LABELS, activitySummary, easternDateTime, easternDayLabel, easternTime, easternWeekStart, formatDuration, shiftTotals, weekRange, weekTotals, type Correction, type Shift } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";

const who = (r: { username?: string | null; staff_id: string }) => `@${r.username ?? r.staff_id.slice(0, 8)}`;

function ShiftDetail({ shift }: { shift: Shift }) {
  const load = useServerFn(getOwnerShiftDetail);
  const q = useQuery({ queryKey: ["owner-shift-detail", shift.id], queryFn: () => load({ data: { id: shift.id } }), staleTime: 0, gcTime: 0 });
  if (q.isPending) return <p role="status" className="mt-2 text-xs text-muted-foreground">Loading…</p>;
  if (q.isError || q.data.error || !q.data.detail) return <p role="alert" className="mt-2 text-xs text-destructive">{q.data?.error ?? "This shift could not be loaded."}</p>;
  const { work } = q.data.detail;
  return (
    <div data-testid="shift-detail" className="mt-2 rounded-lg bg-muted p-3 text-xs">
      <p className="font-bold">Work recorded in the admin action history during this shift</p>
      {work.length ? <ul className="mt-1 space-y-0.5">{work.map((w, i) => <li key={i}>{easternTime(w.at)} · {w.action.replace(/_/g, " ")}{w.record ? ` (${w.record.replace(/_/g, " ")})` : ""}</li>)}</ul> : <p className="mt-1 text-muted-foreground">No recorded staff actions in this shift.</p>}
      <p className="mt-2 text-muted-foreground">Only the action, the kind of record and the time are shown. Contents and reasons stay in the audit history.</p>
    </div>
  );
}

function Decide({ c, onDone }: { c: Correction; onDone: () => void }) {
  const decide = useServerFn(decideTimeCorrection);
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const go = async (approve: boolean) => {
    if (!approve && note.trim().length < 5) { setError("Say why the correction is rejected."); return; }
    setBusy(true); setError(null);
    try { const res = await decide({ data: { id: c.id, approve, note: note.trim() } }); if (res.ok) { toast.success(approve ? "Correction approved. The original times are kept in the record." : "Correction rejected. The staff member is told why."); onDone(); } else setError(res.error ?? "The decision could not be saved."); }
    catch { setError("The decision could not be saved. Nothing was changed."); } finally { setBusy(false); }
  };
  return (
    <li data-testid="pending-correction" className="space-y-2 py-3 text-sm">
      <p className="font-bold">{who(c)} {c.shift_id ? "asks to change a shift" : "asks to add a shift that was not clocked"}</p>
      {c.original_clock_in && <p className="text-xs text-muted-foreground">Recorded: {easternDateTime(c.original_clock_in)} – {c.original_clock_out ? easternTime(c.original_clock_out) : ""}</p>}
      <p className="text-xs">Requested: <strong>{easternDateTime(c.requested_clock_in)} – {easternTime(c.requested_clock_out)}</strong></p>
      <p className="text-xs text-muted-foreground">Reason: {c.reason}</p>
      <Input aria-label={`Note for ${who(c)}`} placeholder="Note (required to reject)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="min-h-11" />
      {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
      <div className="flex gap-2"><Button className="min-h-11" disabled={busy} onClick={() => void go(true)}>Approve</Button><Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void go(false)}>Reject</Button></div>
    </li>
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
  const load = useServerFn(getOwnerTimesheets);
  const [monday, setMonday] = useState(() => easternWeekStart(new Date()));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const q = useQuery({ queryKey: ["owner-timesheets", user?.id, monday], enabled: !!user && !loading, queryFn: () => load({ data: weekRange(monday) }), staleTime: 0, gcTime: 0, retry: false, refetchInterval: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const people = useMemo(() => {
    const by = new Map<string, Shift[]>();
    for (const s of q.data?.shifts ?? []) by.set(s.staff_id, [...(by.get(s.staff_id) ?? []), s]);
    return [...by.entries()].flatMap(([id, shifts]) => { const first = shifts[0]; return first ? [{ id, shifts, name: who(first), role: first.staff_role, week: weekTotals(shifts, monday, now).week }] : []; });
  }, [q.data, monday, now]);

  if (loading || (user && q.isPending)) return <p role="status" className="text-sm text-muted-foreground">Checking owner access…</p>;
  if (!user || q.isError || !q.data) return <p role="alert" className="text-sm">Access denied. Only the Owner can see staff hours.</p>;
  if (!q.data.installed) return <p role="status" data-testid="timesheets-off" className="rounded-xl border bg-card p-4 text-sm"><strong>Staff hours are not being recorded.</strong> The time-clock records are not in the database. Nothing is being recorded about staff working time.</p>;
  if (q.data.error) return <p role="alert" className="text-sm text-destructive">{q.data.error}</p>;
  const week = (
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{compact ? "Staff hours" : "Week"} of {easternDayLabel(monday)} <span className="text-xs font-semibold text-muted-foreground">Monday to Sunday, Eastern Time</span></h2>
      <div className="flex gap-1"><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous week" onClick={() => setMonday(shiftCalendarDay(monday, -7))}><ChevronLeft /></Button><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next week" disabled={monday === easternWeekStart(new Date())} onClick={() => setMonday(shiftCalendarDay(monday, 7))}><ChevronRight /></Button></div></div>
  );
  if (compact) return (
    <section data-testid="staff-hours-summary" className="pb-panel space-y-3 p-4">
      {week}
      {!people.length ? <p className="text-sm text-muted-foreground">No one has clocked in this week.</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-xs">
          <thead className="text-muted-foreground"><tr><th className="p-2">Staff</th><th className="p-2">Role</th><th className="p-2">Now</th><th className="p-2">Last clock-in</th><th className="p-2">Last clock-out</th><th className="p-2 text-right">Hours this week</th></tr></thead>
          <tbody>{people.map((p) => { const last = p.shifts[p.shifts.length - 1]; return (
            <tr key={p.id} className="border-t border-border"><td className="p-2 font-bold">{p.name}</td><td className="p-2 capitalize">{p.role}</td><td className="p-2">{shiftState(last)}</td>
              <td className="p-2 whitespace-nowrap">{last ? easternDateTime(last.clock_in) : "—"}</td><td className="p-2 whitespace-nowrap">{last?.clock_out ? easternDateTime(last.clock_out) : "—"}</td><td className="p-2 text-right font-bold tabular-nums">{formatDuration(p.week.working)}</td></tr>
          ); })}</tbody>
        </table></div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Only you can see this. {q.data.pending.length ? `${q.data.pending.length} correction${q.data.pending.length === 1 ? "" : "s"} waiting for your decision.` : ""}</p>
        {onOpenFull && <Button variant="outline" className="min-h-11" onClick={onOpenFull}>Open full timesheets</Button>}</div>
    </section>
  );
  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-4"><h2 className="font-bold">Corrections waiting for you <span className="text-muted-foreground">({q.data.pending.length})</span></h2>
        {q.data.pending.length ? <ul className="divide-y divide-border">{q.data.pending.map((c) => <Decide key={c.id} c={c} onDone={() => void q.refetch()} />)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Nothing waiting.</p>}
      </section>
      <section className="rounded-xl border bg-card p-4">
        {week}
        {!people.length ? <p className="mt-3 text-sm text-muted-foreground">No shifts this week.</p> : <ul className="mt-3 space-y-4">{people.map((p) => (
          <li key={p.id} data-testid="staff-week" className="rounded-lg border border-border p-3">
            <p className="text-sm font-black">{p.name} <span className="font-semibold capitalize text-muted-foreground">· {p.role} · {shiftState(p.shifts[p.shifts.length - 1])}</span></p>
            <p className="text-sm">Hours this week: <strong>{formatDuration(p.week.working)}</strong> <span className="text-muted-foreground">(clocked {formatDuration(p.week.clocked)}, breaks {formatDuration(p.week.breaks)})</span></p>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[36rem] text-left text-xs">
              <thead className="text-muted-foreground"><tr><th className="p-2">Date</th><th className="p-2">Clock in</th><th className="p-2">Clock out</th><th className="p-2">Breaks</th><th className="p-2">Hours</th><th className="p-2"><span className="sr-only">Details</span></th></tr></thead>
              <tbody>{p.shifts.map((s) => { const t = shiftTotals(s, now), a = activitySummary(s, now); return [
                <tr key={s.id} className="border-t border-border align-top">
                  <td className="p-2 whitespace-nowrap font-semibold">{easternDayLabel(easternDate(new Date(s.clock_in)))}</td>
                  <td className="p-2 whitespace-nowrap">{easternTime(s.clock_in)}</td>
                  <td className="p-2 whitespace-nowrap">{s.clock_out ? easternTime(s.clock_out) : "Still clocked in"}</td>
                  <td className="p-2 whitespace-nowrap">{t.breaks ? formatDuration(t.breaks) : "—"}</td>
                  <td className="p-2 whitespace-nowrap font-bold">{formatDuration(t.working)}{s.corrected ? " · corrected" : ""}</td>
                  <td className="p-2 text-right"><Button variant="outline" className="min-h-11 shrink-0" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>Work done</Button></td>
                </tr>,
                <tr key={`${s.id}-a`}><td colSpan={6} className="px-2 pb-2 text-muted-foreground">{ACTIVITY_LABELS.interaction}: {a.interaction} min · {ACTIVITY_LABELS.noInteraction}: {a.noInteraction} min · {ACTIVITY_LABELS.unreported}: {a.unreported} min{open === s.id && <ShiftDetail shift={s} />}</td></tr>,
              ]; })}</tbody>
            </table></div>
          </li>
        ))}</ul>}
        <p className="mt-3 text-xs text-muted-foreground">Hours are clocked time minus breaks. Minutes without interaction are shown for information and are never deducted.</p>
      </section>
    </div>
  );
}
