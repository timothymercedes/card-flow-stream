// Staff timesheets: how recorded shifts become the hours shown on screen. Clocked time and breaks come
// only from the clock. Detected interaction is shown beside them and is never subtracted from anything.
import { easternDate, easternMidnight, shiftCalendarDay } from "./easternReporting";

export const TIMESHEET_POLICY_VERSION = 1;
/** Shown to every staff member, who must acknowledge it before the first clock-in. */
export const MONITORING_NOTICE = {
  recorded: [
    "When you clock in, clock out, and start or end a break.",
    "For each minute you are clocked in with the staff area open: whether anything was clicked, tapped or typed in the staff area during that minute. Only yes or no.",
    "The staff actions you take, which the admin action history already keeps (for example resolving a report).",
  ],
  never: [
    "What you type, which keys you press, or the contents of forms, messages or passwords.",
    "Screenshots, your camera or your microphone.",
    "Other websites, apps or browser tabs.",
    "Anything at all while you are on a break or after you clock out.",
  ],
  meaning: "A minute without interaction is shown as \"No interaction detected\". It is information for the Owner, not a judgment, and it never reduces your clocked hours. When the staff area is in the background, your phone is asleep or the connection drops, nothing is reported for that time and it is not counted as inactivity.",
} as const;

export type ShiftBreak = { started_at: string; ended_at: string | null };
export type Shift = {
  id: string; staff_id: string; staff_role: string; clock_in: string; clock_out: string | null;
  recorded_clock_in: string; recorded_clock_out: string | null; corrected: boolean; from_correction: boolean;
  breaks: ShiftBreak[]; interaction_minutes: number; no_interaction_minutes: number; pending_correction: boolean; username?: string | null;
};
export type Correction = { id: string; shift_id: string | null; staff_id: string; original_clock_in: string | null; original_clock_out: string | null; requested_clock_in: string; requested_clock_out: string; reason: string; status: "pending" | "approved" | "rejected"; decided_at: string | null; decision_note: string | null; created_at: string; username?: string | null };
export type TimeStatus = { installed: false } | { installed: true; is_staff: boolean; role?: string; is_owner?: boolean; acknowledged?: boolean; policy_version?: number; shift?: { id: string; clock_in: string; break_started_at: string | null } | null; now?: string };
export type Totals = { clocked: number; breaks: number; working: number };

const ms = (iso: string) => new Date(iso).getTime();
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Seconds of a shift that fall inside [from, to): clocked, on break, and clocked minus breaks. */
export function shiftTotals(shift: Shift, now: number, from = -Infinity, to = Infinity): Totals {
  const start = ms(shift.clock_in), end = shift.clock_out ? ms(shift.clock_out) : Math.max(now, start);
  const clocked = overlap(start, end, from, to);
  // A break counts only where it lies inside the shift as it now stands (a correction may have moved its edges).
  const breaks = shift.breaks.reduce((sum, b) => { const b0 = Math.max(ms(b.started_at), start), b1 = Math.min(b.ended_at ? ms(b.ended_at) : now, end); return sum + (b1 > b0 ? overlap(b0, b1, from, to) : 0); }, 0);
  return { clocked: Math.round(clocked / 1000), breaks: Math.round(breaks / 1000), working: Math.round((clocked - breaks) / 1000) };
}

/** Monday of the Eastern Time week containing `date`, as YYYY-MM-DD. */
export function easternWeekStart(date: Date): string {
  const day = easternDate(date), weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return shiftCalendarDay(day, -((weekday + 6) % 7));
}
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => shiftCalendarDay(monday, i));
export const weekRange = (monday: string) => ({ from: easternMidnight(monday), to: easternMidnight(shiftCalendarDay(monday, 7)) });

/** A Monday-to-Sunday Eastern week. A shift that crosses midnight is split between the two days, so nothing is lost or counted twice. */
export function weekTotals(shifts: Shift[], monday: string, now: number): { days: { day: string; totals: Totals }[]; week: Totals } {
  const days = weekDays(monday).map((day) => {
    const from = ms(easternMidnight(day)), to = ms(easternMidnight(shiftCalendarDay(day, 1)));
    const totals = shifts.reduce<Totals>((t, s) => { const x = shiftTotals(s, now, from, to); return { clocked: t.clocked + x.clocked, breaks: t.breaks + x.breaks, working: t.working + x.working }; }, { clocked: 0, breaks: 0, working: 0 });
    return { day, totals };
  });
  const week = days.reduce<Totals>((t, d) => ({ clocked: t.clocked + d.totals.clocked, breaks: t.breaks + d.totals.breaks, working: t.working + d.totals.working }), { clocked: 0, breaks: 0, working: 0 });
  return { days, week };
}

/** The three informational counts for a shift. `unreported` is time with the staff area in the background, asleep or offline. */
export function activitySummary(shift: Shift, now: number) {
  const workingMinutes = Math.round(shiftTotals(shift, now).working / 60);
  return { interaction: shift.interaction_minutes, noInteraction: shift.no_interaction_minutes, unreported: Math.max(0, workingMinutes - shift.interaction_minutes - shift.no_interaction_minutes) };
}
export const ACTIVITY_LABELS = { interaction: "Interaction detected", noInteraction: "No interaction detected", unreported: "Staff area in background, asleep or offline" } as const;

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}
const ET = { timeZone: "America/New_York" } as const;
export const easternTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { ...ET, hour: "numeric", minute: "2-digit" });
export const easternDayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
export const easternDateTime = (iso: string) => new Date(iso).toLocaleString("en-US", { ...ET, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "2026-12-07" + "09:30" in Eastern Time -> the instant, for correction requests. */
export function easternInstant(day: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [h, m] = time.split(":").map(Number) as [number, number];
  const midnight = ms(easternMidnight(day));
  // Walk from midnight so the clock change days (23 or 25 hours long) land on the wall-clock time asked for.
  let guess = midnight + (h * 60 + m) * 60_000;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-US", { ...ET, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess));
    const got = Number(parts.find((p) => p.type === "hour")?.value) * 60 + Number(parts.find((p) => p.type === "minute")?.value);
    guess += (h * 60 + m - got) * 60_000;
  }
  return new Date(guess).toISOString();
}
export function correctionProblem(input: { start: string | null; end: string | null; reason: string }, now: number): string | null {
  if (!input.start || !input.end) return "Enter the day, start time and end time.";
  if (ms(input.end) <= ms(input.start)) return "The end must be after the start.";
  if (ms(input.end) > now + 60_000) return "A correction cannot be in the future.";
  if (ms(input.end) - ms(input.start) > 24 * 3600_000) return "A shift cannot be longer than 24 hours.";
  if (input.reason.trim().length < 10) return "Explain the correction in a sentence.";
  return null;
}
