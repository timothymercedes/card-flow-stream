import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BarChart3, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock, Coffee, History, Layers, LineChart, Pencil, Sunrise, FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStaffHours } from "@/hooks/useStaffHours";
import { getMyTimesheet, getOwnerShiftDetail, getOwnerTimesheets, requestTimeCorrection } from "@/lib/staffTimesheet.functions";
import { ACTIVITY_DISCLAIMER, activityLine, correctionDecider, correctionProblem, dayRange, easternDateTime, easternDayLabel, easternInstant, easternTime, easternWeekStart, formatDuration, formatHM, isTestRecord, TEST_RECORD_NOTE, monthFirstDay, monthLabel, monthLastDay, monthWeeks, rangeTotals, shiftMonth, shiftTotals, sumDays, weekDays, type Correction, type DayRow, type Person, type Shift } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";
import { CorrectionHistoryRow } from "./TimeCorrectionCards";
import { LifetimeHoursCard } from "./LifetimeHoursCard";
import { ShiftIdle } from "./IdleTimeParts";
import { ActivityReport, MyActivityStatus } from "./ActivityParts";
import { ShiftAttentionList } from "./ShiftAttention";
import { BarBreakdown, ClockStatus, HoursBars, HoursTrend, PersonCell, RoleBadge, TimeStat, emptyNote, type Bar, type ClockState } from "./TimeDashboardParts";

