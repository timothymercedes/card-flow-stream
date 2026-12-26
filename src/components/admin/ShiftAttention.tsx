import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlarmClock, TriangleAlert } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { getOwnerTimesheets, getTimesheetStatus } from "@/lib/staffTimesheet.functions";
import { SHIFT_FLAG_TEXT, dayRange, easternDateTime, formatHM, isTestRecord, personLabel, shiftFlag, shiftsToCheck, type Shift } from "@/lib/staffTimesheet";
import { easternDate, shiftCalendarDay } from "@/lib/easternReporting";

/**
 * A reminder on every staff page while the signed-in staff member's own shift has been running a long time.
 * It never clocks anyone out and never changes a recorded time: it only points to the timesheet.
 */
export function OpenShiftReminder() {
  const { user } = useAuth();
  const status = useServerFn(getTimesheetStatus);
  const q = useQuery({ queryKey: ["my-open-shift", user?.id], enabled: !!user, queryFn: () => status(), staleTime: 5 * 60_000, refetchInterval: 10 * 60_000, retry: false });
  const [now, setNow] = useState(() => Date.now());
  const [more, setMore] = useState(false);
  useEffect(() => { try { setMore(sessionStorage.getItem("pb.shift-reminder.open") === "1"); } catch { /* private browsing */ } }, []);
  const toggleMore = () => setMore((v) => { try { sessionStorage.setItem("pb.shift-reminder.open", v ? "0" : "1"); } catch { /* private browsing */ } return !v; });
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const shift = q.data?.installed ? q.data.shift : null;
  const flag = shift ? shiftFlag({ clock_in: shift.clock_in, clock_out: null }, now) : null;
  if (!shift || !flag) return null;
  const length = formatHM(Math.round((now - Date.parse(shift.clock_in)) / 1000));
  const headline = flag === "forgotten" ? "Did you forget to clock out?" : flag === "long" ? "Your shift is unusually long." : "You are still clocked in.";
  // One compact line; the explanation opens on request and the choice is kept for the visit.
  return (
    <div role="status" data-testid="open-shift-reminder" className={`border-b px-4 text-sm lg:px-8 ${flag === "reminder" ? "border-border bg-primary/10" : "border-warning/40 bg-warning/15"}`}>
      <div className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <AlarmClock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 truncate"><strong>{headline}</strong> <span className="text-muted-foreground">{length}</span></p>
        <span className="flex shrink-0 items-center gap-1">
          <Link to="/admin/timesheet" className="inline-flex min-h-9 items-center rounded-lg px-2 font-semibold text-primary underline">My timesheet</Link>
          <button type="button" aria-expanded={more} aria-controls="open-shift-details" onClick={toggleMore} className="inline-flex min-h-9 items-center rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:text-foreground">{more ? "Hide" : "Details"}</button>
        </span>
      </div>
      {more && <p id="open-shift-details" className="pb-3 text-muted-foreground">You have been clocked in since {easternDateTime(shift.clock_in)} ET ({length}). {flag === "reminder" ? "Clock out when you finish." : "If you already stopped working, clock out now and then ask for a correction with the time you really stopped. Nothing is changed automatically."}</p>}
    </div>
  );
}

const who = (s: Shift) => personLabel({ id: s.staff_id, username: s.username ?? null, name: s.name ?? null });

/** Unusually long shifts and probable forgotten clock-outs, shown as recorded. Corrections are the only way to change one. */
export function ShiftAttentionList({ shifts, now, showPerson, mine }: { shifts: readonly Shift[]; now: number; showPerson: boolean; mine?: boolean }) {
  const list = shiftsToCheck(shifts, now);
  if (!list.length) return null;
  return (
    <section data-testid="shifts-to-check" className="pb-panel space-y-2 border-warning/40 p-4 sm:p-5" aria-label="Shifts to check">
      <h2 className="flex items-center gap-2 text-base font-black sm:text-lg"><TriangleAlert className="h-5 w-5 text-warning" aria-hidden="true" />Shifts to check ({list.length})</h2>
      <p className="text-sm text-muted-foreground">These shifts are 12 hours or longer, or are still running after 16 hours. Their hours are counted exactly as recorded until a correction with a written reason is approved; no clock-out is ever filled in automatically.</p>
      <ul className="divide-y divide-border text-sm">
        {list.map(({ shift, flag, seconds }) => (
          <li key={shift.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
            <span className="min-w-0">
              {showPerson && <span className="block truncate font-bold">{who(shift)}{isTestRecord(shift.staff_id) ? "" : ` · ${shift.staff_role}`}</span>}
              <span className="block text-muted-foreground">{easternDateTime(shift.clock_in)} ET to {shift.clock_out ? `${easternDateTime(shift.clock_out)} ET` : "still clocked in"}{shift.pending_correction ? " · correction waiting" : shift.corrected ? " · already corrected" : ""}</span>
            </span>
            <span className="shrink-0 text-right"><span className="block font-bold tabular-nums">{formatHM(seconds)}</span><span className="block text-xs font-semibold text-warning">{SHIFT_FLAG_TEXT[flag]}</span></span>
          </li>
        ))}
      </ul>
      {mine && <p className="text-sm">To fix one of yours: clock out if it is still running, then press “Correct” on that shift below and give the time you really stopped.</p>}
    </section>
  );
}

/** Owner only: every staff member's shifts to check over the last 35 days. The server refuses anyone else. */
export function TeamShiftsToCheck({ now }: { now: number }) {
  const { user } = useAuth();
  const load = useServerFn(getOwnerTimesheets);
  const today = easternDate(new Date(now));
  const q = useQuery({ queryKey: ["owner-timesheets", user?.id, "to-check", today], enabled: !!user, queryFn: () => load({ data: dayRange(shiftCalendarDay(today, -34), today) }), staleTime: 60_000, retry: false });
  if (q.isPending) return <p role="status" className="px-4 text-sm text-muted-foreground">Checking timesheet exceptions…</p>;
  if (q.isError || q.data?.error) return <p role="alert" className="px-4 text-sm text-destructive">Timesheet exceptions could not be checked. <button type="button" className="min-h-11 underline" onClick={() => { void q.refetch(); }}>Try again</button></p>;
  if (!q.data?.installed) return <p role="status" className="px-4 text-sm text-muted-foreground">Timesheet exception tracking is unavailable.</p>;
  return <ShiftAttentionList shifts={q.data.shifts.filter(s => !isTestRecord(s.staff_id))} now={now} showPerson />;
}
