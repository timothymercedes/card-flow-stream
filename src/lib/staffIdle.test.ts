import { describe, expect, it } from "vitest";
import { activeSeconds, dailyRows, idlePercent, lifetimeSummary, shiftIdle, shiftTotals, sumDays, TIMESHEET_POLICY_VERSION, type IdlePeriod, type Shift } from "./staffTimesheet";
import { idleStep, monitoringNotice, monitoringNoticeV2, type IdleCommand, type IdleEvent, type IdleState } from "./staffIdle";

// 9:00 AM Eastern on Dec 8 2026 is 14:00 UTC.
const at = (hhmm: string, day = "2026-12-08") => { const [h, m] = hhmm.split(":").map(Number) as [number, number]; return new Date(Date.parse(`${day}T00:00:00Z`) + ((h + 5) * 60 + m) * 60_000).toISOString(); };
const NOW = Date.parse(at("23:00"));
let n = 0;
const period = (kind: "idle" | "away", from: string, to: string | null, extra: Partial<IdlePeriod> = {}): IdlePeriod => ({ id: `p${++n}`, kind, started_at: at(from), ended_at: to ? at(to) : null, last_confirmed_at: at(to ?? from), status: to ? "complete" : "open", end_reason: to ? "resumed" : null, flag_reason: null, ...extra });
const shift = (extra: Partial<Shift> = {}): Shift => ({ id: "s1", staff_id: "u1", staff_role: "admin", clock_in: at("09:00"), clock_out: at("17:00"), recorded_clock_in: at("09:00"), recorded_clock_out: at("17:00"), corrected: false, from_correction: false,
  breaks: [{ started_at: at("12:00"), ended_at: at("12:30") }], interaction_minutes: 0, no_interaction_minutes: 0, pending_correction: false, idle_monitored: true, idle_periods: [], ...extra });
const H = 3600, M = 60;

