// Staff timesheets: how recorded shifts become the hours shown on screen. Clocked time and breaks come
// only from the clock. Detected interaction is shown beside them and is never subtracted from anything.
import { easternDate, easternMidnight, shiftCalendarDay } from "./easternReporting";

/** The newest notice this code can show. Which one is shown and acknowledged is always the version the database reports. */
export const TIMESHEET_POLICY_VERSION = 2;
/** Shown to every staff member, who must acknowledge it before the first clock-in. */
export const MONITORING_NOTICE = {
  recorded: [
    "When you clock in, clock out, and start or end a break. These times make up your hours.",
    "For each minute you are clocked in with the staff area open: whether your browser reported any click, tap or typing in the staff area during that minute. Only yes or no.",
    "The staff actions you take, which the server already keeps in the admin action history (for example resolving a report).",
    "Any correction you ask for, who decided it and when. The times first recorded are always kept beside the corrected ones.",
  ],
  never: [
    "What you type, which keys you press, or the contents of forms, messages or passwords.",
    "Payment details or other sensitive personal content.",
    "Screenshots, your camera or your microphone.",
    "Other websites, apps or browser tabs.",
    "Anything at all while you are on a break or after you clock out.",
  ],
  access: [
    "You see your own timesheet. No other staff member, Admin, Moderator or Support account can see it.",
    "The Owner sees every staff member's timesheet, and keeps time under the same rules.",
    "The Owner cannot approve their own corrections. An Admin the Owner appoints as independent reviewer decides those, and sees only the Owner's correction requests, never anyone's timesheet.",
  ],
  meaning: "The yes-or-no interaction signal is sent by your own browser. It is not verified, it is not proof that work was or was not done, and it never adds to or reduces your hours: your hours are clocked time minus breaks. When the staff area is in the background, your phone is asleep or the connection drops, nothing is reported for that time and it is not counted as inactivity.",
} as const;

export type ShiftBreak = { started_at: string; ended_at: string | null };
export type Shift = {
  id: string; staff_id: string; staff_role: string; clock_in: string; clock_out: string | null;
  recorded_clock_in: string; recorded_clock_out: string | null; corrected: boolean; from_correction: boolean;
  breaks: ShiftBreak[]; interaction_minutes: number; no_interaction_minutes: number; pending_correction: boolean; username?: string | null; name?: string | null; avatar_url?: string | null;
  /** Staff actions the server wrote to the admin action history during the shift. Absent until the reviewer step is in the database. */
  recorded_actions?: number;
  /** False for a shift that began before idle collection existed or was added by a correction. Absent until idle tracking is in the database. */
  idle_monitored?: boolean;
  idle_periods?: IdlePeriod[];
};
/**
 * One recorded stretch with no interaction in the staff area ("idle") or with the staff area in the background
 * ("away", unverified). An incomplete period never has an end: its page stopped reporting, so it is flagged and not counted.
 */
export type IdlePeriod = { id: string; kind: "idle" | "away"; started_at: string; ended_at: string | null; last_confirmed_at: string; status: "open" | "complete" | "incomplete"; end_reason: string | null; flag_reason: string | null; threshold_seconds?: number };
/** Seconds. `monitored` is the recorded shift time (clocked minus breaks) of shifts idle tracking covered; `flagged` counts periods needing review. */
export type IdleSum = { idle: number; away: number; monitored: number; flagged: number };
export type Correction = { id: string; shift_id: string | null; staff_id: string; original_clock_in: string | null; original_clock_out: string | null; requested_clock_in: string; requested_clock_out: string; reason: string; status: "pending" | "approved" | "rejected"; decided_at: string | null; decision_note: string | null; created_at: string; username?: string | null; name?: string | null; avatar_url?: string | null;
  /** Owner view only: who decided it. A person's own list never carries this; there the rule names the decider. */
  decided_by?: string | null; decider_username?: string | null };
