// The idle reports as people see them, rendered from invented sample shifts. With IDLE_PREVIEW_OUT set, the same
// render is written to a page for review screenshots; nothing here reads or writes any database.
import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, writeFileSync } from "node:fs";
import { dailyRows, type IdlePeriod, type Person, type Shift } from "@/lib/staffTimesheet";
import { monitoringNoticeV2 } from "@/lib/staffIdle";

const state = vi.hoisted(() => ({ status: {} as Record<string, unknown>, lifetime: null as unknown }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "owner" }, loading: false }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: state.status, isPending: false }), useQueryClient: () => ({ invalidateQueries: async () => undefined }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/staffTimesheet.functions", () => ({ getTimesheetStatus: async () => state.status, setIdleThreshold: async () => ({ ok: true, error: null }) }));
vi.mock("@/hooks/useStaffHours", () => ({ useLifetimeHours: () => ({ data: state.lifetime, isPending: false }) }));
vi.mock("@/components/admin/StaffActivityReporter", () => ({ TIME_STATUS_KEY: (id: string | undefined) => ["timesheet-status", id] }));
vi.mock("@/components/UserAvatar", () => ({ UserAvatar: ({ ariaLabel }: { ariaLabel?: string }) => createElement("span", { "aria-label": ariaLabel, className: "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold" }, (ariaLabel ?? "?").slice(0, 1)) }));
const { IdleReport, ShiftIdle, TeamIdleReport, NoticeText } = await import("@/components/admin/IdleTimeParts");

const at = (hhmm: string, day = "2026-12-08") => { const [h, m] = hhmm.split(":").map(Number) as [number, number]; return new Date(Date.parse(`${day}T00:00:00Z`) + ((h + 5) * 60 + m) * 60_000).toISOString(); };
let n = 0;
const done = (kind: "idle" | "away", from: string, to: string, day?: string): IdlePeriod => ({ id: `p${++n}`, kind, started_at: at(from, day), ended_at: at(to, day), last_confirmed_at: at(to, day), status: "complete", end_reason: kind === "idle" ? "resumed" : "returned", flag_reason: null, threshold_seconds: 180 });
const shift = (id: string, staff: string, day: string, extra: Partial<Shift> = {}): Shift => ({ id, staff_id: staff, staff_role: "admin", clock_in: at("09:00", day), clock_out: at("17:00", day), recorded_clock_in: at("09:00", day), recorded_clock_out: at("17:00", day), corrected: false, from_correction: false,
  breaks: [{ started_at: at("12:00", day), ended_at: at("12:30", day) }], interaction_minutes: 0, no_interaction_minutes: 0, pending_correction: false, idle_monitored: true, idle_periods: [], ...extra });
const NOW = Date.parse(at("18:00")), TODAY = "2026-12-08", MONDAY = "2026-12-07", MONTH = "2026-12", BASE = "2025-12-01";
// The Owner's example: 9 to 5, a 30-minute break, 45 minutes idle.
const example = shift("s1", "a", TODAY, { idle_periods: [done("idle", "10:00", "10:20"), done("away", "11:00", "11:40"), done("idle", "14:00", "14:25")] });
const lost: IdlePeriod = { id: "lost", kind: "idle", started_at: at("15:00", MONDAY), ended_at: null, last_confirmed_at: at("15:06", MONDAY), status: "incomplete", end_reason: null, flag_reason: "session_lost", threshold_seconds: 180 };
const monday = shift("s0", "a", MONDAY, { idle_periods: [done("idle", "09:40", "09:55", MONDAY), lost] });
const other = shift("s2", "b", TODAY, { breaks: [], clock_out: at("13:00"), recorded_clock_out: at("13:00"), idle_periods: [done("idle", "10:00", "10:06")] });
const before = shift("s3", "c", MONDAY, { idle_monitored: false });
const rows = dailyRows([example, monday, other, before], BASE, TODAY, NOW);
const people: Person[] = [{ id: "a", username: "sample_admin", name: "Sample Admin (example)", avatar_url: null, role: "admin" }, { id: "b", username: "sample_moderator", name: "Sample Moderator", avatar_url: null, role: "moderator" }, { id: "c", username: "sample_support", name: "Sample Support", avatar_url: null, role: "support" }];
const html = (el: ReactElement) => renderToStaticMarkup(el);
const text = (el: ReactElement) => html(el).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const on = { installed: true, is_staff: true, is_owner: true, idle_threshold_seconds: 180 }, off = { installed: true, is_staff: true, is_owner: true };
const personal = () => createElement(IdleReport, { rows: rows.filter((r) => r.staff_id === "a"), staffId: null, today: TODAY, thisMonday: MONDAY, thisMonth: MONTH, baseFrom: BASE });
const team = () => createElement(TeamIdleReport, { rows, team: people, viewerId: "owner", today: TODAY, thisMonday: MONDAY, thisMonth: MONTH, baseFrom: BASE, onOpen: () => undefined });

describe("idle reports on the dashboards", () => {
  it("says idle tracking is off, collects nothing and shows the updated notice, until the database addition is approved", () => {
    state.status = off;
    const t = text(personal());
    expect(t).toContain("Idle tracking is not switched on yet");
    expect(t).toContain("How idle time is calculated");
    expect(t).not.toContain("Confirmed idle time 0h");
    expect(text(team())).toContain("Idle tracking is not switched on yet");
  });
  it("shows recorded shift time, idle, away and calculated active time separately on the personal timesheet", () => {
    state.status = on;
    const t = text(personal()); // this week: Monday and today
    expect(t).toContain("Recorded shift time 15h 00m");
    expect(t).toContain("Confirmed idle time 1h 00m");
    expect(t).toContain("Away / unverified 0h 40m");
    expect(t).toContain("Calculated active time 14h 00m");
    expect(t).toContain("1 period flagged for review");
    expect(t).toContain("never reduce recorded hours or compensation");
  });
  it("lists each idle and away period in the shift history, and leaves an unreported end empty", () => {
    const t = text(createElement(ShiftIdle, { shift: example, now: NOW }));
    expect(t).toContain("Shift time 7h 30m");
    expect(t).toContain("confirmed idle 0h 45m");
    expect(t).toContain("calculated active 6h 45m");
    expect(t).toContain("10:00 AM – 10:20 AM");
    const flagged = text(createElement(ShiftIdle, { shift: monday, now: NOW }));
    expect(flagged).toContain("end not recorded");
    expect(flagged).toContain("not counted");
    expect(text(createElement(ShiftIdle, { shift: before, now: NOW }))).toContain("Idle time was not collected for this shift");
  });
  it("gives the Owner a company total and a row per staff member, with a dash where nothing was monitored", () => {
    state.status = on;
    const page = html(team()), rowsOut = page.split('data-testid="team-idle-row"').slice(1).map((r) => r.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    expect(rowsOut).toHaveLength(3);
    expect(rowsOut[0]).toMatch(/Sample Admin.*15h 00m.*1h 00m.*0h 40m.*14h 00m.*6\.7%/);
    expect(rowsOut[1]).toMatch(/Sample Moderator.*4h 00m.*0h 06m.*3h 54m.*2\.5%/);
    expect(rowsOut[2]).toMatch(/Sample Support.*7h 30m.*—.*—.*—/);
    expect(text(team())).toContain("Inactivity threshold: 3 minutes");
  });
});

if (process.env["IDLE_PREVIEW_OUT"]) {
  it("writes the review page", () => {
    state.status = on;
    const card = (title: string, body: string) => `<h2 class="mt-8 mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">${title}</h2>${body}`;
    const shiftRow = (s: Shift, label: string) => `<div class="mb-3 rounded-xl border border-border p-3"><p class="mb-1 text-sm font-bold">${label}</p>${html(createElement(ShiftIdle, { shift: s, now: NOW }))}</div>`;
    const body = [
      `<p class="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm font-semibold">Sample data for review. These are invented accounts and invented shifts, rendered by the real dashboard components. Nothing here is a real record and nothing was written to any database.</p>`,
      card("Personal timesheet: idle and active time (this week)", html(personal())),
      card("Personal timesheet: shift history rows", `<div class="pb-panel p-4">${shiftRow(example, "Tue, Dec 8 · the 9-to-5 example")}${shiftRow(monday, "Mon, Dec 7 · one period never reported its end")}${shiftRow(before, "A shift recorded before idle tracking began")}</div>`),
      card("Owner dashboard: whole team", html(team())),
      card("Updated monitoring notice (version 2)", `<div class="pb-panel p-4">${html(createElement(NoticeText, { notice: monitoringNoticeV2(180) }))}</div>`),
    ].join("");
    const dir = process.env["IDLE_PREVIEW_OUT"]!; mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/index.html`, `<!doctype html><html lang="en" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="http://localhost:8080/src/styles.css?direct"></head><body class="bg-background text-foreground"><main class="mx-auto max-w-7xl px-4 py-6"><h1 class="text-2xl font-black">Staff Time Tracking — idle time</h1>${body}</main></body></html>`);
  });
}
