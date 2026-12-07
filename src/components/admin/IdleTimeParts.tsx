import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, MousePointerClick } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useLifetimeHours } from "@/hooks/useStaffHours";
import { getCompanyIdleLifetime, getTimesheetStatus, setIdleThreshold } from "@/lib/staffTimesheet.functions";
import { activeSeconds, easternDayLabel, easternTime, formatDuration, formatHM, idlePercent, monthFirstDay, monthLabel, shiftIdle, shiftTotals, sumDays, TIME_TRACKING_FIRST_DAY, type DayRow, type DaySum, type IdlePeriod, type Person, type Shift } from "@/lib/staffTimesheet";
import { IDLE_EXPLAINER, IDLE_LABELS, IDLE_NOT_MONITORED, IDLE_THRESHOLD_CHOICES, monitoringNoticeV2, thresholdLabel, type Notice } from "@/lib/staffIdle";
import { PersonCell, RoleBadge } from "./TimeDashboardParts";
import { TIME_STATUS_KEY } from "./StaffActivityReporter";

/** Whether idle tracking is switched on in the database, and the threshold in force. `threshold` null means it is not. */
export function useIdleSetting() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 30_000, retry: false });
  const s = q.data;
  return { loaded: !q.isPending, threshold: s && s.installed && typeof s.idle_threshold_seconds === "number" ? s.idle_threshold_seconds : null, isOwner: !!s && s.installed && !!s.is_owner };
}

export function NoticeText({ notice }: { notice: Notice }) {
  const list = (title: string, items: readonly string[]) => <div><p className="font-bold">{title}</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{items.map((t) => <li key={t}>{t}</li>)}</ul></div>;
  return (
    <div data-testid={`notice-v${notice.version}`} className="space-y-3 text-sm">
      {list("What is recorded while you are clocked in", notice.recorded)}
      {notice.calculation && list("How idle time is calculated", notice.calculation)}
      {list("What is never recorded", notice.never)}
      {list("Who can see it", notice.access)}
      <p className="text-muted-foreground">{notice.meaning}</p>
      <p className="text-muted-foreground">Records are permanent: recorded times, corrections and decisions cannot be edited or deleted. Times are shown in Eastern Time.</p>
    </div>
  );
}

const figure = (label: string, value: ReactNode, sub?: ReactNode, strong = false) => (
  <div className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`text-lg tabular-nums ${strong ? "font-black text-primary" : "font-bold"}`}>{value}</dd>{sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}</div>
);
/** The six figures of the idle report for one period. Recorded shift time is shown untouched beside the rest; an unmonitored period shows dashes, never zeros. */
export function IdleFigures({ sum, testId }: { sum: DaySum; testId?: string }) {
  const on = sum.monitored > 0, pct = idlePercent(sum);
  return (
    <div data-testid={testId}>
      <dl className="grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {figure("Recorded shift time", formatHM(sum.working), "Clocked minus breaks", true)}
        {figure("Recorded breaks", formatHM(sum.breaks))}
        {figure("Confirmed idle time", on ? formatHM(sum.idle) : "—", "Not deducted")}
        {figure(IDLE_LABELS.away, on ? formatHM(sum.away) : "—", "Not counted as idle")}
        {figure("Calculated active time", on ? formatHM(activeSeconds(sum)) : "—", "Shift time − idle")}
        {figure("Idle share of shift time", pct == null ? "—" : `${pct}%`)}
      </dl>
      {!on && sum.working > 0 && <p role="status" className="mt-2 text-xs text-muted-foreground">{IDLE_NOT_MONITORED}</p>}
      {on && sum.monitored < sum.working && <p role="status" className="mt-2 text-xs text-muted-foreground">Idle figures cover {formatHM(sum.monitored)} of the {formatHM(sum.working)} recorded. The rest was recorded before idle tracking began or added by a correction, and has no idle figure.</p>}
      {sum.flagged > 0 && <p role="status" data-testid="idle-flagged" className="mt-2 flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-xs font-semibold"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span>{sum.flagged} period{sum.flagged === 1 ? "" : "s"} flagged for review: the end was never reported, or the records disagree. Flagged periods are not counted and no end time is filled in. They are listed in the shift history.</span></p>}
    </div>
  );
}