export type TimeStatus = { installed: false } | { installed: true; is_staff: boolean; role?: string; is_owner?: boolean; acknowledged?: boolean; policy_version?: number; /** Present only once idle tracking is in the database. */ idle_threshold_seconds?: number; shift?: { id: string; clock_in: string; break_started_at: string | null } | null; now?: string; is_reviewer?: boolean; has_reviewer?: boolean | null }
export type Reviewer = { id: string; staff_id: string; appointed_at: string; ended_at: string | null; active: boolean; username?: string | null; name?: string | null; avatar_url?: string | null };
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

/**
 * Idle and away time of a shift inside [from, to), kept apart from each other and from the recorded hours, which this
 * never changes. Only completed periods (and the confirmed part of one in progress) are counted; a period with no
 * recorded end is flagged instead. A stretch is counted once even if two records overlap, never inside a break, and
 * idle can never exceed the recorded shift time; any such disagreement in the records is flagged, not guessed at.
 */
export function shiftIdle(shift: Shift, now: number, from = -Infinity, to = Infinity): IdleSum {
  if (!shift.idle_monitored || !shift.idle_periods) return { idle: 0, away: 0, monitored: 0, flagged: 0 };
  const start = ms(shift.clock_in), end = shift.clock_out ? ms(shift.clock_out) : Math.max(now, start);
  const monitored = Math.max(0, shiftTotals(shift, now, from, to).working);
  const breaks = shift.breaks.map((b) => [Math.max(ms(b.started_at), start), Math.min(b.ended_at ? ms(b.ended_at) : now, end)] as const).filter(([a, b]) => b > a);
  const within = (t: number) => t >= from && t < to;
  let idle = 0, away = 0, flagged = 0, cursor = -Infinity;
  for (const p of [...shift.idle_periods].sort((a, b) => ms(a.started_at) - ms(b.started_at))) {
    const p0 = ms(p.started_at);
    if (p.status === "incomplete") { if (within(p0)) flagged += 1; continue; }
    const rawEnd = ms(p.ended_at ?? p.last_confirmed_at);
    let a = Math.max(p0, start), problem = !(rawEnd >= p0) || p0 < start || rawEnd > end;
    const b = Math.min(rawEnd, end);
    if (a < cursor) { problem = true; a = cursor; }
    if (b > a) {
      cursor = b;
      let span = overlap(a, b, from, to);
      for (const [b0, b1] of breaks) { const inside = overlap(Math.max(a, b0), Math.min(b, b1), from, to); if (Math.min(b, b1) > Math.max(a, b0)) problem = true; span -= inside; }
      // A conflicting interval has no trustworthy duration: flag it rather than manufacture a clipped duration.
      if (!problem) { if (p.kind === "idle") idle += Math.max(0, span); else away += Math.max(0, span); }
    }
    if (problem && within(p0)) flagged += 1;
  }
  let idleSeconds = Math.round(idle / 1000);
  if (idleSeconds > monitored + 1) flagged += 1;
  idleSeconds = Math.min(idleSeconds, monitored);
  return { idle: idleSeconds, away: Math.round(away / 1000), monitored, flagged };
}
/** Calculated active time: recorded shift time minus confirmed idle time, never below zero. Away time is not part of it. */
export const activeSeconds = (s: { idle: number; monitored: number }) => Math.max(0, s.monitored - s.idle);
/** Idle as a share of recorded shift time, or null where nothing was monitored. */
export const idlePercent = (s: { idle: number; monitored: number }) => s.monitored > 0 ? Math.min(100, Math.round((s.idle / s.monitored) * 1000) / 10) : null;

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
export const ACTIVITY_LABELS = { interaction: "Interaction reported", noInteraction: "No interaction reported", unreported: "Nothing reported (background, asleep or offline)" } as const;
/** Shown wherever the minute counts appear, so they are never read as hours worked. */
export const ACTIVITY_DISCLAIMER = "Interaction minutes are reported by the staff member's own browser. They are not verified and not proof of work, and they never change the hours.";
/** One line for a shift: the unverified browser signal, clearly labelled, then what the server itself recorded. */
export function activityLine(shift: Shift, now: number): string {
  const a = activitySummary(shift, now);
  const server = shift.recorded_actions == null ? "" : ` Server-recorded staff actions: ${shift.recorded_actions}.`;
  return `Browser-reported, not verified: ${ACTIVITY_LABELS.interaction.toLowerCase()} ${a.interaction} min · ${ACTIVITY_LABELS.noInteraction.toLowerCase()} ${a.noInteraction} min · ${ACTIVITY_LABELS.unreported.toLowerCase()} ${a.unreported} min.${server}`;
}
/** Totals for an inclusive range of Eastern calendar days; shifts crossing the edges count only the part inside. */
export function rangeTotals(shifts: Shift[], fromDay: string, toDay: string, now: number): Totals {
  const from = ms(easternMidnight(fromDay)), to = ms(easternMidnight(shiftCalendarDay(toDay, 1)));
  return shifts.reduce<Totals>((t, s) => { const x = shiftTotals(s, now, from, to); return { clocked: t.clocked + x.clocked, breaks: t.breaks + x.breaks, working: t.working + x.working }; }, { clocked: 0, breaks: 0, working: 0 });
}
export const dayRange = (fromDay: string, toDay: string) => ({ from: easternMidnight(fromDay), to: easternMidnight(shiftCalendarDay(toDay, 1)) });
/** Who decides a correction: never the person who asked. The Owner's own requests go to the independent reviewer. */
export const correctionDecider = (requesterIsOwner: boolean) => requesterIsOwner ? "the independent reviewer" : "the Owner";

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