describe("idle time calculation", () => {
  it("matches the Owner's example: 9 to 5 with a 30-minute break and 45 minutes idle", () => {
    const s = shift({ idle_periods: [period("idle", "10:00", "10:20"), period("idle", "14:00", "14:25")] });
    const hours = shiftTotals(s, NOW), idle = shiftIdle(s, NOW);
    expect(hours.working).toBe(7 * H + 30 * M); // recorded shift time
    expect(idle.idle).toBe(45 * M);              // confirmed idle
    expect(activeSeconds(idle)).toBe(6 * H + 45 * M);
    expect(idlePercent(idle)).toBe(10);
    expect(idle.flagged).toBe(0);
  });
  it("never changes recorded shift hours, whatever idle time exists", () => {
    const plain = shift(), busy = shift({ idle_periods: [period("idle", "09:05", "11:55"), period("away", "13:00", "16:59")] });
    expect(shiftTotals(busy, NOW)).toEqual(shiftTotals(plain, NOW));
    const rows = dailyRows([busy], "2026-12-08", "2026-12-08", NOW)[0]!;
    expect([rows.clocked, rows.breaks, rows.working]).toEqual([8 * H, 30 * M, 7 * H + 30 * M]);
  });
  it("keeps away / unverified time apart from confirmed idle time", () => {
    const i = shiftIdle(shift({ idle_periods: [period("idle", "10:00", "10:10"), period("away", "11:00", "11:40")] }), NOW);
    expect(i).toMatchObject({ idle: 10 * M, away: 40 * M });
    expect(activeSeconds(i)).toBe(7 * H + 30 * M - 10 * M); // away is not deducted
  });
  it("does not count a period whose end was never recorded, and flags it", () => {
    const lost = period("idle", "15:00", null, { status: "incomplete", flag_reason: "no_signal", last_confirmed_at: at("15:30") });
    const i = shiftIdle(shift({ idle_periods: [period("idle", "10:00", "10:10"), lost] }), NOW);
    expect(i.idle).toBe(10 * M);
    expect(i.flagged).toBe(1);
  });
  it("counts a period in progress only up to its last confirmation", () => {
    const open = shift({ clock_out: null, recorded_clock_out: null, idle_periods: [period("idle", "16:00", null, { last_confirmed_at: at("16:12") })] });
    expect(shiftIdle(open, Date.parse(at("16:30"))).idle).toBe(12 * M);
  });
  it("counts overlapping records once and flags the disagreement", () => {
    const i = shiftIdle(shift({ idle_periods: [period("idle", "10:00", "10:30"), period("away", "10:20", "10:50")] }), NOW);
    expect(i.idle + i.away).toBe(50 * M); // 10:00-10:50 once, not 60 minutes
    expect(i.idle).toBe(30 * M);
    expect(i.flagged).toBe(1);
  });
  it("never counts idle time inside a break, and flags a record that says otherwise", () => {
    const i = shiftIdle(shift({ idle_periods: [period("idle", "11:50", "12:40")] }), NOW);
    expect(i.idle).toBe(20 * M); // 11:50-12:00 and 12:30-12:40
    expect(i.flagged).toBe(1);
  });
  it("never lets calculated active time go negative, and flags idle beyond the shift", () => {
    const short = shift({ clock_out: at("09:30"), breaks: [], idle_periods: [period("idle", "09:00", "09:30"), period("idle", "09:30", "10:30")] });
    const i = shiftIdle(short, NOW);
    expect(i.idle).toBeLessThanOrEqual(i.monitored);
    expect(activeSeconds(i)).toBe(0);
    expect(activeSeconds({ idle: 500, monitored: 100 })).toBe(0);
  });
  it("gives no idle figure for shifts recorded before idle tracking began", () => {
    const before = shift({ idle_monitored: false }), i = shiftIdle(before, NOW);
    expect(i).toEqual({ idle: 0, away: 0, monitored: 0, flagged: 0 });
    expect(idlePercent(i)).toBeNull();
    const old: Shift = { ...shift() }; delete old.idle_monitored; delete old.idle_periods; // today's database: the fields do not exist
    expect(shiftIdle(old, NOW).monitored).toBe(0);
    expect(shiftTotals(old, NOW).working).toBe(7 * H + 30 * M);
  });
  it("splits a period that crosses Eastern midnight between the two days without losing or doubling it", () => {
    const late = shift({ clock_in: at("22:00"), clock_out: at("02:00", "2026-12-09"), breaks: [], idle_periods: [{ ...period("idle", "23:30", null), ended_at: at("00:30", "2026-12-09"), status: "complete", end_reason: "resumed" }] });
    const rows = dailyRows([late], "2026-12-08", "2026-12-09", Date.parse(at("05:00", "2026-12-09")));
    expect(rows.map((r) => [r.day, r.working, r.idle])).toEqual([["2026-12-08", 2 * H, 30 * M], ["2026-12-09", 2 * H, 30 * M]]);
    expect(sumDays(rows, "2026-12-08", "2026-12-09").idle).toBe(H);
  });
  it("uses New York time across the daylight-saving change", () => {
    // Nov 1 2026: clocks go back at 2 AM, so the Eastern day is 25 hours long. Midnight EDT is 04:00 UTC; the next midnight EST is 05:00 UTC.
    const s: Shift = { ...shift({ breaks: [] }), clock_in: "2026-11-01T04:00:00.000Z", clock_out: "2026-11-02T05:00:00.000Z",
      idle_periods: [{ id: "d", kind: "idle", started_at: "2026-11-01T05:30:00.000Z", ended_at: "2026-11-01T06:30:00.000Z", last_confirmed_at: "2026-11-01T06:30:00.000Z", status: "complete", end_reason: "resumed", flag_reason: null }] };
    const rows = dailyRows([s], "2026-11-01", "2026-11-02", Date.parse("2026-11-03T00:00:00Z"));
    expect(rows).toHaveLength(1);
    expect([rows[0]!.day, rows[0]!.working, rows[0]!.idle]).toEqual(["2026-11-01", 25 * H, H]);
  });
  it("adds daily, weekly, monthly, custom-range and lifetime totals from the same records", () => {
    const a = shift({ id: "a", idle_periods: [period("idle", "10:00", "10:15")] });
    const b: Shift = { ...shift({ id: "b" }), clock_in: at("09:00", "2026-12-10"), clock_out: at("13:00", "2026-12-10"), breaks: [], idle_periods: [{ ...period("idle", "10:00", null), started_at: at("10:00", "2026-12-10"), ended_at: at("10:30", "2026-12-10"), status: "complete" }, { ...period("away", "11:00", null), started_at: at("11:00", "2026-12-10"), ended_at: at("11:20", "2026-12-10"), status: "complete" }] };
    const rows = dailyRows([a, b], "2026-12-01", "2026-12-31", Date.parse(at("23:00", "2026-12-11")));
    expect(sumDays(rows, "2026-12-08", "2026-12-08").idle).toBe(15 * M);            // a day
    expect(sumDays(rows, "2026-12-07", "2026-12-13")).toMatchObject({ idle: 45 * M, away: 20 * M, working: 11 * H + 30 * M, monitored: 11 * H + 30 * M }); // the week
    expect(sumDays(rows, "2026-12-01", "2026-12-31").idle).toBe(45 * M);            // the month
    expect(sumDays(rows, "2026-12-09", "2026-12-10").idle).toBe(30 * M);            // chosen dates
    const life = lifetimeSummary([a, b], [], Date.parse(at("23:00", "2026-12-11")));
    expect(life.idle).toMatchObject({ idle: 45 * M, away: 20 * M });
    expect(life.total.working).toBe(11 * H + 30 * M);                                 // lifetime hours are untouched
  });
  it("keeps idle figures per person, so one person's idle time never enters another's", () => {
    const mine = shift({ idle_periods: [period("idle", "10:00", "10:15")] }), theirs = shift({ id: "s2", staff_id: "u2" });
    const rows = dailyRows([mine, theirs], "2026-12-08", "2026-12-08", NOW);
    expect(sumDays(rows, "2026-12-08", "2026-12-08", "u2").idle).toBe(0);
    expect(sumDays(rows, "2026-12-08", "2026-12-08", "u1").idle).toBe(15 * M);
  });
});