type Period = "today" | "week" | "month" | "custom" | "all";
const PERIODS: { key: Period; label: string }[] = [{ key: "today", label: "Today" }, { key: "week", label: "This week" }, { key: "month", label: "This month" }, { key: "custom", label: "Custom dates" }, { key: "all", label: "Lifetime" }];
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
function usePeriod(today: string, thisMonday: string, thisMonth: string, baseFrom: string) {
  const [period, setPeriod] = useState<Period>("week"), [from, setFrom] = useState(thisMonday), [to, setTo] = useState(today);
  const customOk = isDay(from) && isDay(to) && from <= to && from >= baseFrom && to <= today;
  const range = period === "today" ? { from: today, to: today } : period === "week" ? { from: thisMonday, to: today } : period === "month" ? { from: monthFirstDay(thisMonth), to: today }
    : period === "custom" ? (customOk ? { from, to } : null) : { from: baseFrom > TIME_TRACKING_FIRST_DAY ? baseFrom : TIME_TRACKING_FIRST_DAY, to: today };
  const label = !range ? "" : period === "today" ? easternDayLabel(today) : period === "month" ? monthLabel(thisMonth, true) : `${easternDayLabel(range.from)} to ${easternDayLabel(range.to)}`;
  const picker = (name: string) => (
    <div className="space-y-2">
      <div role="group" aria-label={`${name} period`} className="flex flex-wrap gap-2">{PERIODS.map((p) => <button key={p.key} type="button" className="pb-chip" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>)}</div>
      {period === "custom" && <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,12rem))]">
        <label className="text-xs font-semibold">From<Input type="date" value={from} min={baseFrom} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 min-h-11" /></label>
        <label className="text-xs font-semibold">To<Input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="mt-1 min-h-11" /></label>
      </div>}
      {period === "custom" && !customOk && <p role="alert" className="text-sm font-semibold text-destructive">Choose a start date on or before the end date, within the last twelve months.</p>}
    </div>
  );
  return { period, range, label, picker };
}

const head = (title: string, sub: ReactNode) => (
  <div className="mb-3 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
    <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/30"><MousePointerClick className="h-4 w-4" /></span>
    <div className="min-w-0"><h2 className="truncate text-base font-black sm:text-lg">{title}</h2><p className="text-xs text-muted-foreground">{sub}</p></div>
  </div>
);
const offNote = (
  <div role="status" data-testid="idle-off" className="space-y-2 rounded-xl bg-muted p-3 text-sm">
    <p><strong>Idle tracking is not switched on yet.</strong> It needs a database addition that is waiting for the Owner's approval. No idle time is being collected, and none will ever be created for shifts recorded before it is switched on.</p>
    <details><summary className="min-h-11 cursor-pointer font-bold leading-[2.75rem]">Read the updated monitoring notice that will apply</summary><div className="mt-1"><NoticeText notice={monitoringNoticeV2()} /></div></details>
  </div>
);

/** One account's idle report inside its timesheet: today, this week, this month, chosen dates and lifetime. */
export function IdleReport({ rows, staffId, today, thisMonday, thisMonth, baseFrom }: { rows: DayRow[]; staffId: string | null; today: string; thisMonday: string; thisMonth: string; baseFrom: string }) {
  const setting = useIdleSetting(), life = useLifetimeHours(staffId), p = usePeriod(today, thisMonday, thisMonth, baseFrom);
  const l = life.data?.lifetime;
  const sum: DaySum | null = p.period === "all" ? (l ? { ...l.total, shifts: l.shifts, ...l.idle } : null) : p.range ? sumDays(rows, p.range.from, p.range.to) : null;
  return (
    <section aria-label="Idle and active time" data-testid="idle-report" className="pb-panel min-w-0 p-4 sm:p-5">
      {head("Idle and active time", setting.threshold ? <>An idle period begins after {thresholdLabel(setting.threshold)} with no interaction on the timesheet page · Eastern Time</> : "Shown beside recorded hours, never taken off them")}
      {!setting.loaded ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : setting.threshold == null ? offNote : <div className="space-y-3">
        {p.picker("Idle report")}
        {p.period === "all" && life.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : sum ? <>
          <p className="text-xs font-semibold text-muted-foreground">{p.period === "all" ? "Every recorded shift since the time clock began" : p.label}</p>
          <IdleFigures sum={sum} testId="idle-figures" />
        </> : p.period === "all" ? <p role="alert" className="text-sm text-destructive">The lifetime report could not be loaded.</p> : null}
        <p className="text-xs text-muted-foreground">{IDLE_EXPLAINER}</p>
      </div>}
    </section>
  );
}