const pad = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function CorrectionForm({ shift, decider, onDone }: { shift: Shift | null; decider: string; onDone: () => void }) {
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
    <div role="group" aria-label={shift ? "Ask for a correction" : "Add a missed shift"} className="mt-2 space-y-2 rounded-xl bg-muted p-3">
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

/** Owner only (the server refuses anyone else): the staff actions the server itself recorded during a shift. */
function RecordedActions({ shift }: { shift: Shift }) {
  const load = useServerFn(getOwnerShiftDetail);
  const q = useQuery({ queryKey: ["owner-shift-detail", shift.id], queryFn: () => load({ data: { id: shift.id } }), staleTime: 0, gcTime: 0 });
  if (q.isPending) return <p role="status" className="mt-2 text-xs text-muted-foreground">Loading…</p>;
  if (q.isError || q.data.error || !q.data.detail) return <p role="alert" className="mt-2 text-xs text-destructive">{q.data?.error ?? "This shift could not be loaded."}</p>;
  const { work } = q.data.detail;
  return (
    <div data-testid="shift-detail" className="mt-2 rounded-xl bg-muted p-3 text-xs">
      <p className="font-bold">Staff actions the server recorded during this shift</p>
      {work.length ? <ul className="mt-1 space-y-0.5">{work.map((w, i) => <li key={i}>{easternTime(w.at)} · {w.action.replace(/_/g, " ")}{w.record ? ` (${w.record.replace(/_/g, " ")})` : ""}</li>)}</ul> : <p className="mt-1 text-muted-foreground">No recorded staff actions in this shift.</p>}
      <p className="mt-2 text-muted-foreground">Only the action, the kind of record and the time are shown. Contents and reasons stay in the audit history.</p>
    </div>
  );
}

/** One person's shifts and correction requests for a range of days: their own, or (Owner only) a team member's. */
function useShiftList(scope: "mine" | "team", staffId: string, from: string, to: string, enabled: boolean) {
  const mine = useServerFn(getMyTimesheet), team = useServerFn(getOwnerTimesheets);
  return useQuery({
    queryKey: ["staff-shift-list", scope, staffId, from, to], enabled, staleTime: 0, retry: false, placeholderData: (prev) => prev,
    queryFn: async (): Promise<{ installed: boolean; error: string | null; shifts: Shift[]; corrections: Correction[] }> => {
      if (scope === "mine") { const r = await mine({ data: dayRange(from, to) }); return { installed: r.installed, error: r.error, shifts: r.shifts, corrections: r.corrections }; }
      const r = await team({ data: dayRange(from, to) });
      return { installed: r.installed, error: r.error, shifts: r.shifts.filter((s) => s.staff_id === staffId), corrections: r.corrections.filter((c) => c.staff_id === staffId) };
    },
  });
}

const Section = ({ id, icon: IconEl, title, sub, action, children }: { id: string; icon: typeof Clock; title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode }) => (
  <section aria-labelledby={id} data-testid={id} className="pb-panel min-w-0 p-4 sm:p-5">
    <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
        <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/30"><IconEl className="h-4 w-4" /></span>
        <div className="min-w-0"><h2 id={id} className="truncate text-base font-black sm:text-lg">{title}</h2>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</div>
      </div>
      {action}
    </div>
    {children}
  </section>
);
const Stepper = ({ label, onPrev, onNext, nextDisabled }: { label: string; onPrev: () => void; onNext: () => void; nextDisabled: boolean }) => (
  <div className="flex shrink-0 gap-1">
    <Button variant="outline" size="icon" className="h-11 w-11" aria-label={`Previous ${label}`} onClick={onPrev}><ChevronLeft /></Button>
    <Button variant="outline" size="icon" className="h-11 w-11" aria-label={`Next ${label}`} disabled={nextDisabled} onClick={onNext}><ChevronRight /></Button>
  </div>
);

/**
 * The timesheet dashboard for one account. `scope="mine"` reads the signed-in person's own records;
 * `scope="team"` is the Owner looking at a team member, which the server refuses for everyone else.
 * Every figure is added up from recorded shifts; where nothing was recorded it says so.
 */
export function PersonalTimeDashboard({ scope, person, you, state, since, ownerPerson, now, clock, canCorrect, extra }: {
  scope: "mine" | "team"; person: Person; you: boolean; state: ClockState | null; since?: string | null; ownerPerson: boolean; now: number;
  clock?: ReactNode; canCorrect: boolean; extra?: ReactNode;
}) {
  const today = easternDate(new Date(now)), yesterday = shiftCalendarDay(today, -1), thisMonth = today.slice(0, 7), thisMonday = easternWeekStart(new Date(now));
  const baseFrom = monthFirstDay(shiftMonth(thisMonth, -12));
  const base = useStaffHours(scope, baseFrom, today);
  const [monday, setMonday] = useState(thisMonday), [month, setMonth] = useState(thisMonth);
  const [weekPick, setWeekPick] = useState<string | null>(null), [dayPick, setDayPick] = useState<string | null>(null);
  const weekOutside = monday < baseFrom, monthOutside = shiftMonth(month, -11) < baseFrom.slice(0, 7);
  const weekQ = useStaffHours(scope, monday, shiftCalendarDay(monday, 6), weekOutside);
  const monthQ = useStaffHours(scope, monthFirstDay(shiftMonth(month, -11)), monthLastDay(month), monthOutside);
  const testRecord = isTestRecord(person.id);
  const mineOnly = (d: { rows: DayRow[]; testRows: DayRow[] } | undefined) => ((testRecord ? d?.testRows : d?.rows) ?? []).filter((r) => r.staff_id === person.id);
  const baseRows = useMemo(() => mineOnly(base.data), [base.data, person.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const weekRows = weekOutside ? mineOnly(weekQ.data) : baseRows, monthRows = monthOutside ? mineOnly(monthQ.data) : baseRows;
  const weekLoading = weekOutside ? weekQ.isPending : base.isPending, monthLoading = monthOutside ? monthQ.isPending : base.isPending;

  const [from, setFrom] = useState(thisMonday), [to, setTo] = useState(today);
  const rangeOk = isDay(from) && isDay(to) && from <= to && shiftCalendarDay(from, 92) >= to;
  const list = useShiftList(scope, person.id, from, to, rangeOk);
  const todayList = useShiftList(scope, person.id, today, today, true);
  const [editing, setEditing] = useState<string | "new" | null>(null), [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  const decider = correctionDecider(ownerPerson);
  const failed = base.isError || base.data?.error;
  const figure = (fromDay: string, toDay: string) => base.data && !failed ? formatHM(sumDays(baseRows, fromDay, toDay).working) : null;
  const monthSum = sumDays(baseRows, monthFirstDay(thisMonth), today);

  const week: Bar[] = weekDays(monday).map((d) => ({ key: d, label: new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }), sub: easternDayLabel(d), sum: sumDays(weekRows, d, d) }));
  const weekSum = sumDays(weekRows, monday, shiftCalendarDay(monday, 6));
  const weekChosen = week.find((b) => b.key === weekPick) ?? null;

  const mFirst = monthFirstDay(month), mLast = monthLastDay(month), prev = shiftMonth(month, -1);
  const mSum = sumDays(monthRows, mFirst, mLast), pSum = sumDays(monthRows, monthFirstDay(prev), monthLastDay(prev));
  const diff = mSum.working - pSum.working;
  const days: Bar[] = Array.from({ length: Number(mLast.slice(8)) }, (_, i) => { const d = shiftCalendarDay(mFirst, i); return { key: d, label: String(i + 1), sub: easternDayLabel(d), sum: sumDays(monthRows, d, d) }; });
  const dayChosen = days.find((b) => b.key === dayPick) ?? null;
  const trend = Array.from({ length: 12 }, (_, i) => { const m = shiftMonth(month, i - 11); return { key: m, label: monthLabel(m, true), value: sumDays(monthRows, monthFirstDay(m), monthLastDay(m)).working }; });

  const shifts = list.data?.shifts ?? [], corrections = list.data?.corrections ?? [];
  const rangeSum = rangeOk ? rangeTotals(shifts, from, to, now) : null;
  const todays = todayList.data?.shifts ?? [], firstToday = todays[0], lastToday = todays[todays.length - 1];
  const count = (s: Correction["status"]) => corrections.filter((c) => c.status === s).length;
  const shown = corrections.filter((c) => filter === "all" || c.status === filter);
  const deciderOf = (c: Correction) => scope === "team" && c.decider_username ? `@${c.decider_username}` : c.staff_id === person.id ? decider : undefined;
  const refresh = () => { setEditing(null); void list.refetch(); void todayList.refetch(); };

  return (
    <div className="space-y-4 sm:space-y-5">
      {testRecord && <p role="status" data-testid="test-record-banner" className="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm"><strong>Test record.</strong> {TEST_RECORD_NOTE}</p>}
      <section aria-label="Personal overview" data-testid="personal-overview" className="pb-hero space-y-4 p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0 space-y-2">
            <PersonCell person={person} you={you} size="lg" />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><RoleBadge role={person.role} />{state && <ClockStatus state={state} />}{state && state !== "out" && since && <span className="text-xs text-muted-foreground">since {easternDateTime(since)} ET ({formatDuration(Math.max(0, (now - new Date(since).getTime()) / 1000))})</span>}</div>
          </div>
          {clock}
        </div>
        {failed ? <p role="alert" className="text-sm text-destructive">{base.data?.error ?? "These hours could not be loaded."} <button type="button" className="font-bold underline" onClick={() => void base.refetch()}>Try again</button></p> : (
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <TimeStat testId="stat-today" icon={Clock} label="Today's hours" value={figure(today, today)} />
            <TimeStat testId="stat-yesterday" icon={Sunrise} label="Yesterday's hours" value={figure(yesterday, yesterday)} />
            <TimeStat testId="stat-week" icon={CalendarDays} label="This week" value={figure(thisMonday, today)} hint="Monday to Sunday" />
            <TimeStat testId="stat-month" icon={CalendarRange} label="This month" value={figure(monthFirstDay(thisMonth), today)} hint={monthLabel(thisMonth, true)} />
          </div>
        )}
        <dl data-testid="quick-summary" className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-border/60 bg-card/60 p-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div><dt className="text-xs text-muted-foreground">Clock-in today</dt><dd className="font-bold">{firstToday ? easternTime(firstToday.clock_in) : "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Clock-out today</dt><dd className="font-bold">{!lastToday ? "—" : lastToday.clock_out ? easternTime(lastToday.clock_out) : "Still clocked in"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Breaks today</dt><dd className="font-bold tabular-nums">{base.data && !failed ? formatHM(sumDays(baseRows, today, today).breaks) : "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Breaks this month</dt><dd className="font-bold tabular-nums">{base.data && !failed ? formatHM(monthSum.breaks) : "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Shifts this month</dt><dd className="font-bold tabular-nums">{base.data && !failed ? monthSum.shifts : "—"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Corrections</dt><dd className="font-bold">{list.data ? `${count("pending")} pending · ${count("approved")} approved · ${count("rejected")} rejected` : "—"}</dd></div>
        </dl>
        {base.data?.truncated && <p role="status" className="text-xs font-semibold text-warning">There are more shifts in this period than one report can read, so these totals may be short. Choose a shorter range in the shift history for exact figures.</p>}
        <p className="text-xs text-muted-foreground">Hours are clocked time minus breaks, from the recorded clock only. All times are Eastern Time.</p>
      </section>

      <ShiftAttentionList shifts={shifts} now={now} showPerson={false} mine={you && scope === "mine"} />
      <LifetimeHoursCard staffId={scope === "team" ? person.id : null} you={you} weekWorking={base.data && !failed ? sumDays(baseRows, thisMonday, today).working : null} monthWorking={base.data && !failed ? monthSum.working : null} />

      {you && scope === "mine" && <MyActivityStatus now={now} />}
      <ActivityReport scope={scope} staffId={scope === "team" ? person.id : null} rows={baseRows} team={[person]} today={today} thisMonday={thisMonday} baseFrom={baseFrom} canExplain={you && scope === "mine"} />

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
        <Section id="daily-hours" icon={BarChart3} title="Daily hours — last 7 days" sub={<>{easternDayLabel(monday)} to {easternDayLabel(shiftCalendarDay(monday, 6))} · week total <strong className="text-foreground">{formatHM(weekSum.working)}</strong></>}
          action={<Stepper label="week" onPrev={() => { setMonday(shiftCalendarDay(monday, -7)); setWeekPick(null); }} onNext={() => { setMonday(shiftCalendarDay(monday, 7)); setWeekPick(null); }} nextDisabled={monday >= thisMonday} />}>
          {weekLoading ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : <>
            <HoursBars label="Hours worked each day of the week" bars={week} selected={weekPick} onSelect={(k) => setWeekPick(k === weekPick ? null : k)} />
            {weekChosen ? <BarBreakdown title={weekChosen.sub ?? weekChosen.label} sum={weekChosen.sum} /> : weekSum.clocked === 0 ? emptyNote("No hours were recorded this week.") : <p className="mt-3 text-xs text-muted-foreground">Choose a day to see its clocked time, breaks and shifts.</p>}
          </>}
        </Section>

        <Section id="monthly-hours" icon={LineChart} title="Monthly hours" sub={<>{monthLabel(month, true)} · <strong className="text-foreground">{formatHM(mSum.working)}</strong></>}
          action={<Stepper label="month" onPrev={() => { setMonth(prev); setDayPick(null); }} onNext={() => { setMonth(shiftMonth(month, 1)); setDayPick(null); }} nextDisabled={month >= thisMonth} />}>
          <label className="mb-3 block text-xs font-semibold sm:max-w-56">Choose a month<Input type="month" value={month} max={thisMonth} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value) && e.target.value <= thisMonth) { setMonth(e.target.value); setDayPick(null); } }} className="mt-1 min-h-11" /></label>
          {monthLoading ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : <>
            <HoursTrend label="Hours per month over twelve months" points={trend} selected={month} onSelect={(m) => { setMonth(m); setDayPick(null); }} />
            <dl data-testid="month-summary" className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Total hours</dt><dd className="font-black tabular-nums text-primary">{formatHM(mSum.working)}</dd></div>
              <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Shifts</dt><dd className="font-bold tabular-nums">{mSum.shifts}</dd></div>
              <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Break time</dt><dd className="font-bold tabular-nums">{formatHM(mSum.breaks)}</dd></div>
              <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">Compared with {monthLabel(prev)}</dt><dd className="font-bold tabular-nums">{pSum.clocked === 0 && mSum.clocked === 0 ? "—" : `${diff < 0 ? "−" : "+"}${formatHM(Math.abs(diff))}`}</dd><dd className="text-xs text-muted-foreground">{monthLabel(prev)}: {formatHM(pSum.working)}</dd></div>
            </dl>
          </>}
        </Section>
      </div>

      <Section id="month-days" icon={CalendarDays} title={`Each day of ${monthLabel(month, true)}`} sub="Hours worked each day and each week of the chosen month">
        {monthLoading ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : mSum.clocked === 0 ? emptyNote(`No hours were recorded in ${monthLabel(month, true)}.`) : <>
          <HoursBars dense label="Hours worked each day of the month" bars={days} selected={dayPick} onSelect={(k) => setDayPick(k === dayPick ? null : k)} />
          {dayChosen && <BarBreakdown title={dayChosen.sub ?? dayChosen.label} sum={dayChosen.sum} />}
          <ul data-testid="month-weeks" className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{monthWeeks(month).map((w) => { const s = sumDays(monthRows, w.from, w.to); return (
            <li key={w.from} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-muted/60 p-3 text-sm"><span className="min-w-0 truncate text-muted-foreground">{easternDayLabel(w.from)} – {easternDayLabel(w.to)}</span><span className="font-bold tabular-nums">{s.clocked ? formatHM(s.working) : "—"}</span></li>
          ); })}</ul>
        </>}
      </Section>

      {extra}

      <Section id="correction-requests" icon={FileCheck2} title="Correction requests" sub={`Pending requests wait for ${decider}. Nobody decides their own request.`}
        action={<label className="text-xs font-semibold"><span className="sr-only">Show</span><select aria-label="Show corrections" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="min-h-11 rounded-md border border-input bg-background px-3 text-sm"><option value="all">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label>}>
        {list.isPending && rangeOk ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : shown.length ? <ul className="divide-y divide-border">{shown.map((c) => { const d = deciderOf(c); return <CorrectionHistoryRow key={c.id} c={c} showName={false} {...(d ? { decider: d } : {})} />; })}</ul>
          : emptyNote(filter === "all" ? (you ? "You have not asked for any corrections." : "No correction requests from this person.") : `No ${filter} correction requests.`)}
        <p className="mt-2 text-xs text-muted-foreground">Requests and decisions are permanent. The times first recorded are always kept beside any corrected ones.</p>
      </Section>

      <Section id="shift-history" icon={History} title="Shift history" sub={rangeSum ? <>Total for these dates: <strong className="text-foreground">{formatHM(rangeSum.working)}</strong> · breaks {formatHM(rangeSum.breaks)} · {shifts.length} shift{shifts.length === 1 ? "" : "s"}</> : undefined}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,12rem))]">
          <label className="text-xs font-semibold">From<Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 min-h-11" /></label>
          <label className="text-xs font-semibold">To<Input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="mt-1 min-h-11" /></label>
        </div>
        {!rangeOk ? <p role="alert" className="mt-3 text-sm font-semibold text-destructive">Choose a start date on or before the end date, at most 3 months apart.</p>
          : list.isPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p>
          : list.isError || list.data?.error ? <p role="alert" className="mt-3 text-sm text-destructive">{list.data?.error ?? "These shifts could not be loaded."}</p> : <>
            {!shifts.length ? emptyNote("No shifts were recorded in these dates.") : <ul className="mt-3 space-y-3">{shifts.map((sh) => { const t = shiftTotals(sh, now); return (
              <li key={sh.id} data-testid="shift-row" className="rounded-xl border border-border p-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold">{easternDayLabel(easternDate(new Date(sh.clock_in)))} <span className="font-black tabular-nums text-primary">· {formatHM(t.working)}</span></p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                      <div><dt className="text-muted-foreground">Clock in</dt><dd className="font-semibold">{easternTime(sh.clock_in)}</dd></div>
                      <div><dt className="text-muted-foreground">Clock out</dt><dd className="font-semibold">{sh.clock_out ? easternTime(sh.clock_out) : "Still clocked in"}</dd></div>
                      <div><dt className="text-muted-foreground">Breaks</dt><dd className="font-semibold">{t.breaks ? formatHM(t.breaks) : "None"}</dd></div>
                      <div><dt className="text-muted-foreground">Clocked</dt><dd className="font-semibold">{formatHM(t.clocked)}</dd></div>
                    </dl>
                    {!!sh.breaks.length && <p className="text-xs"><Coffee className="mr-1 inline h-3.5 w-3.5 text-muted-foreground" />{sh.breaks.map((b) => `${easternTime(b.started_at)} – ${b.ended_at ? easternTime(b.ended_at) : "now"}`).join(", ")}</p>}
                    {(sh.corrected || sh.from_correction) && <p className="text-xs font-semibold text-primary">{sh.from_correction ? "Added by an approved correction (never clocked)." : `Corrected. First recorded as ${easternDateTime(sh.recorded_clock_in)} – ${sh.recorded_clock_out ? easternTime(sh.recorded_clock_out) : ""}; that record is kept.`}</p>}
                    {sh.pending_correction && <p className="text-xs font-semibold text-warning">A correction is waiting for {decider}.</p>}
                    <ShiftIdle shift={sh} now={now} />
                    <p className="text-xs text-muted-foreground">{activityLine(sh, now)}</p>
                  </div>
                  {canCorrect && sh.clock_out && !sh.pending_correction && <Button variant="outline" className="min-h-11 shrink-0" onClick={() => setEditing(editing === sh.id ? null : sh.id)}><Pencil className="h-4 w-4" />Correct</Button>}
                  {scope === "team" && <Button variant="outline" className="min-h-11 shrink-0" aria-expanded={open === sh.id} onClick={() => setOpen(open === sh.id ? null : sh.id)}><Layers className="h-4 w-4" /><span className="sr-only sm:not-sr-only">Recorded actions</span></Button>}
                </div>
                {editing === sh.id && <CorrectionForm shift={sh} decider={decider} onDone={refresh} />}
                {open === sh.id && <RecordedActions shift={sh} />}
              </li>
            ); })}</ul>}
            {canCorrect && <Button variant="outline" className="mt-3 min-h-11" onClick={() => setEditing(editing === "new" ? null : "new")}>Add a shift I couldn't clock</Button>}
            {editing === "new" && <CorrectionForm shift={null} decider={decider} onDone={refresh} />}
            <p className="mt-3 text-xs text-muted-foreground">{ACTIVITY_DISCLAIMER}</p>
          </>}
      </Section>
    </div>
  );
}