describe("when an idle or away period begins and ends", () => {
  const T = 180_000;
  const run = (events: IdleEvent[], start: IdleState = { phase: "active", since: 0 }) => { let state = start; const out: IdleCommand[] = []; for (const e of events) { const r = idleStep(state, e, T); state = r.state; out.push(...r.commands); } return { state, out }; };
  it("begins at the exact threshold moment, not at the last interaction, and ends at the moment of return", () => {
    const { out } = run([{ type: "activity", at: 10_000 }, { type: "tick", at: 100_000 }, { type: "tick", at: 195_000 }, { type: "activity", at: 400_000 }]);
    expect(out).toEqual([{ op: "begin", kind: "idle", at: 190_000 }, { op: "end", at: 400_000 }]); // 10s + 3 min; the countdown is not idle
  });
  it("resets the countdown on every interaction", () => {
    const { out, state } = run([{ type: "tick", at: 170_000 }, { type: "activity", at: 175_000 }, { type: "tick", at: 300_000 }]);
    expect(out).toEqual([]);
    expect(state).toEqual({ phase: "active", since: 175_000 });
  });
  it("records nothing for a short trip to another tab", () => {
    const { out, state } = run([{ type: "hidden", at: 20_000 }, { type: "tick", at: 100_000 }, { type: "visible", at: 150_000 }]);
    expect(out).toEqual([]);
    expect(state).toEqual({ phase: "active", since: 150_000 }); // monitoring resumes from the return
  });
  it("marks more than the threshold in the background as away, from that mark, never as idle", () => {
    const { out } = run([{ type: "hidden", at: 20_000 }, { type: "tick", at: 260_000 }, { type: "visible", at: 900_000 }]);
    expect(out).toEqual([{ op: "begin", kind: "away", at: 200_000 }, { op: "end", at: 900_000 }]);
  });
  it("ends an idle period when the staff area goes to the background, so idle and away never overlap", () => {
    const { out } = run([{ type: "tick", at: 200_000 }, { type: "hidden", at: 500_000 }, { type: "tick", at: 700_000 }, { type: "visible", at: 800_000 }]);
    expect(out).toEqual([{ op: "begin", kind: "idle", at: 180_000 }, { op: "end", at: 500_000 }, { op: "begin", kind: "away", at: 680_000 }, { op: "end", at: 800_000 }]);
    let open = 0; for (const c of out) { open += c.op === "begin" ? 1 : -1; expect(open).toBeLessThanOrEqual(1); }
  });
  it("never produces a clock-out or any command other than begin and end", () => {
    const { out } = run([{ type: "tick", at: 10 * 3600_000 }, { type: "tick", at: 20 * 3600_000 }]);
    expect(out).toEqual([{ op: "begin", kind: "idle", at: T }]);
  });
  it("follows a configurable threshold", () => {
    expect(idleStep({ phase: "active", since: 0 }, { type: "tick", at: 299_000 }, 300_000).commands).toEqual([]);
    expect(idleStep({ phase: "active", since: 0 }, { type: "tick", at: 300_000 }, 300_000).commands).toEqual([{ op: "begin", kind: "idle", at: 300_000 }]);
  });
});

describe("the updated monitoring notice", () => {
  const v2 = monitoringNoticeV2(180), text = [...v2.recorded, ...(v2.calculation ?? []), ...v2.never, ...v2.access, v2.meaning].join(" ");
  it("says exactly what is detected and how idle time is calculated", () => {
    for (const word of ["mouse movement", "click", "key press", "scrolling", "touch", "background", "3 minutes"]) expect(text).toContain(word);
    expect(text).toMatch(/Calculated active time = recorded shift time − confirmed idle time/);
    expect(text).toMatch(/Away \/ unverified time is shown separately/);
    expect(text).toMatch(/flagged as incomplete/);
  });
  it("promises no deduction and no automatic clock-out", () => {
    expect(text).toMatch(/never automatically reduce your recorded hours or compensation/);
    expect(text).toMatch(/nobody is ever clocked out because of inactivity/);
    expect(text).toMatch(/not proof that work was or was not done/);
    expect(text).toMatch(/keys you press/);
  });
  it("shows the threshold in force", () => { expect(monitoringNoticeV2(300).recorded.join(" ")).toContain("5 minutes"); });
  it("is shown only for the version the database asks for, so nobody acknowledges text they did not see", () => {
    expect(monitoringNotice(1)?.version).toBe(1);
    expect(monitoringNotice(undefined)?.version).toBe(1);
    expect(monitoringNotice(2, 180)?.version).toBe(2);
    expect(monitoringNotice(3)).toBeNull();
    expect(TIMESHEET_POLICY_VERSION).toBe(2);
  });
});
