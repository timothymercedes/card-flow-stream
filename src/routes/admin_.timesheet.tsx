import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Clock, Coffee, LogIn, LogOut, Pencil } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { TIME_STATUS_KEY } from "@/components/admin/StaffActivityReporter";
import { decideOwnerCorrection, getMyTimesheet, getReviewQueue, getTimesheetStatus, requestTimeCorrection, timesheetAction } from "@/lib/staffTimesheet.functions";
import { CorrectionDecision, CorrectionHistoryRow } from "@/components/admin/TimeCorrectionCards";
import { ACTIVITY_DISCLAIMER, MONITORING_NOTICE, TIMESHEET_POLICY_VERSION, activityLine, correctionDecider, correctionProblem, easternDateTime, easternDayLabel, easternInstant, easternTime, easternWeekStart, formatDuration, shiftTotals, weekRange, weekTotals, type Shift } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";

export const Route = createFileRoute("/admin_/timesheet")({
  component: TimesheetPage,
  head: () => ({ meta: [{ title: "My timesheet — PullBid Live" }, { name: "description", content: "Your private staff shifts, breaks and correction requests on PullBid Live." }, { property: "og:title", content: "My timesheet — PullBid Live" }, { property: "og:description", content: "Private staff time records and correction requests." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
});

export function MonitoringNotice() {
  return (
    <div className="space-y-3 text-sm">
      <div><p className="font-bold">What is recorded while you are clocked in</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{MONITORING_NOTICE.recorded.map((t) => <li key={t}>{t}</li>)}</ul></div>
      <div><p className="font-bold">What is never recorded</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{MONITORING_NOTICE.never.map((t) => <li key={t}>{t}</li>)}</ul></div>
      <div><p className="font-bold">Who can see it</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{MONITORING_NOTICE.access.map((t) => <li key={t}>{t}</li>)}</ul></div>
      <p className="text-muted-foreground">{MONITORING_NOTICE.meaning}</p>
      <p className="text-muted-foreground">Records are permanent: recorded times, corrections and decisions cannot be edited or deleted. Times are shown in Eastern Time.</p>
    </div>
  );
}
const useNow = (ms: number) => { const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]); return now; };
const pad = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });

function CorrectionForm({ shift, decider, onDone }: { shift: Shift | null; decider: string; onDone: () => void }) {
  const send = useServerFn(requestTimeCorrection);
  const [day, setDay] = useState(shift ? easternDate(new Date(shift.clock_in)) : easternDate(new Date()));
  const [start, setStart] = useState(shift ? pad(shift.clock_in) : "09:00");
  const [end, setEnd] = useState(shift?.clock_out ? pad(shift.clock_out) : "17:00");
  const [reason, setReason] = useState(""), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const submit = async () => {
    const s = easternInstant(day, start); let e = easternInstant(day, end);
    // An end time earlier than the start means the shift ran past midnight.
    if (s && e && new Date(e) <= new Date(s)) e = easternInstant(shiftCalendarDay(day, 1), end);
    const problem = correctionProblem({ start: s, end: e, reason }, Date.now());
    if (problem || !s || !e) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      const res = await send({ data: { shiftId: shift?.id ?? null, start: s, end: e, reason: reason.trim() } });
      if (res.ok) { toast.success(`Sent to ${decider} for a decision. Your recorded times are kept either way.`); onDone(); } else setError(res.error ?? "The request could not be sent.");
    } catch { setError("The request could not be sent. Check your connection and try again."); } finally { setBusy(false); }
  };
  return (
    <div role="group" aria-label={shift ? "Ask for a correction" : "Add a missed shift"} className="mt-2 space-y-2 rounded-lg bg-muted p-3">
      <p className="text-sm font-bold">{shift ? "Ask for a correction" : "Add a shift you could not clock"}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="text-xs font-semibold">Day<Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="mt-1 min-h-11" /></label>
        <label className="text-xs font-semibold">Start (Eastern)<Input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 min-h-11" /></label>
        <label className="text-xs font-semibold">End (Eastern)<Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 min-h-11" /></label>
      </div>
      <label className="block text-xs font-semibold">Why is this needed?<Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="For example: forgot to clock out when I left" className="mt-1 min-h-11" /></label>
      {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      <div className="flex gap-2"><Button className="min-h-11" disabled={busy} onClick={() => void submit()}>Send for a decision</Button><Button variant="ghost" className="min-h-11" onClick={onDone}>Cancel</Button></div>
    </div>
  );
}

