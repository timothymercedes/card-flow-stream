import { PagedRecords } from '@/components/admin/ManagementKit';
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ArrowLeft, BarChart3, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock, Eye, FileCheck2, LineChart, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useStaffHours } from "@/hooks/useStaffHours";
import { decideTimeCorrection, getOwnerTimesheets, getTimeReviewers, setTimeReviewer } from "@/lib/staffTimesheet.functions";
import { CorrectionDecision, CorrectionHistoryRow, staffName as who } from "./TimeCorrectionCards";
import { PersonalTimeDashboard } from "./PersonalTimeDashboard";
import { ActivityOwnerControls, ActivityReport, TeamLiveBoard } from "./ActivityParts";
import { TeamShiftsToCheck } from "./ShiftAttention";
import { BarBreakdown, ClockStatus, HoursBars, HoursTrend, PersonCell, RoleBadge, TimeStat, clockStateLabel, emptyNote, type Bar, type ClockState } from "./TimeDashboardParts";
import { STAFF_ROLES, dayRange, easternDateTime, easternDayLabel, easternWeekStart, formatHM, isTestRecord, TEST_RECORD_NOTE, monthFirstDay, monthLabel, monthLastDay, personLabel, shiftMonth, sumDays, weekDays, type Person } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";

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
    <section data-testid="reviewer-settings" className="pb-panel p-4 sm:p-5">
      <h2 className="text-base font-black sm:text-lg">Independent reviewer for your own corrections</h2>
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

const roleRank = (r: string | null) => { const i = STAFF_ROLES.indexOf(r as typeof STAFF_ROLES[number]); return i < 0 ? 9 : i; };
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const panelHead = (Icon: typeof Clock, title: string, sub?: string) => (
  <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
    <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/30"><Icon className="h-4 w-4" /></span>
    <div className="min-w-0"><h2 className="truncate text-base font-black sm:text-lg">{title}</h2>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</div>
  </div>
);

/**
 * The company-wide view, for the Owner only: the server refuses anyone else, so another role sees
 * "access denied" rather than data. Every staff account with a current staff role is listed from the role
 * system, whether or not it has clocked in. `compact` is the short summary used inside the Roles tab.
 */
