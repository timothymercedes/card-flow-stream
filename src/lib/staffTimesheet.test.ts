import { describe, expect, it } from "vitest";
import { isTestRecord, splitTestShifts, correctionDelta, dailyRows, formatHM, monthWeeks, personLabel, shiftMonth, sumDays, ACTIVITY_DISCLAIMER, activityLine, correctionDecider, rangeTotals, activitySummary, correctionProblem, easternInstant, easternWeekStart, formatDuration, MONITORING_NOTICE, shiftTotals, weekTotals, type Shift } from "./staffTimesheet";

const shift = (o: Partial<Shift>): Shift => ({ id: "s", staff_id: "u", staff_role: "admin", clock_in: "2026-12-07T14:00:00Z", clock_out: "2026-12-07T22:00:00Z", recorded_clock_in: "2026-12-07T14:00:00Z", recorded_clock_out: "2026-12-07T22:00:00Z",
  corrected: false, from_correction: false, breaks: [], interaction_minutes: 0, no_interaction_minutes: 0, pending_correction: false, ...o });
const NOW = Date.parse("2026-12-12T00:00:00Z");

describe("staff timesheets", () => {
  it("never deducts hours for minutes without interaction", () => {
    const busy = shift({ interaction_minutes: 450, no_interaction_minutes: 0 });
    const quiet = shift({ interaction_minutes: 10, no_interaction_minutes: 300 });
    const silent = shift({ interaction_minutes: 0, no_interaction_minutes: 0 });
    for (const s of [busy, quiet, silent]) expect(shiftTotals(s, NOW)).toEqual({ clocked: 8 * 3600, breaks: 0, working: 8 * 3600 });
  });
  it("keeps clocked time, breaks and detected interaction as three separate figures", () => {
    const s = shift({ breaks: [{ started_at: "2026-12-07T17:00:00Z", ended_at: "2026-12-07T17:30:00Z" }], interaction_minutes: 120, no_interaction_minutes: 60 });
    expect(shiftTotals(s, NOW)).toEqual({ clocked: 8 * 3600, breaks: 1800, working: 7.5 * 3600 });
    expect(activitySummary(s, NOW)).toEqual({ interaction: 120, noInteraction: 60, unreported: 270 });
  });
  it("counts an open shift and an open break up to now", () => {
    const now = Date.parse("2026-12-07T16:00:00Z");
    expect(shiftTotals(shift({ clock_out: null, breaks: [{ started_at: "2026-12-07T15:45:00Z", ended_at: null }] }), now)).toEqual({ clocked: 7200, breaks: 900, working: 6300 });
  });
  it("splits a shift that crosses Eastern midnight between the two days without losing a second", () => {
    // 10 PM Monday to 2 AM Tuesday, Eastern (UTC-5 in December)
    const night = shift({ clock_in: "2026-12-08T03:00:00Z", clock_out: "2026-12-08T07:00:00Z", breaks: [{ started_at: "2026-12-08T04:50:00Z", ended_at: "2026-12-08T05:10:00Z" }] });
    const { days, week } = weekTotals([night], "2026-12-07", NOW);
    expect(days[0]).toEqual({ day: "2026-12-07", totals: { clocked: 7200, breaks: 600, working: 6600 } });
    expect(days[1]).toEqual({ day: "2026-12-08", totals: { clocked: 7200, breaks: 600, working: 6600 } });
    expect(week).toEqual({ clocked: 4 * 3600, breaks: 1200, working: 4 * 3600 - 1200 });
  });
  it("uses Monday-to-Sunday Eastern weeks, including the short and long clock-change days", () => {
    expect(easternWeekStart(new Date("2026-12-07T04:30:00Z"))).toBe("2026-11-30"); // still Sunday night in New York
    expect(easternWeekStart(new Date("2026-12-07T05:30:00Z"))).toBe("2026-12-07");
    // Sunday Nov 1 2026 has 25 hours in New York; a shift covering the whole local day totals 25 hours once.
    const long = shift({ clock_in: "2026-11-01T04:00:00Z", clock_out: "2026-11-02T05:00:00Z" });
    const w = weekTotals([long], "2026-10-26", NOW);
    expect(w.days[6]?.totals.clocked).toBe(25 * 3600);
    expect(w.week.clocked).toBe(25 * 3600);
    expect(weekTotals([long], "2026-11-02", NOW).week.clocked).toBe(0);
  });
  it("only counts a break inside the shift as corrected", () => {
    const s = shift({ clock_in: "2026-12-07T15:00:00Z", breaks: [{ started_at: "2026-12-07T14:30:00Z", ended_at: "2026-12-07T15:15:00Z" }] });
    expect(shiftTotals(s, NOW)).toEqual({ clocked: 7 * 3600, breaks: 900, working: 7 * 3600 - 900 });
  });
  it("reads correction times as Eastern Time and checks them like the database", () => {
    expect(easternInstant("2026-12-07", "09:30")).toBe("2026-12-07T14:30:00.000Z");
    expect(easternInstant("2026-07-07", "09:30")).toBe("2026-07-07T13:30:00.000Z");
    expect(easternInstant("2026-12-07", "9:30")).toBeNull();
    const ok = { start: "2026-12-07T14:00:00Z", end: "2026-12-07T22:00:00Z", reason: "Started at 9 but clocked in late" };
    expect(correctionProblem(ok, NOW)).toBeNull();
    expect(correctionProblem({ ...ok, reason: "late" }, NOW)).toBe("Explain the correction in a sentence.");
    expect(correctionProblem({ ...ok, end: ok.start }, NOW)).toBe("The end must be after the start.");
    expect(correctionProblem({ ...ok, end: "2026-12-13T00:00:00Z", start: "2026-12-12T20:00:00Z" }, NOW)).toBe("A correction cannot be in the future.");
    expect(correctionProblem({ ...ok, start: "2026-12-06T12:00:00Z" }, NOW)).toBe("A shift cannot be longer than 24 hours.");
  });
  it("formats durations plainly", () => {
    expect([formatDuration(0), formatDuration(1790), formatDuration(3600), formatDuration(27000)]).toEqual(["0 min", "30 min", "1 h", "7 h 30 min"]);
  });
  it("keeps the two verification test records out of every employee and company total, and labels them", () => {
    const TEST = "6b844d7a-7b5d-46ec-931d-5dd0b46b843e", OTHER = "5a83549c-d5e2-48b1-985c-a1d22e7608cb", REAL = "cebe3c3a-e2ec-4e1f-810d-da8b011da8f6";
    expect([isTestRecord(TEST), isTestRecord(OTHER), isTestRecord(REAL)]).toEqual([true, true, false]);
    const { real, test } = splitTestShifts([shift({ id: "a", staff_id: TEST }), shift({ id: "b", staff_id: OTHER }), shift({ id: "c", staff_id: REAL, clock_out: "2026-12-07T16:00:00Z" })]);
    expect(sumDays(dailyRows(real, "2026-12-01", "2026-12-31", NOW), "2026-12-01", "2026-12-31")).toMatchObject({ working: 2 * 3600, shifts: 1 });
    expect(sumDays(dailyRows(test, "2026-12-01", "2026-12-31", NOW), "2026-12-01", "2026-12-31")).toMatchObject({ working: 16 * 3600, shifts: 2 });
    expect(personLabel({ id: TEST, username: null, name: null })).toBe("Test record 6b84");
    expect(personLabel({ id: REAL, username: "timothymercedes", name: null })).toBe("@timothymercedes");
  });
});