/** Shown only to an Admin the Owner appointed: the Owner's own correction requests, and nothing else. */
function ReviewQueue() {
  const load = useServerFn(getReviewQueue), decide = useServerFn(decideOwnerCorrection);
  const q = useQuery({ queryKey: ["time-review-queue"], queryFn: () => load(), staleTime: 0, gcTime: 0, retry: false });
  if (q.isPending) return null;
  if (q.isError || q.data.error) return <p role="alert" className="text-sm text-destructive">{q.data?.error ?? "The review list could not be loaded."}</p>;
  const waiting = q.data.corrections.filter((c) => c.status === "pending"), decided = q.data.corrections.filter((c) => c.status !== "pending");
  return (
    <section data-testid="review-queue" className="rounded-xl border bg-card p-4">
      <h2 className="font-bold">Owner corrections for your independent review <span className="text-muted-foreground">({waiting.length})</span></h2>
      <p className="mt-1 text-xs text-muted-foreground">The Owner cannot decide their own corrections, so you do. You see only these requests, not the Owner's timesheet. Approving never erases the times first recorded.</p>
      {waiting.length ? <ul className="divide-y divide-border">{waiting.map((c) => <CorrectionDecision key={c.id} c={c} decide={decide} onDone={() => void q.refetch()} />)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Nothing waiting.</p>}
      {!!decided.length && <ul className="mt-2 divide-y divide-border border-t border-border">{decided.map((c) => <CorrectionHistoryRow key={c.id} c={c} />)}</ul>}
    </section>
  );
}

function TimesheetPage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const now = useNow(30_000);
  const status = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 0, retry: false });
  const act = useServerFn(timesheetAction), load = useServerFn(getMyTimesheet);
  const [monday, setMonday] = useState(() => easternWeekStart(new Date()));
  const s = status.data;
  const ready = !!s && s.installed && s.is_staff;
  const sheet = useQuery({ queryKey: ["my-timesheet", user?.id, monday], enabled: ready, queryFn: () => load({ data: weekRange(monday) }), staleTime: 0 });
  const [agree, setAgree] = useState(false), [busy, setBusy] = useState(false), [editing, setEditing] = useState<string | "new" | null>(null);
  const run = async (action: "acknowledge" | "clock_in" | "clock_out" | "break_start" | "break_end", done: string) => {
    if (busy) return; setBusy(true);
    try {
      const res = await act({ data: action === "acknowledge" ? { action, version: TIMESHEET_POLICY_VERSION } : { action } });
      if (res.ok) toast.success(done); else toast.error(res.error ?? "That could not be saved. Nothing was changed.");
    } catch { toast.error("That could not be saved. Check your connection and try again."); }
    finally { setBusy(false); await Promise.all([qc.invalidateQueries({ queryKey: TIME_STATUS_KEY(user?.id) }), qc.invalidateQueries({ queryKey: ["my-timesheet"] })]); }
  };

  const body = (() => {
    if (loading || (user && status.isPending)) return <p role="status" className="text-sm text-muted-foreground">Loading your timesheet…</p>;
    if (!user) return <p role="alert" className="text-sm">Sign in with your staff account. <Link to="/auth" search={{ returnTo: "/admin/timesheet" }} className="font-bold text-primary">Sign in</Link></p>;
    if (status.isError || !s) return <div role="alert" className="space-y-2 text-sm"><p>Your timesheet could not be loaded.</p><Button variant="outline" className="min-h-11" onClick={() => void status.refetch()}>Try again</Button></div>;
    if (!s.installed) return (
      <div className="space-y-4">
        <p role="status" data-testid="timesheet-off" className="rounded-xl border bg-card p-4 text-sm"><strong>Timesheets are not switched on yet.</strong> They need new database records that are waiting for the Owner's approval. Nothing is being recorded.</p>
        <section className="rounded-xl border bg-card p-4"><h2 className="mb-2 font-bold">How it will work</h2><MonitoringNotice /></section>
      </div>
    );
    if (!s.is_staff) return <p role="alert" className="text-sm text-muted-foreground">Staff access required.</p>;
    if (!s.acknowledged) return (
      <section data-testid="monitoring-notice" className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="font-bold">Before your first clock-in</h2>
        <MonitoringNotice />
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-5 w-5 accent-primary" />I have read and understand what is and is not recorded.</label>
        <Button className="min-h-11" disabled={!agree || busy} onClick={() => void run("acknowledge", "Thank you. You can clock in now.")}>Acknowledge</Button>
      </section>
    );
    const shift = s.shift ?? null, onBreak = !!shift?.break_started_at;
    const shifts = sheet.data?.shifts ?? [];
    const totals = weekTotals(shifts, monday, now);
    const thisWeek = monday === easternWeekStart(new Date());
    const decider = correctionDecider(!!s.is_owner);
    return (
      <div className="space-y-5">
        <section data-testid="clock-card" className="rounded-xl border bg-card p-4">
          <p className="text-xs font-bold uppercase text-muted-foreground">Right now</p>
          <p className="mt-1 text-xl font-black">{!shift ? "Clocked out" : onBreak ? `On a break since ${easternTime(shift.break_started_at ?? shift.clock_in)}` : `Clocked in since ${easternTime(shift.clock_in)}`}</p>
          {shift && <p className="text-sm text-muted-foreground">{formatDuration(Math.max(0, (now - new Date(shift.clock_in).getTime()) / 1000))} since clocking in</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {!shift && <Button className="min-h-11" disabled={busy} onClick={() => void run("clock_in", "You are clocked in.")}><LogIn className="h-4 w-4" />Clock in</Button>}
            {shift && !onBreak && <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run("break_start", "Break started. Nothing is recorded during a break.")}><Coffee className="h-4 w-4" />Start break</Button>}
            {shift && onBreak && <Button className="min-h-11" disabled={busy} onClick={() => void run("break_end", "Welcome back. Break ended.")}><Coffee className="h-4 w-4" />End break</Button>}
            {shift && <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => void run("clock_out", "You are clocked out.")}><LogOut className="h-4 w-4" />Clock out</Button>}
          </div>
        </section>

        <section className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold">Week of {easternDayLabel(monday)}</h2>
            <div className="flex gap-1">
              <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous week" onClick={() => setMonday(shiftCalendarDay(monday, -7))}><ChevronLeft /></Button>
              <Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next week" disabled={thisWeek} onClick={() => setMonday(shiftCalendarDay(monday, 7))}><ChevronRight /></Button>
            </div>
          </div>
          {sheet.isPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p> : sheet.isError || sheet.data?.error ? <p role="alert" className="mt-3 text-sm text-destructive">{sheet.data?.error ?? "This week could not be loaded."}</p> : <>
            <div className="mt-3 overflow-x-auto"><table data-testid="week-table" className="w-full min-w-[420px] text-left text-sm">
              <thead><tr className="text-xs text-muted-foreground"><th className="py-1 font-semibold">Day</th><th className="font-semibold">Clocked</th><th className="font-semibold">Breaks</th><th className="font-semibold">Hours</th></tr></thead>
              <tbody>{totals.days.map((d) => <tr key={d.day} className="border-t border-border"><td className="py-2">{easternDayLabel(d.day)}</td><td>{d.totals.clocked ? formatDuration(d.totals.clocked) : "—"}</td><td>{d.totals.breaks ? formatDuration(d.totals.breaks) : "—"}</td><td className="font-bold">{d.totals.clocked ? formatDuration(d.totals.working) : "—"}</td></tr>)}</tbody>
              <tfoot><tr className="border-t-2 border-border font-black"><td className="py-2">Week</td><td>{formatDuration(totals.week.clocked)}</td><td>{formatDuration(totals.week.breaks)}</td><td>{formatDuration(totals.week.working)}</td></tr></tfoot>
            </table></div>
            <p className="mt-2 text-xs text-muted-foreground">Hours are clocked time minus your breaks, nothing else. {ACTIVITY_DISCLAIMER}</p>
            <ul className="mt-4 space-y-3">
              {shifts.map((sh) => { const t = shiftTotals(sh, now); return (
                <li key={sh.id} data-testid="shift-row" className="rounded-lg border border-border p-3">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold">{easternDateTime(sh.clock_in)} – {sh.clock_out ? easternTime(sh.clock_out) : "now"} <span className="font-semibold text-muted-foreground">· {formatDuration(t.working)}{t.breaks ? ` (+ ${formatDuration(t.breaks)} break)` : ""}</span></p>
                      {(sh.corrected || sh.from_correction) && <p className="text-xs font-semibold text-primary">{sh.from_correction ? "Added by an approved correction" : `Corrected. First recorded as ${easternDateTime(sh.recorded_clock_in)} – ${sh.recorded_clock_out ? easternTime(sh.recorded_clock_out) : ""}`}</p>}
                      {sh.pending_correction && <p className="text-xs font-semibold text-muted-foreground">A correction is waiting for {decider}.</p>}
                      {!!sh.breaks.length && <p className="mt-1 text-xs">Breaks: {sh.breaks.map((b) => `${easternTime(b.started_at)} – ${b.ended_at ? easternTime(b.ended_at) : "now"}`).join(", ")}</p>}
                      <p className="mt-1 text-xs text-muted-foreground">{activityLine(sh, now)}</p>
                    </div>
                    {sh.clock_out && !sh.pending_correction && <Button variant="outline" className="min-h-11 shrink-0" onClick={() => setEditing(editing === sh.id ? null : sh.id)}><Pencil className="h-4 w-4" />Correct</Button>}
                  </div>
                  {editing === sh.id && <CorrectionForm shift={sh} decider={decider} onDone={() => { setEditing(null); void sheet.refetch(); }} />}
                </li>
              ); })}
              {!shifts.length && <li className="text-sm text-muted-foreground">No shifts this week.</li>}
            </ul>
            <Button variant="outline" className="mt-3 min-h-11" onClick={() => setEditing(editing === "new" ? null : "new")}>Add a shift I couldn't clock</Button>
            {editing === "new" && <CorrectionForm shift={null} decider={decider} onDone={() => { setEditing(null); void sheet.refetch(); }} />}
          </>}
        </section>

        <section data-testid="my-corrections" className="rounded-xl border bg-card p-4"><h2 className="font-bold">My correction history</h2>
          {sheet.data?.corrections.length ? <ul className="mt-1 divide-y divide-border">{sheet.data.corrections.map((c) => <CorrectionHistoryRow key={c.id} c={c} showName={false} />)}</ul> : <p className="mt-1 text-sm text-muted-foreground">You have not asked for any corrections.</p>}
          <p className="mt-2 text-xs text-muted-foreground">Pending requests wait for {decider}. Nobody decides their own request.</p>
        </section>
        {s.is_owner && (
          <section data-testid="owner-links" className="rounded-xl border bg-card p-4 text-sm">
            {s.has_reviewer === false && <p role="status" className="mb-2 font-semibold">No independent reviewer is appointed, so corrections to your own hours will wait until you appoint one.</p>}
            {s.has_reviewer == null && <p role="status" className="mb-2 font-semibold">Independent review of your own corrections is not switched on yet; it waits for a database addition you have not approved. Requests you send stay pending.</p>}
            <Link to="/admin/owner/timesheets" className="font-bold text-primary">Open the company timesheet and reviewer settings</Link>
          </section>
        )}
        {s.is_reviewer && <ReviewQueue />}
        <details className="rounded-xl border bg-card p-4"><summary className="min-h-11 cursor-pointer font-bold leading-[2.75rem]">What is and is not recorded</summary><div className="mt-2"><MonitoringNotice /></div></details>
      </div>
    );
  })();

  return <AppShell><section className="mx-auto max-w-3xl space-y-4 px-4 py-6"><h1 className="flex items-center gap-2 text-2xl font-black"><Clock className="h-6 w-6 text-primary" />My timesheet</h1>{body}</section></AppShell>;
}
