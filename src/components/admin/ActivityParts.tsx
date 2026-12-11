import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Activity, AlertTriangle, Download, FileText, Radio, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useLifetimeHours } from "@/hooks/useStaffHours";
import { decideInactivityExplanation, explainInactivity, getCompanyIdleLifetime, getInactivityExplanations, getInactivitySessions, getTeamLiveStatus, getTimesheetStatus, setActivitySettings, type SessionRow } from "@/lib/staffTimesheet.functions";
import { activeSeconds, easternDateTime, easternDayLabel, easternTime, formatDuration, formatHM, personLabel, sumDays, TIME_TRACKING_FIRST_DAY, type DayRow, type DaySum, type LiveState, type LiveStatus, type Person } from "@/lib/staffTimesheet";
import { DEFAULT_ACTIVITY_SETTINGS, IDLE_LABELS, LIVE_STATUS_LABEL, LIVE_STATUS_MEANING, monitoringNoticeV3, thresholdLabel } from "@/lib/staffIdle";
import { dailyCsvRows, daysBetween, FIGURE_ROWS, periodRange, REPORT_PERIODS, REPORT_SAFEGUARD, reportBuckets, reportFigures, sessionCsvRows, type Bucket, type ReportPeriod } from "@/lib/staffActivityReport";
import { downloadCsvRows, saveBlob } from "@/lib/csvDownload";
import { NoticeText } from "./IdleTimeParts";
import { PersonCell, RoleBadge } from "./TimeDashboardParts";
import { TEAM_LIVE_KEY, TIME_STATUS_KEY } from "./StaffActivityReporter";

/** The activity settings in force, or null while activity status is not in the database. */
export function useActivitySetting() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 30_000, retry: false });
  const s = q.data;
  return { loaded: !q.isPending, settings: s && s.installed && s.activity_settings ? s.activity_settings : null, live: s && s.installed ? s.live ?? null : null, isOwner: !!s && s.installed && !!s.is_owner };
}

const STATUS_STYLE: Record<LiveStatus, string> = { active: "bg-success/15 text-success ring-success/40", idle: "bg-highlight/15 text-highlight ring-highlight/40", away: "bg-warning/15 text-warning ring-warning/40",
  on_break: "bg-accent text-accent-foreground ring-border", offline: "bg-destructive/10 text-destructive ring-destructive/30", clocked_out: "bg-muted text-muted-foreground ring-border" };
