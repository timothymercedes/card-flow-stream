import { describe, expect, it } from "vitest";
import { activeSeconds, averageInactivity, dailyRows, inactiveSeconds, inactivitySessions, shiftIdle, shiftTotals, sumDays, type IdlePeriod, type Shift } from "./staffTimesheet";
import { DEFAULT_ACTIVITY_SETTINGS, monitoringNotice, quietStep, type QuietState } from "./staffIdle";

const M = 60, H = 3600;
const at = (hm: string) => `2026-12-08T${hm}:00.000Z`; // 14:00Z is 09:00 Eastern
const period = (kind: IdlePeriod["kind"], from: string, to: string | null, extra: Partial<IdlePeriod> = {}): IdlePeriod => ({ id: `${kind}-${from}`, kind, started_at: at(from), ended_at: to ? at(to) : null, last_confirmed_at: at(to ?? from), status: to ? "complete" : "incomplete", end_reason: to ? "resumed" : null, flag_reason: to ? null : "no_signal", ...extra });
const shift = (periods: IdlePeriod[], extra: Partial<Shift> = {}): Shift => ({ id: "s1", staff_id: "u1", staff_role: "admin", clock_in: at("14:00"), clock_out: at("22:00"), recorded_clock_in: at("14:00"), recorded_clock_out: at("22:00"), corrected: false, from_correction: false,
  breaks: [{ started_at: at("17:00"), ended_at: at("17:30") }], interaction_minutes: 0, no_interaction_minutes: 0, pending_correction: false, idle_monitored: true, idle_periods: periods, ...extra });
const now = Date.parse(at("23:00"));
const times = { idleMs: DEFAULT_ACTIVITY_SETTINGS.idle_seconds * 1000, awayMs: DEFAULT_ACTIVITY_SETTINGS.away_seconds * 1000, reminderMs: DEFAULT_ACTIVITY_SETTINGS.reminder_seconds * 1000 };

describe("activity status rules", () => {
  it("is idle at 5 minutes, away at 15, reminds at 30 and is active again on return", () => {
    let s: QuietState = { phase: "active", since: 0, reminded: false };
    let r = quietStep(s, { type: "tick", at: 4 * M * 1000 }, times); expect(r.commands).toEqual([]); s = r.state;
    r = quietStep(s, { type: "tick", at: 5 * M * 1000 + 3000 }, times); expect(r.commands).toEqual([{ op: "begin", kind: "idle", at: 5 * M * 1000 }]); s = r.state; expect(s.phase).toBe("idle");
    r = quietStep(s, { type: "tick", at: 15 * M * 1000 + 2000 }, times); expect(r.commands).toEqual([{ op: "begin", kind: "away", at: 15 * M * 1000 }]); s = r.state; expect(s.phase).toBe("away");
    r = quietStep(s, { type: "tick", at: 30 * M * 1000 }, times); expect(r.commands).toEqual([{ op: "remind", at: 30 * M * 1000 }]); s = r.state;
    r = quietStep(s, { type: "tick", at: 45 * M * 1000 }, times); expect(r.commands).toEqual([]); // one reminder per stretch
    r = quietStep(r.state, { type: "activity", at: 46 * M * 1000 }, times); expect(r.commands).toEqual([{ op: "end", at: 46 * M * 1000 }]); expect(r.state).toEqual({ phase: "active", since: 46 * M * 1000, reminded: false });
  });
  it("records idle then away in order even when a sleeping tab wakes late", () => {
    const r = quietStep({ phase: "active", since: 0, reminded: false }, { type: "tick", at: 40 * M * 1000 }, times);
    expect(r.commands.map((c) => c.op === "begin" ? c.kind : c.op)).toEqual(["idle", "away", "remind"]);
  });
  it("never ends a shift or produces anything but begin, end and remind", () => {
    const r = quietStep({ phase: "away", since: 0, reminded: true }, { type: "tick", at: 9 * H * 1000 }, times);
    expect(r.commands).toEqual([]);
  });
});