/**
 * The two accounts created on December 6, 2026 only to check the time clock, since removed. Their records are
 * permanent and stay in the database; they are labelled as test records and never enter an employee or company total.
 */
const TEST_RECORD_ACCOUNTS: ReadonlySet<string> = new Set(["6b844d7a-7b5d-46ec-931d-5dd0b46b843e", "5a83549c-d5e2-48b1-985c-a1d22e7608cb"]);
export const isTestRecord = (staffId: string) => TEST_RECORD_ACCOUNTS.has(staffId);
export const TEST_RECORD_NOTE = "Created while checking the time clock before launch. Not an employee's working time, and not counted in any total.";
/** Separates employee shifts from the kept test records, so totals are built from employee shifts only. */
export function splitTestShifts<T extends { staff_id: string }>(shifts: T[]): { real: T[]; test: T[] } {
  return { real: shifts.filter((s) => !isTestRecord(s.staff_id)), test: shifts.filter((s) => isTestRecord(s.staff_id)) };
}

/** A staff account as shown on timesheets: always the signed-in account's id, with its current name, picture and role. */
export type Person = { id: string; username: string | null; name: string | null; avatar_url: string | null; role: string | null };
/** Recorded hours of one person on one Eastern calendar day, in seconds. `shifts` counts shifts that started that day. */
export type DayRow = { day: string; staff_id: string; clocked: number; breaks: number; working: number; shifts: number } & IdleSum;
export type DaySum = Totals & { shifts: number } & IdleSum;
export const STAFF_ROLES = ["owner", "admin", "moderator", "support"] as const;

