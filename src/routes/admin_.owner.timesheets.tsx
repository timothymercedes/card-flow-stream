import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { decideTimeCorrection, getOwnerShiftDetail, getOwnerTimesheets } from "@/lib/staffTimesheet.functions";
import { ACTIVITY_LABELS, activitySummary, easternDateTime, easternDayLabel, easternTime, easternWeekStart, formatDuration, shiftTotals, weekRange, weekTotals, type Correction, type Shift } from "@/lib/staffTimesheet";
import { shiftCalendarDay } from "@/lib/easternReporting";

export const Route = createFileRoute("/admin_/owner/timesheets")({
  component: OwnerTimesheets,
  head: () => ({ meta: [{ title: "Staff timesheets — PullBid Live" }, { name: "description", content: "Owner-only staff timesheets and correction review on PullBid Live." }, { property: "og:title", content: "Staff timesheets — PullBid Live" }, { property: "og:description", content: "Private owner review of staff time records." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});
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

function OwnerTimesheets() {
  const { user, loading } = useAuth();
  const load = useServerFn(getOwnerTimesheets);
  const [monday, setMonday] = useState(() => easternWeekStart(new Date()));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const q = useQuery({ queryKey: ["owner-timesheets", user?.id, monday], enabled: !!user && !loading, queryFn: () => load({ data: weekRange(monday) }), staleTime: 0, gcTime: 0, retry: false });
  const [open, setOpen] = useState<string | null>(null);
  const people = useMemo(() => {
    const by = new Map<string, Shift[]>();
    for (const s of q.data?.shifts ?? []) by.set(s.staff_id, [...(by.get(s.staff_id) ?? []), s]);
    return [...by.entries()].flatMap(([id, shifts]) => { const first = shifts[0]; return first ? [{ id, shifts, name: who(first), role: first.staff_role, week: weekTotals(shifts, monday, now).week }] : []; });
  }, [q.data, monday, now]);

  return <AppShell><section className="mx-auto max-w-5xl space-y-5 px-4 py-6">
    <Link to="/admin/owner/staff-activity" className="text-sm text-primary">Staff Activity &amp; Audit History</Link>
    <h1 className="flex items-center gap-2 text-2xl font-black"><ClipboardList className="h-6 w-6 text-primary" />Staff timesheets</h1>
    {loading || (user && q.isPending) ? <p role="status">Checking owner access…</p>
      : !user || q.isError || !q.data ? <p role="alert">Access denied. Sign in with the owner account.</p>
      : !q.data.installed ? <p role="status" data-testid="timesheets-off" className="rounded-xl border bg-card p-4 text-sm"><strong>Timesheets are not switched on yet.</strong> They need new database records that are waiting for your approval. Nothing is being recorded about staff working time.</p>
      : q.data.error ? <p role="alert" className="text-sm text-destructive">{q.data.error}</p>
      : <>
        <section className="rounded-xl border bg-card p-4"><h2 className="font-bold">Corrections waiting for you <span className="text-muted-foreground">({q.data.pending.length})</span></h2>
          {q.data.pending.length ? <ul className="divide-y divide-border">{q.data.pending.map((c) => <Decide key={c.id} c={c} onDone={() => void q.refetch()} />)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Nothing waiting.</p>}
        </section>
        <section className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Week of {easternDayLabel(monday)} <span className="text-xs font-semibold text-muted-foreground">Monday to Sunday, Eastern Time</span></h2>
            <div className="flex gap-1"><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous week" onClick={() => setMonday(shiftCalendarDay(monday, -7))}><ChevronLeft /></Button><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next week" disabled={monday === easternWeekStart(new Date())} onClick={() => setMonday(shiftCalendarDay(monday, 7))}><ChevronRight /></Button></div></div>
          {!people.length ? <p className="mt-3 text-sm text-muted-foreground">No shifts this week.</p> : <ul className="mt-3 space-y-4">{people.map((p) => (
            <li key={p.id} data-testid="staff-week" className="rounded-lg border border-border p-3">
              <p className="text-sm font-black">{p.name} <span className="font-semibold capitalize text-muted-foreground">· {p.role}</span></p>
              <p className="text-sm">Hours this week: <strong>{formatDuration(p.week.working)}</strong> <span className="text-muted-foreground">(clocked {formatDuration(p.week.clocked)}, breaks {formatDuration(p.week.breaks)})</span></p>
              <ul className="mt-2 space-y-2">{p.shifts.map((s) => { const t = shiftTotals(s, now), a = activitySummary(s, now); return (
                <li key={s.id} className="border-t border-border pt-2 text-xs">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="min-w-0"><p className="text-sm font-semibold">{easternDateTime(s.clock_in)} – {s.clock_out ? easternTime(s.clock_out) : "still clocked in"} · {formatDuration(t.working)}{t.breaks ? ` (+ ${formatDuration(t.breaks)} break)` : ""}{s.corrected ? " · corrected" : ""}</p>
                      <p className="text-muted-foreground">{ACTIVITY_LABELS.interaction}: {a.interaction} min · {ACTIVITY_LABELS.noInteraction}: {a.noInteraction} min · {ACTIVITY_LABELS.unreported}: {a.unreported} min</p></div>
                    <Button variant="outline" className="min-h-11 shrink-0" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>Work done</Button>
                  </div>
                  {open === s.id && <ShiftDetail shift={s} />}
                </li>
              ); })}</ul>
            </li>
          ))}</ul>}
          <p className="mt-3 text-xs text-muted-foreground">Hours are clocked time minus breaks. Minutes without interaction are shown for information and are never deducted.</p>
        </section>
      </>}
  </section></AppShell>;
}