const span = (p: IdlePeriod) => p.ended_at ? formatDuration((new Date(p.ended_at).getTime() - new Date(p.started_at).getTime()) / 1000) : null;
/** A shift's idle and away periods in its history row: start, end and length, with incomplete periods flagged and left without an end. */
export function ShiftIdle({ shift, now }: { shift: Shift; now: number }) {
  if (shift.idle_periods == null) return null; // idle tracking is not in the database
  if (!shift.idle_monitored) return <p data-testid="shift-idle" className="text-xs text-muted-foreground">Idle time was not collected for this shift.</p>;
  const i = shiftIdle(shift, now), t = shiftTotals(shift, now);
  return (
    <div data-testid="shift-idle" className="space-y-1 rounded-lg bg-muted/60 p-2 text-xs">
      <p><span className="font-bold">Shift time {formatHM(t.working)}</span> · confirmed idle <span className="font-bold tabular-nums">{formatHM(i.idle)}</span> · away / unverified <span className="font-bold tabular-nums">{formatHM(i.away)}</span> · calculated active <span className="font-bold tabular-nums text-primary">{formatHM(activeSeconds(i))}</span></p>
      {!shift.idle_periods.length ? <p className="text-muted-foreground">No idle or away period was recorded in this shift.</p> : <ul className="space-y-0.5">{shift.idle_periods.map((p) => (
        <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-2">
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${p.status === "incomplete" ? "bg-warning/20 text-warning" : p.kind === "idle" ? "bg-highlight/15 text-highlight" : "bg-accent text-accent-foreground"}`}>{IDLE_LABELS[p.kind]}</span>
          <span>{p.status === "complete" ? <>{easternTime(p.started_at)} – {easternTime(p.ended_at ?? p.started_at)} <span className="text-muted-foreground">({span(p)})</span></>
            : p.status === "open" ? <>{easternTime(p.started_at)} – in progress <span className="text-muted-foreground">(last confirmed {easternTime(p.last_confirmed_at)})</span></>
            : <>{easternTime(p.started_at)} – <strong className="text-warning">end not recorded</strong> <span className="text-muted-foreground">(flagged for review, not counted; last confirmed {easternTime(p.last_confirmed_at)}. {p.flag_reason === "session_lost" ? "The page that reported it was closed." : "The page stopped reporting."})</span></>}</span>
        </li>
      ))}</ul>}
      {i.flagged > 0 && <p className="font-semibold text-warning">{i.flagged} flagged for review in this shift.</p>}
    </div>
  );
}

/** Owner only: the company's idle summary and a comparison of every staff member for one period, plus the threshold. */
export function TeamIdleReport({ rows, team, viewerId, today, thisMonday, thisMonth, baseFrom, onOpen }: { rows: DayRow[]; team: Person[]; viewerId: string; today: string; thisMonday: string; thisMonth: string; baseFrom: string; onOpen: (id: string) => void }) {
  const setting = useIdleSetting(), p = usePeriod(today, thisMonday, thisMonth, baseFrom), qc = useQueryClient(), { user } = useAuth();
  const loadLifetime = useServerFn(getCompanyIdleLifetime);
  const companyLifetime = useQuery({ queryKey: ["staff-idle-lifetime", user?.id], enabled: p.period === "all" && setting.threshold != null, queryFn: () => loadLifetime(), staleTime: 30_000, retry: false });
  const reportingRows = p.period === "all" ? companyLifetime.data?.rows ?? [] : rows;
  const save = useServerFn(setIdleThreshold);
  const [choice, setChoice] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const change = async () => {
    if (choice == null || busy) return; setBusy(true);
    try { const res = await save({ data: { seconds: choice } }); if (res.ok) { toast.success(`Idle periods now begin after ${thresholdLabel(choice)}. Earlier periods keep the threshold they began under.`); setChoice(null); await qc.invalidateQueries({ queryKey: TIME_STATUS_KEY(user?.id) }); } else toast.error(res.error ?? "That could not be saved. Nothing was changed."); }
    catch { toast.error("That could not be saved. Nothing was changed."); } finally { setBusy(false); }
  };
  const chosenRange = p.period === "all" ? { from: TIME_TRACKING_FIRST_DAY, to: today } : p.range;
  const per = chosenRange ? team.map((person) => ({ person, sum: sumDays(reportingRows, chosenRange.from, chosenRange.to, person.id) })) : [];
  const cell = (v: ReactNode, strong = false) => <td className={`whitespace-nowrap p-2 text-right tabular-nums ${strong ? "font-black" : "font-semibold"}`}>{v}</td>;
  return (
    <section aria-label="Team idle report" data-testid="team-idle" className="pb-panel min-w-0 p-4 sm:p-5">
      {head("Team idle and active time", setting.threshold ? <>An idle period begins after {thresholdLabel(setting.threshold)} with no interaction on the timesheet page · only you can see this</> : "Shown beside recorded hours, never taken off them")}
      {!setting.loaded ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : setting.threshold == null ? offNote : <div className="space-y-3">
        {p.picker("Team idle report")}
        {p.period === "all" && companyLifetime.isPending ? <p role="status" className="text-sm">Loading lifetime records…</p> : p.period === "all" && (companyLifetime.isError || companyLifetime.data?.error) ? <p role="alert" className="text-sm text-destructive">Lifetime records could not be loaded.</p> : chosenRange && <>
          <p className="text-xs font-semibold text-muted-foreground">{p.period === "all" ? `Everything recorded from ${easternDayLabel(chosenRange.from)}` : p.label} · company total</p>
          {p.period === "all" && companyLifetime.data?.truncated && <p role="status" className="text-xs text-warning">Some months exceed the read limit. This lifetime report is incomplete; use shorter date ranges for review.</p>}
          <IdleFigures sum={sumDays(reportingRows, chosenRange.from, chosenRange.to)} testId="team-idle-figures" />
          <div className="relative overflow-x-auto"><table className="w-full min-w-[56rem] text-left text-xs">
            <caption className="sr-only">Idle and active time by staff member</caption>
            <thead className="text-muted-foreground"><tr><th scope="col" className="min-w-[12rem] p-2">Staff member</th><th scope="col" className="p-2">Role</th>{["Shift time", "Breaks", "Confirmed idle", "Away / unverified", "Calculated active", "Idle share", "Flagged"].map((h) => <th key={h} scope="col" className="p-2 text-right">{h}</th>)}<th scope="col" className="sr-only">Open</th></tr></thead>
            <tbody>{per.map(({ person, sum }) => { const on = sum.monitored > 0, pct = idlePercent(sum); return (
              <tr key={person.id} data-testid="team-idle-row" className="border-t border-border">
                <td className="p-2"><PersonCell person={person} you={person.id === viewerId} /></td><td className="p-2"><RoleBadge role={person.role} /></td>
                {cell(formatHM(sum.working), true)}{cell(formatHM(sum.breaks))}{cell(on ? formatHM(sum.idle) : "—")}{cell(on ? formatHM(sum.away) : "—")}{cell(on ? formatHM(activeSeconds(sum)) : "—")}{cell(pct == null ? "—" : `${pct}%`)}
                {cell(sum.flagged ? <span className="text-warning">{sum.flagged}</span> : "0")}
                <td className="p-2 text-right"><Button variant="outline" className="min-h-11" onClick={() => onOpen(person.id)}>View</Button></td>
              </tr>
            ); })}</tbody>
          </table></div>
          {!per.length && <p role="status" className="text-sm text-muted-foreground">No staff accounts were found.</p>}
        </>}
        <p className="text-xs text-muted-foreground">{IDLE_EXPLAINER} A dash means idle time was not being collected for that person in this period.</p>
        <div className="grid grid-cols-1 items-end gap-2 rounded-xl border border-border/60 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <p className="text-sm"><span className="font-bold">Inactivity threshold: {thresholdLabel(setting.threshold)}.</span> <span className="text-muted-foreground">A change applies to periods that begin afterwards and is kept on record. The monitoring notice always shows the value in force.</span></p>
          <label className="text-xs font-semibold">New threshold<select value={choice ?? setting.threshold} onChange={(e) => setChoice(Number(e.target.value))} className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm">{[...new Set([...IDLE_THRESHOLD_CHOICES, setting.threshold])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{thresholdLabel(v)}</option>)}</select></label>
          <Button className="min-h-11" disabled={busy || choice == null || choice === setting.threshold} onClick={() => void change()}>Save</Button>
        </div>
      </div>}
    </section>
  );
}