describe("everyone keeps time under the same rules, the Owner included", () => {
  it("never lets the person who asked decide their own correction", () => {
    expect(correctionDecider(true)).toBe("the independent reviewer");
    expect(correctionDecider(false)).toBe("the Owner");
  });
  it("tells staff who can see their records, and that the Owner's corrections go to a reviewer", () => {
    expect(MONITORING_NOTICE.access.join(" ")).toMatch(/No other staff member, Admin, Moderator or Support/);
    expect(MONITORING_NOTICE.access.join(" ")).toMatch(/Owner cannot approve their own corrections/);
    expect(MONITORING_NOTICE.never.join(" ")).toMatch(/keys you press/);
    expect(MONITORING_NOTICE.never.join(" ")).toMatch(/Payment details/);
    expect(MONITORING_NOTICE.never.join(" ")).toMatch(/Screenshots/);
  });
});
describe("browser-reported interaction is never proof of work", () => {
  const worked = shift({ interaction_minutes: 0, no_interaction_minutes: 480 }), claimed = shift({ interaction_minutes: 480, no_interaction_minutes: 0 });
  it("gives the same hours whatever the browser reported", () => {
    const now = Date.parse("2026-12-08T00:00:00Z");
    expect(shiftTotals(worked, now)).toEqual(shiftTotals(claimed, now));
    expect(rangeTotals([worked], "2026-12-07", "2026-12-07", now).working).toBe(8 * 3600);
    expect(rangeTotals([claimed], "2026-12-07", "2026-12-07", now).working).toBe(8 * 3600);
  });
  it("labels the signal as unverified and shows the server's own count beside it", () => {
    const line = activityLine(shift({ interaction_minutes: 480, recorded_actions: 0 }), Date.parse("2026-12-08T00:00:00Z"));
    expect(line).toMatch(/^Browser-reported, not verified/);
    expect(line).toMatch(/Server-recorded staff actions: 0\./);
    expect(ACTIVITY_DISCLAIMER).toMatch(/not proof of work/);
    expect(MONITORING_NOTICE.meaning).toMatch(/not proof that work was or was not done/);
  });
  it("counts only the part of a shift inside the chosen dates", () => {
    const overnight = shift({ clock_in: "2026-12-08T03:00:00Z", clock_out: "2026-12-08T07:00:00Z" }); // 10 PM to 2 AM Eastern
    expect(rangeTotals([overnight], "2026-12-07", "2026-12-07", 0).working).toBe(2 * 3600);
    expect(rangeTotals([overnight], "2026-12-07", "2026-12-08", 0).working).toBe(4 * 3600);
  });
});

