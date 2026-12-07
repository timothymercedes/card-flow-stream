import { describe, expect, it } from "vitest";
import { ACTIVITY_DISCLAIMER, activityLine, correctionDecider, rangeTotals, activitySummary, correctionProblem, easternInstant, easternWeekStart, formatDuration, MONITORING_NOTICE, shiftTotals, weekTotals, type Shift } from "./staffTimesheet";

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