export function StatusChip({ status }: { status: LiveStatus }) {
  return <span data-testid="activity-status" data-status={status} title={LIVE_STATUS_MEANING[status]} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${STATUS_STYLE[status]}`}><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />{LIVE_STATUS_LABEL[status]}</span>;
}
const ago = (iso: string | null | undefined, now: number) => (iso ? formatDuration(Math.max(0, (now - new Date(iso).getTime()) / 1000)) : null);

const head = (Icon: typeof Activity, title: string, sub: ReactNode, action?: ReactNode) => (
  <div className="mb-3 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
    <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/30"><Icon className="h-4 w-4" /></span>
    <div className="min-w-0"><h2 className="truncate text-base font-black sm:text-lg">{title}</h2><p className="text-xs text-muted-foreground">{sub}</p></div>
    {action && <div className="col-span-2 sm:col-span-1">{action}</div>}
  </div>
);
const offNote = (
  <div role="status" data-testid="activity-off" className="space-y-2 rounded-xl bg-muted p-3 text-sm">
    <p><strong>Activity status and inactivity records are not switched on yet.</strong> They need a database addition that is waiting for the Owner's approval. Nothing is being collected, and no record will ever be created for shifts worked before it is switched on.</p>
    <details><summary className="min-h-11 cursor-pointer font-bold leading-[2.75rem]">Read the monitoring notice that will apply</summary><div className="mt-1"><NoticeText notice={monitoringNoticeV3()} /></div></details>
  </div>
);

/** The signed-in person's own status right now, with what it means. */
export function MyActivityStatus({ now }: { now: number }) {
  const a = useActivitySetting();
  if (!a.settings || !a.live) return null;
  return (
    <p data-testid="my-activity-status" className="flex flex-wrap items-center gap-2 text-sm"><StatusChip status={a.live.status} />
      <span className="text-muted-foreground">{LIVE_STATUS_MEANING[a.live.status]} Idle after {thresholdLabel(a.settings.idle_seconds)}, away after {thresholdLabel(a.settings.away_seconds)}.{a.live.last_activity ? ` Last activity ${ago(a.live.last_activity, now)} ago.` : ""}</span></p>
  );
}

/** Owner only: every staff member's status right now, refreshed twice a minute. */
export function TeamLiveBoard({ now, onOpen }: { now: number; onOpen?: (id: string) => void }) {
  const a = useActivitySetting(), load = useServerFn(getTeamLiveStatus);
  const q = useQuery({ queryKey: TEAM_LIVE_KEY, queryFn: () => load(), enabled: !!a.settings && a.isOwner, refetchInterval: 30_000, staleTime: 15_000, retry: false });
  if (!a.loaded || !a.isOwner) return null;
  const order: LiveStatus[] = ["active", "idle", "away", "on_break", "offline", "clocked_out"];
  const rows = [...(q.data?.rows ?? [])].sort((x, y) => order.indexOf(x.status) - order.indexOf(y.status));
  const people = new Map((q.data?.people ?? []).map((p) => [p.id, p]));
  return (
    <section aria-label="Team status right now" data-testid="team-live" className="pb-panel min-w-0 p-4 sm:p-5">
      {head(Radio, "Team status right now", "Updates twice a minute · only you can see this")}
      {!a.settings ? offNote : q.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : q.isError || q.data.error ? <p role="alert" className="text-sm text-destructive">{q.data?.error ?? "The team status could not be loaded."} <button className="underline" onClick={() => void q.refetch()}>Try again</button></p> : <>
        <dl className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{order.map((s) => <div key={s} className="rounded-xl bg-muted/60 p-2.5"><dt className="text-xs text-muted-foreground">{LIVE_STATUS_LABEL[s]}</dt><dd className="text-lg font-black tabular-nums">{rows.filter((r) => r.status === s).length}</dd></div>)}</dl>
        <ul className="divide-y divide-border">{rows.map((r) => { const p = people.get(r.staff_id); if (!p) return null; return (
          <li key={r.staff_id} data-testid="team-live-row" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
            <div className="min-w-0"><PersonCell person={p} /><p className="mt-1 text-xs text-muted-foreground">{r.status === "clocked_out" ? (r.since ? `Clocked out ${easternDateTime(r.since)}` : "No shift recorded") : <>{LIVE_STATUS_LABEL[r.status]} for {ago(r.since, now) ?? "—"}{r.last_activity ? ` · last activity ${easternTime(r.last_activity)}` : ""}</>}</p></div>
            <div className="flex items-center gap-2"><RoleBadge role={p.role} /><StatusChip status={r.status} />{onOpen && <Button variant="outline" className="min-h-11" onClick={() => onOpen(r.staff_id)}>View</Button>}</div>
          </li>
        ); })}</ul>
        {!rows.length && <p role="status" className="text-sm text-muted-foreground">No staff accounts were found.</p>}
        <p className="mt-2 text-xs text-muted-foreground">Offline means nothing has been heard from that person's management area for over two and a half minutes (connection lost, device asleep or browser closed). It is kept apart from Idle and Away.</p>
      </>}
    </section>
  );
}

const SEGMENTS = [{ key: "active", label: "Active", cls: "bg-success" }, { key: "idle", label: "Idle", cls: "bg-highlight" }, { key: "away", label: "Away", cls: "bg-warning" }, { key: "disconnected", label: "Disconnected", cls: "bg-destructive/60" }, { key: "breaks", label: "Break", cls: "bg-muted-foreground/40" }] as const;
const parts = (sum: DaySum) => { const on = sum.monitored > 0; return { active: on ? activeSeconds(sum) : sum.working, idle: on ? sum.idle : 0, away: on ? sum.away : 0, disconnected: on ? sum.disconnected : 0, breaks: sum.breaks }; };
const Legend = () => <ul aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{SEGMENTS.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${s.cls}`} />{s.label}</li>)}</ul>;

/** Stacked bars of how clocked time was spent. Every bar is a button, so it works with a mouse, a finger or the keyboard. */
function BreakdownBars({ buckets, selected, onSelect }: { buckets: Bucket[]; selected: string | null; onSelect: (b: Bucket) => void }) {
  const top = Math.max(3600, ...buckets.map((b) => b.sum.clocked));
  return (
    <div role="group" aria-label="How clocked time was spent" data-testid="activity-bars" className="grid h-44 items-end gap-px sm:gap-1" style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}>
      {buckets.map((b, i) => { const p = parts(b.sum), on = selected === b.key, title = b.isDay ? easternDayLabel(b.from) : `${easternDayLabel(b.from)} to ${easternDayLabel(b.to)}`; return (
        <button key={b.key} type="button" aria-pressed={on} onClick={() => onSelect(b)} title={`${title}: ${formatHM(b.sum.clocked)} clocked`}
          aria-label={`${title}: ${b.sum.clocked ? `${formatHM(p.active)} active, ${formatHM(p.idle)} idle, ${formatHM(p.away)} away, ${formatHM(p.disconnected)} disconnected, ${formatHM(p.breaks)} break` : "nothing recorded"}`}
          className={`grid h-full min-w-0 grid-rows-[minmax(0,1fr)_1.25rem] rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-primary/10" : ""}`}>
          <span className="flex flex-col-reverse justify-start overflow-hidden rounded-t-sm">{b.sum.clocked ? SEGMENTS.map((s) => p[s.key] > 0 && <span key={s.key} className={`block w-full ${s.cls}`} style={{ height: `${(p[s.key] / top) * 100}%` }} />) : <span className="block h-0.5 w-full bg-muted" />}</span>
          <span className={`truncate text-center text-[10px] ${on ? "font-bold text-primary" : "text-muted-foreground"}`}>{buckets.length > 20 && i % 5 !== 0 && !on ? "" : b.label}</span>
        </button>
      ); })}
    </div>
  );
}

