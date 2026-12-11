import { type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { getTimesheetStatus } from "@/lib/staffTimesheet.functions";
import { activeSeconds, easternTime, formatDuration, formatHM, idlePercent, shiftIdle, shiftTotals, type DaySum, type IdlePeriod, type Shift } from "@/lib/staffTimesheet";
import { IDLE_LABELS, IDLE_NOT_MONITORED, type Notice } from "@/lib/staffIdle";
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
        {figure("Idle time", on ? formatHM(sum.idle) : "—", "Not deducted")}
        {figure(IDLE_LABELS.away, on ? formatHM(sum.away) : "—", "Not deducted")}
        {figure("Active time", on ? formatHM(activeSeconds(sum)) : "—", "Shift time − idle − away − disconnected")}
        {figure("Idle share of shift time", pct == null ? "—" : `${pct}%`)}
      </dl>
      {!on && sum.working > 0 && <p role="status" className="mt-2 text-xs text-muted-foreground">{IDLE_NOT_MONITORED}</p>}
      {on && sum.monitored < sum.working && <p role="status" className="mt-2 text-xs text-muted-foreground">Idle figures cover {formatHM(sum.monitored)} of the {formatHM(sum.working)} recorded. The rest was recorded before idle tracking began or added by a correction, and has no idle figure.</p>}
      {sum.flagged > 0 && <p role="status" data-testid="idle-flagged" className="mt-2 flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-xs font-semibold"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span>{sum.flagged} period{sum.flagged === 1 ? "" : "s"} flagged for review: the end was never reported, or the records disagree. Flagged periods are not counted and no end time is filled in. They are listed in the shift history.</span></p>}
    </div>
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
      <p><span className="font-bold">Shift time {formatHM(t.working)}</span> · idle <span className="font-bold tabular-nums">{formatHM(i.idle)}</span> · away <span className="font-bold tabular-nums">{formatHM(i.away)}</span> · disconnected <span className="font-bold tabular-nums">{formatHM(i.disconnected)}</span> · active <span className="font-bold tabular-nums text-primary">{formatHM(activeSeconds(i))}</span></p>
      {!shift.idle_periods.length ? <p className="text-muted-foreground">No inactivity was recorded in this shift.</p> : <ul className="space-y-0.5">{shift.idle_periods.map((p) => (
        <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-2">
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${p.status === "incomplete" ? "bg-warning/20 text-warning" : p.kind === "idle" ? "bg-highlight/15 text-highlight" : p.kind === "away" ? "bg-warning/15 text-warning" : "bg-destructive/10 text-destructive"}`}>{IDLE_LABELS[p.kind]}</span>
          <span>{p.status === "complete" ? <>{easternTime(p.started_at)} – {easternTime(p.ended_at ?? p.started_at)} <span className="text-muted-foreground">({span(p)})</span></>
            : p.status === "open" ? <>{easternTime(p.started_at)} – in progress <span className="text-muted-foreground">(last confirmed {easternTime(p.last_confirmed_at)})</span></>
            : <>{easternTime(p.started_at)} – <strong className="text-warning">end not recorded</strong> <span className="text-muted-foreground">(flagged for review, not counted; last confirmed {easternTime(p.last_confirmed_at)}. {p.flag_reason === "session_lost" ? "The page that reported it was closed." : "The page stopped reporting."})</span></>}</span>
        </li>
      ))}</ul>}
      {i.flagged > 0 && <p className="font-semibold text-warning">{i.flagged} flagged for review in this shift.</p>}
    </div>
  );
}