describe("staff time dashboard figures", () => {
  it("splits a shift that crosses Eastern midnight between both days and counts it once", () => {
    // 9 PM to 3 AM Eastern, with a 30 minute break after midnight.
    const rows = dailyRows([shift({ clock_in: "2026-12-08T02:00:00Z", clock_out: "2026-12-08T08:00:00Z", breaks: [{ started_at: "2026-12-08T06:00:00Z", ended_at: "2026-12-08T06:30:00Z" }] })], "2026-12-01", "2026-12-31", NOW);
    expect(rows).toMatchObject([
      { day: "2026-12-07", staff_id: "u", clocked: 3 * 3600, breaks: 0, working: 3 * 3600, shifts: 1 },
      { day: "2026-12-08", staff_id: "u", clocked: 3 * 3600, breaks: 1800, working: 3 * 3600 - 1800, shifts: 0 },
    ]);
    expect(sumDays(rows, "2026-12-01", "2026-12-31")).toMatchObject({ clocked: 6 * 3600, breaks: 1800, working: 6 * 3600 - 1800, shifts: 1 });
  });
  it("keeps each person's hours apart and shows nothing where nothing was recorded", () => {
    const rows = dailyRows([shift({}), shift({ id: "t", staff_id: "v", clock_in: "2026-12-07T15:00:00Z", clock_out: "2026-12-07T17:00:00Z" })], "2026-12-01", "2026-12-31", NOW);
    expect(sumDays(rows, "2026-12-07", "2026-12-07", "u").working).toBe(8 * 3600);
    expect(sumDays(rows, "2026-12-07", "2026-12-07", "v").working).toBe(2 * 3600);
    expect(sumDays(rows, "2026-12-07", "2026-12-07").working).toBe(10 * 3600);
    expect(sumDays(rows, "2026-12-08", "2026-12-08")).toMatchObject({ clocked: 0, breaks: 0, working: 0, shifts: 0 });
    expect(dailyRows([], "2026-12-01", "2026-12-31", NOW)).toEqual([]);
  });
  it("counts only the part of a shift inside the report dates", () => {
    const rows = dailyRows([shift({ clock_in: "2026-12-01T02:00:00Z", clock_out: "2026-12-01T08:00:00Z" })], "2026-12-01", "2026-12-31", NOW);
    expect(rows).toMatchObject([{ day: "2026-12-01", staff_id: "u", clocked: 3 * 3600, breaks: 0, working: 3 * 3600, shifts: 0 }]);
  });
  it("covers a month with Monday-to-Sunday weeks cut to the month", () => {
    const weeks = monthWeeks("2026-12");
    expect(weeks[0]).toEqual({ from: "2026-12-01", to: "2026-12-06" });
    expect(weeks[weeks.length - 1]).toEqual({ from: "2026-12-28", to: "2026-12-31" });
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
  it("formats hours and correction differences", () => {
    expect(formatHM(6 * 3600 + 20 * 60)).toBe("6h 20m");
    expect(formatHM(0)).toBe("0h 00m");
    const base = { original_clock_in: "2026-12-07T14:00:00Z", original_clock_out: "2026-12-07T22:00:00Z", requested_clock_in: "2026-12-07T14:00:00Z" };
    expect(correctionDelta({ ...base, requested_clock_out: "2026-12-07T22:30:00Z" })).toBe("+0h 30m");
    expect(correctionDelta({ ...base, requested_clock_out: "2026-12-07T21:00:00Z" })).toBe("−1h 00m");
    expect(correctionDelta({ ...base, original_clock_in: null, original_clock_out: null, requested_clock_out: "2026-12-07T16:00:00Z" })).toBe("2h 00m");
  });
  it("never shows a full account id in place of a name", () => {
    const id = "123e4567-e89b-12d3-a456-426614174000";
    expect(personLabel({ id, username: "alex", name: "Alex Rivera" })).toBe("Alex Rivera");
    expect(personLabel({ id, username: "alex", name: null })).toBe("@alex");
    expect(personLabel({ id, username: null, name: null })).not.toContain(id);
  });
});

import { lifetimeSummary } from "./staffTimesheet";
describe("lifetimeSummary", () => {
  const shift = (id: string, role: string, a: string, b: string, breaks: { started_at: string; ended_at: string | null }[] = []) =>
    ({ id, staff_id: "u", staff_role: role, clock_in: a, clock_out: b, recorded_clock_in: a, recorded_clock_out: b, corrected: false, from_correction: false, breaks, interaction_minutes: 0, no_interaction_minutes: 0, pending_correction: false });
  const now = Date.parse("2026-12-20T00:00:00Z");
  it("is zero with no earliest record when nothing was clocked", () => {
    const l = lifetimeSummary([], [{ role: "owner", assigned_at: "2026-05-04T23:32:22Z" }], now);
    expect(l.total.working).toBe(0); expect(l.earliest).toBeNull(); expect(l.byRole).toEqual([]); expect(l.sinceRole).toEqual({ role: "owner", assigned_at: "2026-05-04T23:32:22Z", working: 0 });
  });
  it("adds clocked time minus breaks, groups by role at clock-in and counts only time after the top role was assigned", () => {
    const shifts = [
      shift("1", "admin", "2026-12-08T14:00:00Z", "2026-12-08T18:00:00Z", [{ started_at: "2026-12-08T16:00:00Z", ended_at: "2026-12-08T16:30:00Z" }]),
      shift("2", "owner", "2026-12-10T14:00:00Z", "2026-12-10T16:00:00Z"),
    ];
    const l = lifetimeSummary(shifts, [{ role: "admin", assigned_at: "2026-12-01T00:00:00Z" }, { role: "owner", assigned_at: "2026-12-09T00:00:00Z" }], now);
    expect(l.total.working).toBe(5.5 * 3600); expect(l.shifts).toBe(2); expect(l.earliest).toBe("2026-12-08T14:00:00Z");
    expect(l.byRole).toEqual([{ role: "owner", working: 7200, shifts: 1 }, { role: "admin", working: 3.5 * 3600, shifts: 1 }]);
    expect(l.sinceRole).toEqual({ role: "owner", assigned_at: "2026-12-09T00:00:00Z", working: 7200 });
  });
  it("splits a shift that straddles the role assignment", () => {
    const l = lifetimeSummary([shift("1", "admin", "2026-12-08T10:00:00Z", "2026-12-08T14:00:00Z")], [{ role: "owner", assigned_at: "2026-12-08T12:00:00Z" }], now);
    expect(l.sinceRole?.working).toBe(7200); expect(l.total.working).toBe(4 * 3600);
  });
});