const KIND_STYLE = { idle: "bg-highlight/15 text-highlight", away: "bg-warning/15 text-warning", disconnected: "bg-destructive/10 text-destructive" } as const;
/** Every inactivity session recorded on one day: a timeline, then each record with its start, end, length and the shift it belongs to. */
function DaySessions({ day, scope, staffId, people, canExplain }: { day: string; scope: "mine" | "team"; staffId?: string | null; people: Person[]; canExplain: boolean }) {
  const load = useServerFn(getInactivitySessions), explain = useServerFn(explainInactivity), qc = useQueryClient();
  const q = useQuery({ queryKey: ["inactivity-sessions", scope, staffId ?? null, day, day], queryFn: () => load({ data: { scope, from: day, to: day, ...(staffId ? { staffId } : {}) } }), staleTime: 15_000, retry: false });
  const [open, setOpen] = useState<string | null>(null), [reason, setReason] = useState("");
  const send = useMutation({ mutationFn: (periodId: string) => explain({ data: { periodId, reason } }),
    onSuccess: (res) => { if (res.ok) { toast.success(res.status === "noted" ? "Your note was saved with the record." : "Your explanation was sent to the Owner. The record itself is unchanged."); setOpen(null); setReason(""); void qc.invalidateQueries({ queryKey: ["inactivity-sessions"] }); void qc.invalidateQueries({ queryKey: ["staff-shift-list"] }); } else toast.error(res.error ?? "That could not be saved."); },
    onError: () => toast.error("That could not be saved. Check your connection and try again.") });
  if (q.isPending) return <p role="status" className="mt-3 text-sm text-muted-foreground">Loading that day's records…</p>;
  if (q.isError || q.data.error) return <p role="alert" className="mt-3 text-sm text-destructive">{q.data?.error ?? "That day's records could not be loaded."} <button className="underline" onClick={() => void q.refetch()}>Try again</button></p>;
  const { sessions, shifts, breaks } = q.data, name = new Map([...people, ...q.data.people].map((p) => [p.id, personLabel(p)]));
  const t0 = Math.min(...shifts.map((s) => Date.parse(s.clock_in))), t1 = Math.max(...shifts.map((s) => (s.clock_out ? Date.parse(s.clock_out) : Date.now()))), span = Math.max(1, t1 - t0);
  const pos = (a: string, b: string | null) => ({ left: `${Math.max(0, ((Date.parse(a) - t0) / span) * 100)}%`, width: `${Math.max(0.4, (((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / span) * 100)}%` });
  const staff = [...new Set(shifts.map((s) => s.staff_id))];
  return (
    <div data-testid="day-sessions" className="mt-3 space-y-3 rounded-xl border border-border/60 p-3">
      <p className="text-sm font-bold">{easternDayLabel(day)} · {sessions.length} inactivity session{sessions.length === 1 ? "" : "s"}</p>
      {!shifts.length ? <p className="text-sm text-muted-foreground">No shift was recorded on this day.</p> : <>
        <div className="space-y-1.5" data-testid="day-timeline">{staff.map((id) => (
          <div key={id} className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
            {staff.length > 1 && <span className="truncate text-xs font-semibold">{name.get(id) ?? "Staff member"}</span>}
            <div className={`relative h-5 overflow-hidden rounded bg-muted ${staff.length > 1 ? "" : "sm:col-span-2"}`} role="img" aria-label={`Timeline for ${name.get(id) ?? "this person"}: ${sessions.filter((s) => s.staff_id === id).length} inactivity sessions`}>
              {shifts.filter((s) => s.staff_id === id).map((s) => <span key={s.id} className="absolute inset-y-0 bg-success/70" style={pos(s.clock_in, s.clock_out)} />)}
              {breaks.filter((b) => b.staff_id === id).map((b, i) => <span key={i} className="absolute inset-y-0 bg-muted-foreground/50" style={pos(b.started_at, b.ended_at)} />)}
              {sessions.filter((s) => s.staff_id === id && s.status !== "incomplete").flatMap((s) => s.parts.map((p) => <span key={p.id} title={`${IDLE_LABELS[p.kind]} ${easternTime(p.started_at)}`} className={`absolute inset-y-0 ${p.kind === "idle" ? "bg-highlight" : p.kind === "away" ? "bg-warning" : "bg-destructive/60"}`} style={pos(p.started_at, p.ended_at ?? p.last_confirmed_at)} />))}
            </div>
          </div>
        ))}
          <p className="flex justify-between text-[10px] text-muted-foreground"><span>{easternTime(new Date(t0).toISOString())}</span><span>{easternTime(new Date(t1).toISOString())}</span></p><Legend />
        </div>
        {!sessions.length ? <p className="text-sm text-muted-foreground">{shifts.some((s) => s.monitored) ? "No inactivity was recorded on this day." : "Inactivity was not being collected on this day, so there is nothing to show."}</p> : (
          <div className="relative overflow-x-auto"><table className="w-full min-w-[46rem] text-left text-xs">
            <caption className="sr-only">Inactivity sessions on {easternDayLabel(day)}</caption>
            <thead className="text-muted-foreground"><tr>{[...(staff.length > 1 || scope === "team" ? ["Staff member"] : []), "Type", "Started", "Ended", "Duration", "Activity resumed", "Shift", "Explanation"].map((h) => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
            <tbody>{sessions.map((s) => { const review = s.parts.map((p) => p.review).find(Boolean), target = s.parts[s.parts.length - 1]; return (
              <tr key={s.id} data-testid="session-row" className="border-t border-border align-top">
                {(staff.length > 1 || scope === "team") && <td className="p-2 font-semibold">{name.get(s.staff_id) ?? "Staff member"}</td>}
                <td className="p-2"><span className={`rounded px-1.5 py-0.5 font-bold ${KIND_STYLE[s.kind]}`}>{IDLE_LABELS[s.kind]}</span>{s.away_seconds > 0 && s.idle_seconds > 0 && <span className="mt-1 block text-[10px] text-muted-foreground">idle {formatDuration(s.idle_seconds)}, then away</span>}</td>
                <td className="whitespace-nowrap p-2 tabular-nums">{easternTime(s.started_at)}</td>
                <td className="whitespace-nowrap p-2 tabular-nums">{s.ended_at ? easternTime(s.ended_at) : s.status === "open" ? "In progress" : <strong className="text-warning">Not recorded</strong>}</td>
                <td className="whitespace-nowrap p-2 font-bold tabular-nums">{s.seconds == null ? "—" : formatDuration(s.seconds)}</td>
                <td className="whitespace-nowrap p-2 tabular-nums">{s.resumed_at ? easternTime(s.resumed_at) : s.status === "incomplete" ? "Unknown · not counted" : s.status === "open" ? "—" : "Ended by a break, clock-out or lost connection"}</td>
                <td className="whitespace-nowrap p-2 tabular-nums">{easternTime(s.shift_clock_in)} – {s.shift_clock_out ? easternTime(s.shift_clock_out) : "open"}</td>
                <td className="min-w-[12rem] p-2">{review ? <><span className="font-semibold">{review.status === "accepted" ? "Accepted" : review.status === "declined" ? "Reviewed" : review.status === "noted" ? "Note" : "Waiting for the Owner"}:</span> {review.reason}{review.decision_note ? <span className="block text-muted-foreground">Owner: {review.decision_note}</span> : null}</>
                  : canExplain && s.status !== "open" && target ? (open === s.id ? <div className="space-y-1.5">
                      <label className="block"><span className="sr-only">What were you doing?</span><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="For example: reading the evidence for a dispute" className="w-full rounded-md border border-input bg-background p-2 text-xs" /></label>
                      <div className="flex gap-2"><Button className="min-h-11" disabled={reason.trim().length < 10 || send.isPending} onClick={() => send.mutate(target.id)}>{send.isPending ? "Sending…" : "Send"}</Button><Button variant="outline" className="min-h-11" onClick={() => { setOpen(null); setReason(""); }}>Cancel</Button></div>
                    </div> : <Button variant="outline" className="min-h-11" onClick={() => { setOpen(s.id); setReason(""); }}>Explain or request a correction</Button>) : <span className="text-muted-foreground">—</span>}</td>
              </tr>
            ); })}</tbody>
          </table></div>
        )}
      </>}
    </div>
  );
}

/**
 * The activity and inactivity report for one account (its own, or the Owner looking at a team member) or, with
 * `team`, for the whole team with a comparison of every staff member. Recorded hours are shown untouched beside it.
 */
export function ActivityReport({ scope, staffId, rows, team, viewerId, today, thisMonday, baseFrom, canExplain, onOpen }: {
  scope: "mine" | "team"; /** Team scope only: one person; absent for the whole team. */ staffId?: string | null; rows: DayRow[]; team?: Person[]; viewerId?: string; today: string; thisMonday: string; baseFrom: string; canExplain: boolean; onOpen?: (id: string) => void }) {
  const a = useActivitySetting(), { user } = useAuth(), whole = scope === "team" && !staffId;
  const [period, setPeriod] = useState<ReportPeriod>("week"), [custom, setCustom] = useState({ from: thisMonday, to: today }), [pick, setPick] = useState<string | null>(null), [busy, setBusy] = useState<"csv" | "pdf" | null>(null);
  const life = useLifetimeHours(period === "all" && !whole ? staffId ?? null : null);
  const loadCompany = useServerFn(getCompanyIdleLifetime), loadSessions = useServerFn(getInactivitySessions), loadLive = useServerFn(getTeamLiveStatus);
  const company = useQuery({ queryKey: ["staff-idle-lifetime", user?.id], enabled: period === "all" && whole && !!a.settings, queryFn: () => loadCompany(), staleTime: 30_000, retry: false });
  const live = useQuery({ queryKey: TEAM_LIVE_KEY, queryFn: () => loadLive(), enabled: scope === "team" && !!a.settings && a.isOwner, staleTime: 15_000, retry: false });
  const earliest = period === "all" ? TIME_TRACKING_FIRST_DAY : baseFrom > TIME_TRACKING_FIRST_DAY ? baseFrom : TIME_TRACKING_FIRST_DAY;
  const range = periodRange(period, today, thisMonday, earliest, custom);
  const source = period === "all" && whole ? company.data?.rows ?? [] : rows;
  const l = life.data?.lifetime;
  const sum: DaySum | null = !range ? null : period === "all" && !whole ? (l ? { ...l.total, shifts: l.shifts, ...l.idle } : null) : sumDays(source, range.from, range.to, whole ? undefined : staffId ?? undefined);
  const buckets = useMemo(() => (range && period !== "all" ? reportBuckets(source, range.from, range.to, whole ? undefined : staffId ?? undefined) : []), [source, range?.from, range?.to, period, whole, staffId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPick(null); }, [period, custom.from, custom.to, staffId]);
  const label = !range ? "" : period === "all" ? "Everything recorded since the time clock began" : range.from === range.to ? easternDayLabel(range.from) : `${easternDayLabel(range.from)} to ${easternDayLabel(range.to)}`;
  const lastActivity = scope === "mine" ? a.live?.last_activity ?? null : whole ? (live.data?.rows ?? []).map((r) => r.last_activity).filter((v): v is string => !!v).sort().pop() ?? null : (live.data?.rows ?? []).find((r) => r.staff_id === staffId)?.last_activity ?? null;
  const people = team ?? [];
  const choose = (b: Bucket) => { if (b.isDay) setPick(pick === b.key ? null : b.key); else { setCustom({ from: b.from, to: b.to }); setPeriod("custom"); } };
  const exportIt = async (kind: "csv" | "pdf") => {
    if (!range || !sum || busy) return; setBusy(kind);
    try {
      if (daysBetween(range.from, range.to) > 400) { toast.error("Choose a range of at most 400 days to export."); return; }
      const res = await loadSessions({ data: { scope, from: range.from, to: range.to, ...(staffId ? { staffId } : {}) } });
      if (!res.installed || res.error) { toast.error(res.error ?? "The records could not be loaded for the export."); return; }
      const names = [...new Map([...res.people, ...people].map((p) => [p.id, p])).values()], stamp = `${range.from}_to_${range.to}`;
      if (kind === "csv") {
        const daily = dailyCsvRows(whole ? source : source.filter((r) => !staffId || r.staff_id === staffId), names, range.from, range.to);
        const ok1 = downloadCsvRows(`staff-activity-daily-${stamp}.csv`, daily), ok2 = downloadCsvRows(`staff-inactivity-sessions-${stamp}.csv`, sessionCsvRows(res.sessions, names));
        toast[ok1 || ok2 ? "success" : "message"](ok1 || ok2 ? `Saved ${ok1 && ok2 ? "two files: daily totals and every inactivity session" : ok1 ? "the daily totals (no inactivity session in this period)" : "the inactivity sessions"}.` : "Nothing was recorded in this period, so there is nothing to export.");
      } else {
        const { buildStaffActivityPdf } = await import("@/lib/staffActivityPdf");
        saveBlob(`staff-activity-${stamp}.pdf`, await buildStaffActivityPdf({ title: whole ? "Team activity report" : "Staff activity report", rangeLabel: label, from: range.from, to: range.to, sum, rows: source, people: whole ? people : names.filter((p) => !staffId || p.id === staffId), sessions: res.sessions as SessionRow[], lastActivity, generatedAt: new Date(), complete: !res.truncated }));
        toast.success("Saved the PDF report.");
      }
    } catch { toast.error("The export could not be created. Nothing was changed."); } finally { setBusy(null); }
  };
  const f = sum ? reportFigures(sum) : null;
  const per = whole && range ? people.map((person) => ({ person, sum: sumDays(source, range.from, range.to, person.id) })) : [];
  const topClocked = Math.max(3600, ...per.map((x) => x.sum.clocked));
  return (
    <section aria-label={whole ? "Team activity and inactivity" : "Activity and inactivity"} data-testid={whole ? "team-activity" : "activity-report"} className="pb-panel min-w-0 p-4 sm:p-5">
      {head(Activity, whole ? "Team activity and inactivity" : "Activity and inactivity", a.settings ? <>Idle after {thresholdLabel(a.settings.idle_seconds)} with no interaction in the management area, away after {thresholdLabel(a.settings.away_seconds)} · Eastern Time{whole ? " · only you can see this" : ""}</> : "Shown beside recorded hours, never taken off them",
        a.settings && range && sum ? <div className="flex gap-2"><Button variant="outline" className="min-h-11" disabled={!!busy} onClick={() => void exportIt("csv")}><Download className="h-4 w-4" />{busy === "csv" ? "Preparing…" : "CSV"}</Button><Button variant="outline" className="min-h-11" disabled={!!busy} onClick={() => void exportIt("pdf")}><FileText className="h-4 w-4" />{busy === "pdf" ? "Preparing…" : "PDF"}</Button></div> : undefined)}
      {!a.loaded ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : !a.settings ? offNote : <div className="space-y-3">
        <div role="group" aria-label="Report period" className="flex flex-wrap gap-2">{REPORT_PERIODS.map((p) => <button key={p.key} type="button" className="pb-chip" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>)}</div>
        {period === "custom" && <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(2,minmax(0,12rem))]">
          <label className="text-xs font-semibold">From<Input type="date" value={custom.from} min={earliest} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="mt-1 min-h-11" /></label>
          <label className="text-xs font-semibold">To<Input type="date" value={custom.to} min={custom.from} max={today} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="mt-1 min-h-11" /></label>
        </div>}
        {!range ? <p role="alert" className="text-sm font-semibold text-destructive">{period === "custom" ? "Choose a start date on or before the end date, within the last twelve months." : "Nothing was recorded that far back."}</p>
          : period === "all" && (whole ? company.isPending : life.isPending) ? <p role="status" className="text-sm text-muted-foreground">Loading every recorded shift…</p>
          : !f || !sum ? <p role="alert" className="text-sm text-destructive">This report could not be loaded.</p> : <>
          <p className="text-xs font-semibold text-muted-foreground">{label}{whole ? " · whole team" : ""}</p>
          <dl data-testid="activity-figures" className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3 xl:grid-cols-6">
            {[...FIGURE_ROWS(f), ["Last recorded activity", lastActivity ? easternDateTime(lastActivity) : "—"] as [string, string]].map(([k, v], i) => <div key={k} className="rounded-xl bg-muted/60 p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className={`text-base tabular-nums sm:text-lg ${i === 0 ? "font-black text-primary" : "font-bold"}`}>{v}</dd></div>)}
          </dl>
          {f.monitored === 0 && f.clocked > 0 && <p role="status" className="text-xs text-muted-foreground">Inactivity was not being collected in this period, so those figures show a dash rather than zero.</p>}
          {f.monitored > 0 && f.monitored < f.working && <p role="status" className="text-xs text-muted-foreground">Inactivity figures cover {formatHM(f.monitored)} of the {formatHM(f.working)} recorded. The rest was worked before collection began or added by a correction.</p>}
          {f.flagged > 0 && <p role="status" data-testid="activity-flagged" className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-xs font-semibold"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span>{f.flagged} record{f.flagged === 1 ? "" : "s"} flagged for review: the end was never reported, or the records disagree. Flagged records are not counted in any figure and no end time is filled in for them.</span></p>}
          {period !== "all" && <div className="space-y-2">
            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><p className="text-sm font-bold">{buckets[0]?.isDay ? "Each day" : "Each month"} <span className="font-normal text-muted-foreground">· {buckets[0]?.isDay ? "choose a day to see every session recorded" : "choose a month to see its days"}</span></p><Legend /></div>
            <BreakdownBars buckets={buckets} selected={pick} onSelect={choose} />
            {buckets.every((b) => b.sum.clocked === 0) && <p role="status" className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">No hours were recorded in this period.</p>}
            {pick && <DaySessions day={pick} scope={scope} staffId={staffId ?? null} people={people} canExplain={canExplain} />}
          </div>}
          {whole && <div className="relative overflow-x-auto"><table className="w-full min-w-[60rem] text-left text-xs" data-testid="activity-comparison">
            <caption className="sr-only">Activity and inactivity by staff member</caption>
            <thead className="text-muted-foreground"><tr><th scope="col" className="min-w-[12rem] p-2">Staff member</th><th scope="col" className="min-w-[10rem] p-2">How clocked time was spent</th>{["Clocked in", "Active", "Idle", "Away", "Disconnected", "Breaks", "Sessions", "Longest", "Average"].map((h) => <th key={h} scope="col" className="p-2 text-right">{h}</th>)}<th scope="col" className="sr-only">Open</th></tr></thead>
            <tbody>{per.map(({ person, sum: s }) => { const g = reportFigures(s), p = parts(s), v = (n: number | null) => <td className="whitespace-nowrap p-2 text-right font-semibold tabular-nums">{n == null ? "—" : formatHM(n)}</td>; return (
              <tr key={person.id} data-testid="activity-comparison-row" className="border-t border-border">
                <td className="p-2"><PersonCell person={person} you={person.id === viewerId} /></td>
                <td className="p-2"><span className="flex h-3 overflow-hidden rounded bg-muted" style={{ width: `${Math.max(2, (s.clocked / topClocked) * 100)}%` }} role="img" aria-label={`${formatHM(p.active)} active, ${formatHM(p.idle)} idle, ${formatHM(p.away)} away, ${formatHM(p.disconnected)} disconnected, ${formatHM(p.breaks)} break`}>{s.clocked > 0 && SEGMENTS.map((seg) => p[seg.key] > 0 && <span key={seg.key} className={seg.cls} style={{ width: `${(p[seg.key] / s.clocked) * 100}%` }} />)}</span></td>
                {v(g.clocked)}{v(g.active)}{v(g.idle)}{v(g.away)}{v(g.disconnected)}{v(g.breaks)}<td className="p-2 text-right font-semibold tabular-nums">{g.sessions ?? "—"}</td>{v(g.longest)}{v(g.average)}
                <td className="p-2 text-right">{onOpen && <Button variant="outline" className="min-h-11" onClick={() => onOpen(person.id)}>View</Button>}</td>
              </tr>
            ); })}</tbody>
          </table></div>}
        </>}
        <p className="text-xs text-muted-foreground">{REPORT_SAFEGUARD} Each moment of a shift is counted once: active, idle, away, disconnected or on a break.</p>
      </div>}
    </section>
  );
}

const MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120];
/** Owner only: the idle, away and reminder times, and the explanations staff have sent. */
export function ActivityOwnerControls() {
  const a = useActivitySetting(), { user } = useAuth(), qc = useQueryClient();
  const save = useServerFn(setActivitySettings), loadNotes = useServerFn(getInactivityExplanations), decide = useServerFn(decideInactivityExplanation);
  const current = a.settings ?? DEFAULT_ACTIVITY_SETTINGS;
  const [draft, setDraft] = useState<{ idle: number; away: number; reminder: number } | null>(null), [note, setNote] = useState<Record<string, string>>({});
  const v = draft ?? { idle: current.idle_seconds, away: current.away_seconds, reminder: current.reminder_seconds };
  const problem = v.away <= v.idle ? "The away time must be longer than the idle time." : v.reminder < v.away ? "The reminder must come at or after the away time." : null;
  const changed = v.idle !== current.idle_seconds || v.away !== current.away_seconds || v.reminder !== current.reminder_seconds;
  const saving = useMutation({ mutationFn: () => save({ data: v }), onSuccess: (res) => { if (res.ok) { toast.success("Saved. The new times apply to inactivity that begins from now on; earlier records are unchanged."); setDraft(null); void qc.invalidateQueries({ queryKey: TIME_STATUS_KEY(user?.id) }); } else toast.error(res.error ?? "That could not be saved. Nothing was changed."); }, onError: () => toast.error("That could not be saved. Nothing was changed.") });
  const notes = useQuery({ queryKey: ["inactivity-explanations"], queryFn: () => loadNotes({ data: { status: "all" } }), enabled: !!a.settings && a.isOwner, staleTime: 30_000, retry: false });
  const answer = useMutation({ mutationFn: (x: { id: string; accept: boolean }) => decide({ data: { id: x.id, accept: x.accept, ...(note[x.id]?.trim() ? { note: note[x.id]!.trim() } : {}) } }),
    onSuccess: (res) => { if (res.ok) { toast.success("Recorded. The staff member has been told."); void qc.invalidateQueries({ queryKey: ["inactivity-explanations"] }); void qc.invalidateQueries({ queryKey: ["inactivity-sessions"] }); } else toast.error(res.error ?? "That could not be saved."); }, onError: () => toast.error("That could not be saved.") });
  if (!a.loaded || !a.isOwner || !a.settings) return null;
  const pick = (label: string, key: "idle" | "away" | "reminder", max: number) => (
    <label className="text-xs font-semibold">{label}<select value={v[key]} onChange={(e) => setDraft({ ...v, [key]: Number(e.target.value) })} className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
      {[...new Set([...MINUTES.map((m) => m * 60), v[key]])].filter((s) => s <= max).sort((x, y) => x - y).map((s) => <option key={s} value={s}>{thresholdLabel(s)}</option>)}</select></label>
  );
  const waiting = (notes.data?.rows ?? []).filter((r) => r.status === "pending"), answered = (notes.data?.rows ?? []).filter((r) => r.status !== "pending").slice(0, 20);
  return (
    <section aria-label="Activity settings and explanations" data-testid="activity-owner" className="pb-panel min-w-0 space-y-4 p-4 sm:p-5">
      {head(Settings2, "Activity settings and staff explanations", "Only you can change these or read the explanations")}
      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]" data-testid="activity-settings">
        {pick("Idle after no interaction for", "idle", 3600)}{pick("Away after no interaction for", "away", 7200)}{pick("Send a reminder after", "reminder", 14400)}
        <Button className="min-h-11" disabled={!changed || !!problem || saving.isPending} onClick={() => saving.mutate()}>{saving.isPending ? "Saving…" : "Save"}</Button>
      </div>
      {problem && <p role="alert" className="text-sm font-semibold text-destructive">{problem}</p>}
      <p className="text-xs text-muted-foreground">Every change is kept on record and applies only to inactivity that begins afterwards. The monitoring notice staff read always states the times in force. A reminder is a single notice; it never clocks anyone out or changes their hours.</p>
      <div>
        <h3 className="text-sm font-black">Explanations waiting for you <span className="text-muted-foreground">({waiting.length})</span></h3>
        {notes.isPending ? <p role="status" className="mt-1 text-sm text-muted-foreground">Loading…</p> : notes.isError || notes.data.error ? <p role="alert" className="mt-1 text-sm text-destructive">The explanations could not be loaded.</p> : !waiting.length ? <p className="mt-1 text-sm text-muted-foreground">Nothing waiting.</p> : (
          <ul className="mt-1 divide-y divide-border">{waiting.map((r) => (
            <li key={r.id} data-testid="explanation-row" className="space-y-2 py-3 text-sm">
              <p><span className="font-bold">{personLabel({ id: r.staff_id, username: r.username ?? null, name: r.name ?? null })}</span> · {IDLE_LABELS[r.kind as keyof typeof IDLE_LABELS] ?? r.kind} · {easternDateTime(r.started_at)}{r.ended_at ? ` – ${easternTime(r.ended_at)} (${formatDuration((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 1000)})` : " · end not recorded"}</p>
              <p className="rounded-lg bg-muted p-2">{r.reason}</p>
              <label className="block text-xs font-semibold">Your answer (optional)<Input value={note[r.id] ?? ""} maxLength={1000} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} className="mt-1 min-h-11" /></label>
              <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: true })}>Accept explanation</Button><Button variant="outline" className="min-h-11" disabled={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: false })}>Do not accept</Button></div>
              <p className="text-xs text-muted-foreground">Accepting marks the record as explained. The record itself is kept exactly as recorded either way.</p>
            </li>
          ))}</ul>
        )}
        {!!answered.length && <details className="mt-2"><summary className="min-h-11 cursor-pointer text-sm font-bold leading-[2.75rem]">Earlier explanations ({answered.length})</summary><ul className="divide-y divide-border text-xs">{answered.map((r) => <li key={r.id} className="py-2"><span className="font-semibold">{personLabel({ id: r.staff_id, username: r.username ?? null, name: r.name ?? null })}</span> · {easternDateTime(r.started_at)} · {r.status === "accepted" ? "Accepted" : r.status === "declined" ? "Not accepted" : "Note"}: {r.reason}{r.decision_note ? ` — ${r.decision_note}` : ""}</li>)}</ul></details>}
      </div>
    </section>
  );
}
export type { LiveState };