export function OwnerTimesheetsPanel({ compact = false, onOpenFull, initialStaff }: { compact?: boolean; onOpenFull?: () => void; initialStaff?: string }) {
  const { user, loading } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const today = easternDate(new Date(now)), thisMonth = today.slice(0, 7), thisMonday = easternWeekStart(new Date(now)), baseFrom = monthFirstDay(shiftMonth(thisMonth, -12));
  const hours = useStaffHours("team", baseFrom, today);
  const loadCorrections = useServerFn(getOwnerTimesheets), decide = useServerFn(decideTimeCorrection);
  const corr = useQuery({ queryKey: ["owner-timesheets", user?.id, "corrections"], enabled: !!user && !loading && !!hours.data?.installed && !hours.data.error && !compact, queryFn: () => loadCorrections({ data: dayRange(today, today) }), staleTime: 0, retry: false, refetchInterval: 120_000 });
  const [monday, setMonday] = useState(thisMonday), [weekPick, setWeekPick] = useState<string | null>(null), [monthPick, setMonthPick] = useState(thisMonth);
  const [search, setSearch] = useState(""), [role, setRole] = useState("all"), [status, setStatus] = useState<"all" | ClockState>("all");
  const [from, setFrom] = useState(thisMonday), [to, setTo] = useState(today);
  const [history, setHistory] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [viewing, setViewing] = useState<string | null>(initialStaff ?? null);

  const rows = hours.data?.rows ?? [];
  const team = useMemo(() => {
    const open = new Map((hours.data?.open ?? []).map((o) => [o.staff_id, o]));
    return (hours.data?.people ?? []).filter((p) => !isTestRecord(p.id)).map((p) => { const o = open.get(p.id); return { person: p, state: (o ? o.on_break ? "break" : "in" : "out") as ClockState, since: o?.since ?? null }; })
      .sort((a, b) => roleRank(a.person.role) - roleRank(b.person.role) || personLabel(a.person).localeCompare(personLabel(b.person)));
  }, [hours.data]);

  if (loading || (user && hours.isPending)) return <p role="status" className="text-sm text-muted-foreground">Checking owner access…</p>;
  if (!user || hours.isError || !hours.data || hours.data.error?.startsWith("Owner access required")) return <p role="alert" className="text-sm">Access denied. Only the Owner can see staff hours.</p>;
  if (!hours.data.installed) return <p role="status" data-testid="timesheets-off" className="pb-panel p-4 text-sm"><strong>Staff hours are not being recorded.</strong> The time-clock records are not in the database. Nothing is being recorded about staff working time.</p>;
  if (hours.data.error) return <div role="alert" className="space-y-2 text-sm text-destructive"><p>{hours.data.error}</p><Button variant="outline" className="min-h-11" onClick={() => void hours.refetch()}>Try again</Button></div>;
  const viewerId = hours.data.viewerId;
  const count = (s: ClockState) => team.filter((t) => t.person.role && t.state === s).length;
  const pending = corr.data?.pending ?? [];
  const last7 = shiftCalendarDay(today, -6);
  const rangeOk = isDay(from) && isDay(to) && from <= to && from >= baseFrom;

  if (compact) return (
    <section data-testid="staff-hours-summary" className="pb-panel space-y-3 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">{panelHead(Clock, "Staff hours", "Recorded clock time minus breaks · Eastern Time")}{onOpenFull && <Button variant="outline" className="min-h-11" onClick={onOpenFull}>Open Staff Time Tracking</Button>}</div>
      {!team.length ? emptyNote("No staff accounts were found.") : (
        <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left text-xs">
          <thead className="text-muted-foreground"><tr><th className="p-2">Staff</th><th className="p-2">Role</th><th className="p-2">Now</th><th className="p-2 text-right">Today</th><th className="p-2 text-right">Last 7 days</th><th className="p-2 text-right">This month</th></tr></thead>
          <tbody>{team.map(({ person: p, state }) => (
            <tr key={p.id} className="border-t border-border"><td className="p-2 font-bold">{personLabel(p)}{p.id === viewerId ? " (you)" : ""}</td><td className="p-2"><RoleBadge role={p.role} /></td><td className="p-2">{clockStateLabel(state)}</td>
              <td className="p-2 text-right tabular-nums">{formatHM(sumDays(rows, today, today, p.id).working)}</td><td className="p-2 text-right tabular-nums">{formatHM(sumDays(rows, last7, today, p.id).working)}</td><td className="p-2 text-right font-bold tabular-nums">{formatHM(sumDays(rows, monthFirstDay(thisMonth), today, p.id).working)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <p className="text-xs text-muted-foreground">Only you can see this.</p>
    </section>
  );

  const testRows = hours.data.testRows, tests = hours.data.people.filter((p) => isTestRecord(p.id));
  const chosen = team.find((t) => t.person.id === viewing) ?? tests.filter((p) => p.id === viewing).map((p) => ({ person: p, state: "out" as ClockState, since: null }))[0];
  if (chosen) return (
    <div className="space-y-4">
      <Button variant="outline" className="min-h-11" onClick={() => setViewing(null)}><ArrowLeft className="h-4 w-4" />Back to team timesheets</Button>
      <PersonalTimeDashboard key={chosen.person.id} scope="team" person={chosen.person} you={chosen.person.id === viewerId} state={chosen.state} since={chosen.since} ownerPerson={chosen.person.role === "owner"} now={now} canCorrect={false} />
    </div>
  );

  const week: Bar[] = weekDays(monday).map((d) => ({ key: d, label: new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }), sub: easternDayLabel(d), sum: sumDays(rows, d, d) }));
  const weekSum = sumDays(rows, monday, shiftCalendarDay(monday, 6)), weekChosen = week.find((b) => b.key === weekPick) ?? null;
  const trend = Array.from({ length: 12 }, (_, i) => { const m = shiftMonth(thisMonth, i - 11); return { key: m, label: monthLabel(m, true), value: sumDays(rows, monthFirstDay(m), monthLastDay(m)).working }; });
  const picked = sumDays(rows, monthFirstDay(monthPick), monthLastDay(monthPick));
  const needle = search.trim().replace(/^@/, "").toLowerCase();
  const list = team.filter((t) => (role === "all" || (role === "none" ? !t.person.role : t.person.role === role)) && (status === "all" || t.state === status)
    && (!needle || (t.person.username ?? "").toLowerCase().includes(needle) || (t.person.name ?? "").toLowerCase().includes(needle)));
  const shownHistory = (corr.data?.corrections ?? []).filter((c) => history === "all" || c.status === history);
  const cols = "lg:grid-cols-[minmax(0,2.2fr)_8.5rem_repeat(4,minmax(0,1fr))_7.5rem_auto]";

  return (
    <div className="space-y-4 sm:space-y-5">
      <TeamShiftsToCheck now={now} />
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        <TimeStat testId="team-today" icon={Clock} label="All staff combined · today" hint="Every staff member added together" value={formatHM(sumDays(rows, today, today).working)} />
        <TimeStat testId="team-week" icon={CalendarDays} label="All staff combined · this week" value={formatHM(sumDays(rows, thisMonday, today).working)} hint="Added together · Monday to Sunday" />
        <TimeStat testId="team-month" icon={CalendarRange} label="All staff combined · this month" value={formatHM(sumDays(rows, monthFirstDay(thisMonth), today).working)} hint={`Added together · ${monthLabel(thisMonth, true)}`} />
        <TimeStat testId="team-now" icon={Users} label="Currently clocked in" value={String(count("in"))} hint={<>{count("break")} on break · {count("out")} clocked out · {corr.data ? pending.length : "—"} correction{pending.length === 1 ? "" : "s"} pending</>} />
      </div>
      <p className="text-xs text-muted-foreground" data-testid="combined-note">The figures above add every staff member's hours together, so they can exceed the hours in a day. One person's own hours are in the staff list below and on their timesheet.</p>
      {hours.data.truncated && <p role="status" className="text-xs font-semibold text-warning">There are more shifts in this period than one report can read, so some totals may be short. Open a person's timesheet and choose shorter dates for exact figures.</p>}
      {hours.data.rosterIncomplete && <p role="status" className="text-xs font-semibold text-warning">The staff list could not be read, so only accounts with recorded hours are shown.</p>}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
        <section data-testid="team-daily" className="pb-panel min-w-0 p-4 sm:p-5">
          <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">{panelHead(BarChart3, "Daily hours — last 7 days", `Whole team · ${easternDayLabel(monday)} to ${easternDayLabel(shiftCalendarDay(monday, 6))} · ${formatHM(weekSum.working)}`)}
            <div className="flex shrink-0 gap-1"><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Previous week" disabled={shiftCalendarDay(monday, -7) < baseFrom} onClick={() => { setMonday(shiftCalendarDay(monday, -7)); setWeekPick(null); }}><ChevronLeft /></Button><Button variant="outline" size="icon" className="h-11 w-11" aria-label="Next week" disabled={monday >= thisMonday} onClick={() => { setMonday(shiftCalendarDay(monday, 7)); setWeekPick(null); }}><ChevronRight /></Button></div></div>
          <HoursBars label="Team hours each day of the week" bars={week} selected={weekPick} onSelect={(k) => setWeekPick(k === weekPick ? null : k)} />
          {weekChosen ? <BarBreakdown title={weekChosen.sub ?? weekChosen.label} sum={weekChosen.sum} /> : weekSum.clocked === 0 ? emptyNote("No hours were recorded by anyone this week.") : <p className="mt-3 text-xs text-muted-foreground">Choose a day to see its clocked time, breaks and shifts.</p>}
        </section>
        <section data-testid="team-monthly" className="pb-panel min-w-0 p-4 sm:p-5">
          <div className="mb-3">{panelHead(LineChart, "Monthly hours", `Whole team · ${monthLabel(monthPick, true)} · ${formatHM(picked.working)} · ${picked.shifts} shift${picked.shifts === 1 ? "" : "s"} · breaks ${formatHM(picked.breaks)}`)}</div>
          <HoursTrend label="Team hours per month over twelve months" points={trend} selected={monthPick} onSelect={setMonthPick} />
          {trend.every((p) => p.value === 0) && emptyNote("No hours have been recorded in the last twelve months.")}
        </section>
      </div>

        <TeamLiveBoard now={now} onOpen={setViewing} />
        <ActivityReport scope="team" rows={rows} team={team.filter((t) => t.person.role).map((t) => t.person)} viewerId={viewerId} today={today} thisMonday={thisMonday} baseFrom={baseFrom} canExplain={false} onOpen={setViewing} />
        <ActivityOwnerControls />

        <section data-testid="team-timesheets" className="pb-panel min-w-0 p-4 sm:p-5">
          <div className="mb-3">{panelHead(Users, "Team timesheets", "Every account with a staff role, from your existing role system")}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <label className="relative text-xs font-semibold lg:col-span-1">Name or username<Search aria-hidden="true" className="pointer-events-none absolute bottom-3.5 left-3 h-4 w-4 text-muted-foreground" /><Input value={search} maxLength={64} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="mt-1 min-h-11 pl-9" /></label>
            <label className="text-xs font-semibold">Role<select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="all">All roles</option><option value="owner">Owner</option><option value="admin">Admin</option><option value="moderator">Moderator</option><option value="support">Support</option>{team.some((t) => !t.person.role) && <option value="none">No staff role now</option>}</select></label>
            <label className="text-xs font-semibold">Status<select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="all">Any status</option><option value="in">Clocked in</option><option value="break">On break</option><option value="out">Clocked out</option></select></label>
            <label className="text-xs font-semibold">From<Input type="date" value={from} min={baseFrom} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 min-h-11" /></label>
            <label className="text-xs font-semibold">To<Input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="mt-1 min-h-11" /></label>
          </div>
          {!rangeOk && <p role="alert" className="mt-2 text-sm font-semibold text-destructive">Choose a start date on or before the end date, within the last twelve months. Older months are in each person's own timesheet.</p>}
          <div aria-hidden="true" className={`mt-4 hidden gap-3 px-3 text-xs font-semibold text-muted-foreground lg:grid ${cols}`}><span>Staff member</span><span>Role</span><span className="text-right">Today</span><span className="text-right">Last 7 days</span><span className="text-right">This month</span><span className="text-right">Chosen dates</span><span>Status</span><span className="sr-only">Open</span></div>
          {!list.length ? emptyNote(team.length ? "No staff member matches these filters." : "No staff accounts were found.") : (
            <ul className="mt-2 space-y-2 lg:space-y-0 lg:divide-y lg:divide-border">{list.map(({ person: p, state }) => { const cell = (label: string, a: string, b: string, strong = false) => (
              <div className="lg:text-right"><p className="text-[11px] text-muted-foreground lg:hidden">{label}</p><p className={`whitespace-nowrap text-sm tabular-nums ${strong ? "font-black" : "font-semibold"}`}>{formatHM(sumDays(rows, a, b, p.id).working)}</p></div>
            ); return (
              <li key={p.id} data-testid="team-row" className={`grid gap-3 rounded-xl border border-border p-3 lg:items-center lg:rounded-none lg:border-0 ${cols}`}>
                <PersonCell person={p} you={p.id === viewerId} size="md" />
                <div><RoleBadge role={p.role} /></div>
                <div className="grid grid-cols-2 gap-3 min-[420px]:grid-cols-4 lg:contents">
                  {cell("Today", today, today)}{cell("Last 7 days", last7, today)}{cell("This month", monthFirstDay(thisMonth), today, true)}
                  {rangeOk ? cell("Chosen dates", from, to) : <div className="lg:text-right"><p className="text-[11px] text-muted-foreground lg:hidden">Chosen dates</p><p className="text-sm">—</p></div>}
                </div>
                <ClockStatus state={state} />
                <Button variant="outline" className="min-h-11" onClick={() => setViewing(p.id)}><Eye className="h-4 w-4" />View timesheet</Button>
              </li>
            ); })}</ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Only you can see this. Hours are clocked time minus breaks, in Eastern Time. An account is always matched by its permanent account, so a changed username keeps the same records.</p>
        </section>

      {tests.length > 0 && (
        <section data-testid="test-records" className="pb-panel min-w-0 p-4 sm:p-5">
          {panelHead(FileCheck2, "Test records — not counted", "Kept permanently, apart from your team")}
          <p className="mt-2 text-sm text-muted-foreground">{TEST_RECORD_NOTE} The hours below are not part of any figure above or of anyone's lifetime hours.</p>
          <ul className="mt-2 divide-y divide-border"><PagedRecords rows={tests} as="li" label="test records">{(page) => page.map((p) => { const s = sumDays(testRows, baseFrom, today, p.id); return (
            <li key={p.id} data-testid="test-record-row" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
              <div className="min-w-0"><p className="truncate text-sm font-bold">{personLabel(p)}</p><p className="text-xs text-muted-foreground">{s.shifts} test shift{s.shifts === 1 ? "" : "s"} · {formatHM(s.working)} recorded, not counted</p></div>
              <Button variant="outline" className="min-h-11" onClick={() => setViewing(p.id)}><Eye className="h-4 w-4" />View record</Button>
            </li>
          ); })}</PagedRecords></ul>
        </section>
      )}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-2 xl:items-start">
        <section data-testid="needs-review" className="pb-panel min-w-0 p-4 sm:p-5">
          {panelHead(FileCheck2, `Needs review (${corr.data ? pending.length : "…"})`, "Staff correction requests waiting for you")}
          {corr.isPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading…</p> : corr.isError || corr.data.error ? <p role="alert" className="mt-3 text-sm text-destructive">{corr.data?.error ?? "Correction requests could not be loaded."}</p>
            : pending.length ? <ul className="mt-1 divide-y divide-border">{pending.map((c) => <CorrectionDecision key={c.id} c={c} decide={decide} onDone={() => { void corr.refetch(); void hours.refetch(); }}
              {...(c.staff_id === viewerId ? { blocked: "This is your own request. You cannot decide it; it waits for the independent reviewer." } : {})} />)}</ul> : emptyNote("Nothing is waiting for a decision.")}
        </section>

      <section data-testid="correction-history" className="pb-panel min-w-0 p-4 sm:p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">{panelHead(FileCheck2, "Correction history", "Every request, with who decided it and when")}
          <select aria-label="Show corrections" value={history} onChange={(e) => setHistory(e.target.value as typeof history)} className="min-h-11 rounded-md border border-input bg-background px-3 text-sm"><option value="all">All</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></div>
        {shownHistory.length ? <ul className="mt-1 divide-y divide-border"><PagedRecords rows={shownHistory} as="li" label="corrections">{(page) => page.map((c) => { const d = c.status === "pending" ? (c.staff_id === viewerId ? "the independent reviewer" : "you") : c.decider_username ? `@${c.decider_username}` : undefined; return <CorrectionHistoryRow key={c.id} c={c} {...(d ? { decider: d } : {})} />; })}</PagedRecords></ul> : emptyNote(history === "all" ? "No correction requests yet." : `No ${history} correction requests.`)}
        <p className="mt-2 text-xs text-muted-foreground">Requests and decisions are permanent. They cannot be edited or deleted, and the times first recorded are always kept.</p>
      </section>
      </div>
      <ReviewerSettings />
    </div>
  );
}
