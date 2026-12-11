// Activity and inactivity reports for staff timesheets: the periods the Owner can choose, the figures shown for each,
// and the rows that go into the CSV and PDF exports. Everything is read from recorded day rows and sessions; nothing
// here changes recorded hours.
import { shiftCalendarDay } from "./easternReporting";
import { activeSeconds, averageInactivity, formatHM, inactiveSeconds, monthFirstDay, monthLastDay, personLabel, sumDays, type DayRow, type DaySum, type InactivitySession, type Person } from "./staffTimesheet";

export type ReportPeriod = "today" | "yesterday" | "week" | "month" | "quarter" | "year" | "custom" | "all";
export const REPORT_PERIODS: { key: ReportPeriod; label: string }[] = [{ key: "today", label: "Today" }, { key: "yesterday", label: "Yesterday" }, { key: "week", label: "This week" }, { key: "month", label: "This month" },
  { key: "quarter", label: "This quarter" }, { key: "year", label: "This year" }, { key: "custom", label: "Custom dates" }, { key: "all", label: "All time" }];
export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
/** First day of the calendar quarter containing `day`. */
export const quarterStart = (day: string) => `${day.slice(0, 4)}-${String(Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
/** The inclusive day range of a period, never before `earliest` or after today; null for an invalid custom range. */
export function periodRange(period: ReportPeriod, today: string, thisMonday: string, earliest: string, custom: { from: string; to: string }): { from: string; to: string } | null {
  const clamp = (from: string, to: string) => ({ from: from < earliest ? earliest : from, to: to > today ? today : to });
  switch (period) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = shiftCalendarDay(today, -1); return y < earliest ? null : { from: y, to: y }; }
    case "week": return clamp(thisMonday, today);
    case "month": return clamp(monthFirstDay(today.slice(0, 7)), today);
    case "quarter": return clamp(quarterStart(today), today);
    case "year": return clamp(`${today.slice(0, 4)}-01-01`, today);
    case "custom": return isDay(custom.from) && isDay(custom.to) && custom.from <= custom.to && custom.from >= earliest && custom.to <= today ? { from: custom.from, to: custom.to } : null;
    case "all": return { from: earliest, to: today };
  }
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

export type Bucket = { key: string; label: string; from: string; to: string; sum: DaySum; /** A single day can be opened to list its sessions; a month narrows the report. */ isDay: boolean };
/** One bar per day for up to 45 days, otherwise one per calendar month. */
export function reportBuckets(rows: DayRow[], from: string, to: string, staffId?: string): Bucket[] {
  const out: Bucket[] = [];
  if (daysBetween(from, to) <= 45) {
    for (let d = from; d <= to; d = shiftCalendarDay(d, 1)) out.push({ key: d, label: String(Number(d.slice(8))), from: d, to: d, sum: sumDays(rows, d, d, staffId), isDay: true });
    return out;
  }
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = shiftCalendarDay(monthLastDay(m), 1).slice(0, 7)) {
    const a = monthFirstDay(m) < from ? from : monthFirstDay(m), b = monthLastDay(m) > to ? to : monthLastDay(m);
    out.push({ key: m, label: new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" }), from: a, to: b, sum: sumDays(rows, a, b, staffId), isDay: false });
  }
  return out;
}

/** The eleven accumulated figures. A figure that was never collected is null (shown as a dash), never zero. */
export type ReportFigures = { clocked: number; active: number | null; idle: number | null; away: number | null; inactive: number | null; breaks: number; disconnected: number | null; sessions: number | null; longest: number | null; average: number | null; flagged: number; monitored: number; working: number };
export function reportFigures(sum: DaySum): ReportFigures {
  const on = sum.monitored > 0;
  return { clocked: sum.clocked, working: sum.working, breaks: sum.breaks, monitored: sum.monitored, flagged: sum.flagged, active: on ? activeSeconds(sum) : null, idle: on ? sum.idle : null, away: on ? sum.away : null,
    inactive: on ? inactiveSeconds(sum) : null, disconnected: on ? sum.disconnected : null, sessions: on ? sum.sessions : null, longest: on && sum.sessions ? sum.longest : null, average: on ? averageInactivity(sum) : null };
}
const hm = (v: number | null) => (v == null ? "" : formatHM(v));
const mins = (v: number | null) => (v == null ? "" : String(Math.round(v / 60)));

/** One CSV row per person and day in the range (minutes, so a spreadsheet can add them up). */
export function dailyCsvRows(rows: DayRow[], people: Person[], from: string, to: string): Record<string, unknown>[] {
  const name = new Map(people.map((p) => [p.id, personLabel(p)]));
  return rows.filter((r) => r.day >= from && r.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.staff_id.localeCompare(b.staff_id)).map((r) => {
    const f = reportFigures({ ...r });
    return { Date: r.day, "Staff member": name.get(r.staff_id) ?? r.staff_id, "Clocked-in minutes": mins(f.clocked), "Break minutes": mins(f.breaks), "Active minutes": mins(f.active), "Idle minutes": mins(f.idle), "Away minutes": mins(f.away),
      "Combined inactivity minutes": mins(f.inactive), "Disconnected minutes": mins(f.disconnected), "Inactivity sessions": f.sessions ?? "", "Longest session minutes": mins(f.longest), "Average session minutes": mins(f.average), "Flagged for review": f.flagged };
  });
}
const KIND = { idle: "Idle", away: "Away", disconnected: "Disconnected" } as const;
const et = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "");
/** One CSV row per inactivity session. An end that was never recorded stays empty. */
export function sessionCsvRows(sessions: (InactivitySession & { shift_clock_in: string; shift_clock_out: string | null })[], people: Person[]): Record<string, unknown>[] {
  const name = new Map(people.map((p) => [p.id, personLabel(p)]));
  return sessions.map((s) => ({ "Staff member": name.get(s.staff_id) ?? s.staff_id, "Date (Eastern)": et(s.started_at).slice(0, 10), Type: KIND[s.kind], "Inactivity start": et(s.started_at), "Inactivity end": et(s.ended_at),
    "Duration minutes": s.seconds == null ? "" : (s.seconds / 60).toFixed(1), "Activity resumed": et(s.resumed_at), "Shift clock-in": et(s.shift_clock_in), "Shift clock-out": et(s.shift_clock_out),
    Status: s.status === "complete" ? "Complete" : s.status === "open" ? "In progress" : "End not recorded (not counted)", Explanation: s.parts.map((p) => p.review?.reason).filter(Boolean).join(" | "),
    "Explanation status": s.parts.map((p) => p.review?.status).filter(Boolean).join(" | ") }));
}
export const FIGURE_ROWS = (f: ReportFigures): [string, string][] => [["Total clocked-in hours", formatHM(f.clocked)], ["Active time", hm(f.active) || "—"], ["Idle time", hm(f.idle) || "—"], ["Away time", hm(f.away) || "—"],
  ["Combined inactivity time", hm(f.inactive) || "—"], ["Break time", formatHM(f.breaks)], ["Disconnected time", hm(f.disconnected) || "—"], ["Number of inactivity sessions", f.sessions == null ? "—" : String(f.sessions)],
  ["Longest inactivity session", hm(f.longest) || "—"], ["Average inactivity duration", hm(f.average) || "—"]];
export const REPORT_SAFEGUARD = "Inactivity does not by itself mean a staff member was not working: they may have been reading evidence, reviewing documents or doing other legitimate work without touching the screen. These figures never reduce recorded hours or pay, and are not grounds for discipline on their own.";