describe("inactivity totals", () => {
  const s = shift([
    period("idle", "14:30", "14:40", { end_reason: "switched" }), period("away", "14:40", "15:00"),      // one 30-minute stretch that became away
    period("idle", "15:30", "15:36"),                                                                    // a 6-minute idle stretch
    period("disconnected", "18:00", "18:20", { end_reason: "reconnected" }),                             // 20 minutes with nothing heard
    period("idle", "20:00", null),                                                                       // never ended: flagged, not counted
  ]);
  const i = shiftIdle(s, now), t = shiftTotals(s, now);
  it("keeps idle, away and disconnected time apart and counts each second once", () => {
    expect(i).toMatchObject({ idle: 16 * M, away: 20 * M, disconnected: 20 * M, flagged: 1, monitored: 7 * H + 30 * M });
    expect(inactiveSeconds(i)).toBe(36 * M);
    expect(activeSeconds(i) + i.idle + i.away + i.disconnected).toBe(t.working);
    expect(activeSeconds(i) + i.idle + i.away + i.disconnected + t.breaks).toBe(t.clocked);
  });
  it("counts idle that became away as one session, and reports the longest and the average", () => {
    expect(i.sessions).toBe(3);
    expect(i.longest).toBe(30 * M);
    expect(averageInactivity(i)).toBe(Math.round((56 * M) / 3));
    expect(averageInactivity({ ...i, sessions: 0 })).toBeNull();
  });
  it("never changes recorded hours", () => {
    expect(t).toEqual(shiftTotals(shift([]), now));
    expect(t.working).toBe(7 * H + 30 * M);
  });
  it("does not count overlapping records twice", () => {
    const o = shiftIdle(shift([period("idle", "14:30", "15:00"), period("away", "14:45", "15:10")]), now);
    expect(o.idle + o.away).toBeLessThanOrEqual(40 * M);
    expect(o.flagged).toBeGreaterThan(0);
  });
  it("lists each session with its start, end, length, kind and when activity resumed", () => {
    const list = inactivitySessions(s, now);
    expect(list.map((x) => [x.kind, x.seconds, x.status])).toEqual([["away", 30 * M, "complete"], ["idle", 6 * M, "complete"], ["disconnected", 20 * M, "complete"], ["idle", null, "incomplete"]]);
    expect(list[0]).toMatchObject({ started_at: at("14:30"), ended_at: at("15:00"), resumed_at: at("15:00"), idle_seconds: 10 * M, away_seconds: 20 * M, shift_id: "s1", staff_id: "u1" });
    expect(list[3]?.ended_at).toBeNull(); // an end is never invented
  });
  it("adds days up without double counting and keeps the longest as a maximum", () => {
    const rows = dailyRows([s, shift([period("idle", "14:10", "14:20")], { id: "s2", staff_id: "u2" })], "2026-12-08", "2026-12-08", now);
    const all = sumDays(rows, "2026-12-08", "2026-12-08");
    expect(all).toMatchObject({ idle: 26 * M, away: 20 * M, disconnected: 20 * M, sessions: 4, longest: 30 * M });
    expect(sumDays(rows, "2026-12-08", "2026-12-08", "u2")).toMatchObject({ idle: 10 * M, sessions: 1, longest: 10 * M });
  });
  it("shows nothing, not zero inactivity, for a shift that was not monitored", () => {
    expect(shiftIdle(shift([], { idle_monitored: false }), now).monitored).toBe(0);
  });
});

describe("the notice", () => {
  it("version 3 states the times in force, the limits and the safeguards", () => {
    const n = monitoringNotice(3, undefined, { idle_seconds: 300, away_seconds: 900, reminder_seconds: 1800 });
    const text = JSON.stringify(n);
    for (const phrase of ["5 minutes", "15 minutes", "30 minutes", "Private messages, personal browsing", "does not mean you were not working", "never automatically reduce", "add an explanation"]) expect(text).toContain(phrase);
    expect(text).toMatch(/Screenshots/);
  });
});

import { periodRange, quarterStart, reportBuckets, reportFigures } from "./staffActivityReport";
describe("report periods", () => {
  const today = "2026-12-11", monday = "2026-12-07", earliest = "2025-12-01", custom = { from: "2026-11-01", to: "2026-11-15" };
  it("covers today, yesterday, week, month, quarter, year and custom dates", () => {
    expect(periodRange("today", today, monday, earliest, custom)).toEqual({ from: today, to: today });
    expect(periodRange("yesterday", today, monday, earliest, custom)).toEqual({ from: "2026-12-10", to: "2026-12-10" });
    expect(periodRange("week", today, monday, earliest, custom)).toEqual({ from: monday, to: today });
    expect(periodRange("month", today, monday, earliest, custom)).toEqual({ from: "2026-12-01", to: today });
    expect(periodRange("quarter", today, monday, earliest, custom)).toEqual({ from: "2026-10-01", to: today });
    expect(periodRange("year", today, monday, earliest, custom)).toEqual({ from: "2026-01-01", to: today });
    expect(periodRange("custom", today, monday, earliest, custom)).toEqual(custom);
    expect(periodRange("custom", today, monday, earliest, { from: "2026-12-12", to: "2026-12-01" })).toBeNull();
    expect(quarterStart("2026-05-20")).toBe("2026-04-01");
  });
  it("draws days for short ranges and months for long ones, adding up to the same total", () => {
    const rows = dailyRows([shift([period("idle", "14:30", "14:40")])], "2026-01-01", today, now);
    const days = reportBuckets(rows, monday, today), months = reportBuckets(rows, "2026-01-01", today);
    expect(days).toHaveLength(5); expect(days.every((b) => b.isDay)).toBe(true);
    expect(months).toHaveLength(12); expect(months.every((b) => !b.isDay)).toBe(true);
    expect(months.reduce((n, b) => n + b.sum.idle, 0)).toBe(sumDays(rows, "2026-01-01", today).idle);
  });
  it("shows a dash, never zero, where inactivity was not collected", () => {
    const f = reportFigures(sumDays(dailyRows([shift([], { idle_monitored: false })], "2026-12-08", "2026-12-08", now), "2026-12-08", "2026-12-08"));
    expect(f.clocked).toBe(8 * H); expect([f.active, f.idle, f.away, f.disconnected, f.sessions]).toEqual([null, null, null, null, null]);
  });
});
