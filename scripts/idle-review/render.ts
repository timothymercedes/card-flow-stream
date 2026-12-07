// Review-only screenshot renderer: actual report components with mocked reads and invented sample data.
// Run with IDLE_PREVIEW_OUT=/tmp/browser/idle-preview bun scripts/idle-review/render.ts. No database access.
import { mock } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, writeFileSync } from "node:fs";
import { dailyRows, type IdlePeriod, type Person, type Shift } from "@/lib/staffTimesheet";
import { monitoringNoticeV2 } from "@/lib/staffIdle";

const state = { status: {} as Record<string, unknown>, lifetime: null as unknown };
mock.module("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "owner" }, loading: false }) }));
mock.module("@tanstack/react-query", () => ({ useQuery: () => ({ data: state.status, isPending: false }), useQueryClient: () => ({ invalidateQueries: async () => undefined }) }));
mock.module("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
mock.module("@/lib/staffTimesheet.functions", () => ({ getTimesheetStatus: async () => state.status, getCompanyIdleLifetime: async () => ({ rows: [], error: null, truncated: false }), setIdleThreshold: async () => ({ ok: true, error: null }) }));
mock.module("@/hooks/useStaffHours", () => ({ useLifetimeHours: () => ({ data: state.lifetime, isPending: false }) }));
mock.module("@/components/admin/StaffActivityReporter", () => ({ TIME_STATUS_KEY: (id: string | undefined) => ["timesheet-status", id] }));
mock.module("@/components/UserAvatar", () => ({ UserAvatar: ({ ariaLabel }: { ariaLabel?: string }) => createElement("span", { "aria-label": ariaLabel, className: "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold" }, (ariaLabel ?? "?").slice(0, 1)) }));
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

if (process.env["IDLE_PREVIEW_OUT"]) {
  {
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
    const dir = process.env["IDLE_PREVIEW_OUT"]; if (!dir) throw new Error("Missing review destination"); mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/index.html`, `<!doctype html><html lang="en" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="http://localhost:8080/src/styles.css?direct"></head><body class="bg-background text-foreground"><main class="mx-auto max-w-7xl px-4 py-6"><h1 class="text-2xl font-black">Staff Time Tracking — idle time</h1>${body}</main></body></html>`);
  }
}