/** Splits shifts into one row per person and Eastern day inside [fromDay, toDay]. A shift past midnight is divided between both days. */
export function dailyRows(shifts: Shift[], fromDay: string, toDay: string, now: number): DayRow[] {
  const midnights = new Map<string, number>();
  const start = (day: string) => { let v = midnights.get(day); if (v == null) { v = ms(easternMidnight(day)); midnights.set(day, v); } return v; };
  const rows = new Map<string, DayRow>();
  for (const s of shifts) {
    const first = easternDate(new Date(s.clock_in)), last = easternDate(new Date(s.clock_out ? ms(s.clock_out) : Math.max(now, ms(s.clock_in))));
    for (let day = first < fromDay ? fromDay : first, i = 0; day <= last && day <= toDay && i < 3; day = shiftCalendarDay(day, 1), i++) {
      const t = shiftTotals(s, now, start(day), start(shiftCalendarDay(day, 1)));
      const key = `${s.staff_id}|${day}`, row = rows.get(key) ?? { day, staff_id: s.staff_id, clocked: 0, breaks: 0, working: 0, shifts: 0, idle: 0, away: 0, monitored: 0, flagged: 0 };
      const i = shiftIdle(s, now, start(day), start(shiftCalendarDay(day, 1)));
      row.idle += i.idle; row.away += i.away; row.monitored += i.monitored; row.flagged += i.flagged;
      row.clocked += t.clocked; row.breaks += t.breaks; row.working += t.working; if (day === first) row.shifts += 1;
      if (row.clocked > 0 || row.shifts > 0) rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day));
}
/** Adds up day rows for an inclusive range of days, for one person or (no id) everyone in the rows. */
export function sumDays(rows: DayRow[], fromDay: string, toDay: string, staffId?: string): DaySum {
  const sum: DaySum = { clocked: 0, breaks: 0, working: 0, shifts: 0, idle: 0, away: 0, monitored: 0, flagged: 0 };
  for (const r of rows) if (r.day >= fromDay && r.day <= toDay && (!staffId || r.staff_id === staffId)) { sum.clocked += r.clocked; sum.breaks += r.breaks; sum.working += r.working; sum.shifts += r.shifts; sum.idle += r.idle; sum.away += r.away; sum.monitored += r.monitored; sum.flagged += r.flagged; }
  return sum;
}
/** "2026-12" plus n months. */
export function shiftMonth(month: string, n: number): string {
  const d = new Date(`${month}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7);
}
export const monthFirstDay = (month: string) => `${month}-01`;
export const monthLastDay = (month: string) => shiftCalendarDay(monthFirstDay(shiftMonth(month, 1)), -1);
export const monthLabel = (month: string, long = false) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: long ? "long" : "short", ...(long ? { year: "numeric" as const } : {}) });
/** The Monday-to-Sunday weeks that touch a month, each cut to the days inside the month. */
export function monthWeeks(month: string): { from: string; to: string }[] {
  const first = monthFirstDay(month), last = monthLastDay(month), weeks: { from: string; to: string }[] = [];
  for (let monday = easternWeekStart(new Date(`${first}T17:00:00Z`)); monday <= last; monday = shiftCalendarDay(monday, 7)) {
    const sunday = shiftCalendarDay(monday, 6); weeks.push({ from: monday < first ? first : monday, to: sunday > last ? last : sunday });
  }
  return weeks;
}
/** "6h 20m": the compact figure used on dashboard cards and charts. */
export function formatHM(seconds: number): string {
  const m = Math.max(0, Math.round(seconds / 60));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
/** How much longer or shorter a correction would make the shift, or the whole length for a shift that was never clocked. */
export function correctionDelta(c: Pick<Correction, "original_clock_in" | "original_clock_out" | "requested_clock_in" | "requested_clock_out">): string {
  const asked = ms(c.requested_clock_out) - ms(c.requested_clock_in);
  if (!c.original_clock_in || !c.original_clock_out) return formatHM(asked / 1000);
  const diff = asked - (ms(c.original_clock_out) - ms(c.original_clock_in));
  return `${diff < 0 ? "−" : "+"}${formatHM(Math.abs(diff) / 1000)}`;
}
/** The name shown for an account: its display name, else its @username, else a short reference for a removed account. Never a full account id. */
export const personLabel = (p: { username?: string | null; name?: string | null; id: string }) => isTestRecord(p.id) ? `Test record ${p.id.slice(0, 4)}` : p.name?.trim() || (p.username ? `@${p.username}` : `Former staff ${p.id.slice(0, 4)}`);
export const personHandle = (p: { username?: string | null; id: string }) => isTestRecord(p.id) ? "Verification test · not an employee" : p.username ? `@${p.username}` : `Removed account · ref ${p.id.slice(0, 4)}`;

/**
 * The first Eastern day any clock record can exist on: the time clock was added to the database in December 2026,
 * so no shift, before or after a role change, predates it. Lifetime reports read from here to today.
 */
export const TIME_TRACKING_FIRST_DAY = "2026-12-01";
export type RoleAssignment = { role: string; assigned_at: string };
export type Lifetime = {
  total: Totals; shifts: number; earliest: string | null;
  /** Idle and away time since idle tracking began; never taken off `total`. */
  idle: IdleSum;
  /** Hours grouped by the role the person held when they clocked in (kept on every shift). */
  byRole: { role: string; working: number; shifts: number }[];
  /** Hours worked since the person's highest current staff role was assigned. */
  sinceRole: { role: string; assigned_at: string; working: number } | null;
};
/** Lifetime figures from recorded shifts only. Nothing is estimated: no shifts means zero hours and no earliest record. */
export function lifetimeSummary(shifts: Shift[], assignments: RoleAssignment[], now: number): Lifetime {
  const total: Totals = { clocked: 0, breaks: 0, working: 0 }, byRole = new Map<string, { role: string; working: number; shifts: number }>();
  let earliest: string | null = null;
  const idle: IdleSum = { idle: 0, away: 0, monitored: 0, flagged: 0 };
  for (const s of shifts) {
    const t = shiftTotals(s, now), i = shiftIdle(s, now);
    idle.idle += i.idle; idle.away += i.away; idle.monitored += i.monitored; idle.flagged += i.flagged;
    total.clocked += t.clocked; total.breaks += t.breaks; total.working += t.working;
    const r = byRole.get(s.staff_role) ?? { role: s.staff_role, working: 0, shifts: 0 };
    r.working += t.working; r.shifts += 1; byRole.set(s.staff_role, r);
    if (!earliest || ms(s.clock_in) < ms(earliest)) earliest = s.clock_in;
  }
  const rank = (role: string) => { const i = STAFF_ROLES.indexOf(role as typeof STAFF_ROLES[number]); return i < 0 ? STAFF_ROLES.length : i; };
  const top = [...assignments].filter((a) => rank(a.role) < STAFF_ROLES.length).sort((a, b) => rank(a.role) - rank(b.role) || ms(a.assigned_at) - ms(b.assigned_at))[0];
  const sinceRole = top ? { role: top.role, assigned_at: top.assigned_at, working: shifts.reduce((sum, s) => sum + shiftTotals(s, now, ms(top.assigned_at)).working, 0) } : null;
  return { total, shifts: shifts.length, earliest, idle, byRole: [...byRole.values()].sort((a, b) => rank(a.role) - rank(b.role)), sinceRole };
}

// ---------- Shifts that need a look ----------
/** Hours after which a running shift gets a gentle reminder, counts as unusually long, and very likely had its clock-out forgotten. */
export const SHIFT_REMINDER_HOURS = 8, LONG_SHIFT_HOURS = 12, FORGOTTEN_SHIFT_HOURS = 16;
export type ShiftFlag = "reminder" | "long" | "forgotten";
/**
 * Flags a shift for attention without changing it: recorded times are never altered or invented here. A running
 * shift is reminded at 8 hours, marked unusually long at 12 and "clock-out probably forgotten" at 16; a finished
 * shift of 12 hours or more is marked unusually long. Fixing one always goes through a correction request with a
 * written reason, decided by someone else.
 */
export function shiftFlag(shift: Pick<Shift, "clock_in" | "clock_out">, now: number): ShiftFlag | null {
  const hours = ((shift.clock_out ? ms(shift.clock_out) : now) - ms(shift.clock_in)) / 3_600_000;
  if (!shift.clock_out) return hours >= FORGOTTEN_SHIFT_HOURS ? "forgotten" : hours >= LONG_SHIFT_HOURS ? "long" : hours >= SHIFT_REMINDER_HOURS ? "reminder" : null;
  return hours >= LONG_SHIFT_HOURS ? "long" : null;
}
export const SHIFT_FLAG_TEXT: Record<ShiftFlag, string> = {
  reminder: "Still clocked in after 8 hours",
  long: "Unusually long shift",
  forgotten: "Clock-out probably forgotten",
};
/** The shifts worth checking (unusually long or probably forgotten), longest first. Reminders are not listed. */
export function shiftsToCheck<T extends Pick<Shift, "clock_in" | "clock_out" | "id">>(shifts: readonly T[], now: number): { shift: T; flag: Exclude<ShiftFlag, "reminder">; seconds: number }[] {
  return shifts.flatMap((shift) => {
    const flag = shiftFlag(shift, now);
    return flag && flag !== "reminder" ? [{ shift, flag, seconds: Math.round(((shift.clock_out ? ms(shift.clock_out) : now) - ms(shift.clock_in)) / 1000) }] : [];
  }).sort((a, b) => b.seconds - a.seconds);
}
