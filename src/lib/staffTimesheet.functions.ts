import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadProfiles, monthChunks, priorAccountActivity, timeRpc, withDeciders, withUsernames } from "./staffTimesheet.server";
import { easternDate } from "./easternReporting";
import { dailyRows, dayRange, inactivitySessions, isTestRecord, lifetimeSummary, shiftTotals, splitTestShifts, STAFF_ROLES, TIME_TRACKING_FIRST_DAY, type ActivitySettings, type InactivitySession, type LiveState, type Correction, type Lifetime, type RoleAssignment, type DayRow, type Person, type Reviewer, type Shift, type TimeStatus } from "./staffTimesheet";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = z.object({ from: z.string().datetime(), to: z.string().datetime() }).strict();

export const getTimesheetStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TimeStatus> => {
    const res = await timeRpc<Record<string, unknown>>(context.supabase, "staff_time_status");
    if (!res.installed) return { installed: false };
    if (res.error || !res.data) throw new Error(res.error ?? "Your timesheet could not be loaded.");
    return { installed: true, ...res.data } as TimeStatus;
  });

const ACTIONS = { acknowledge: "staff_time_acknowledge", clock_in: "staff_clock_in", clock_out: "staff_clock_out", break_start: "staff_break_start", break_end: "staff_break_end" } as const;
export const timesheetAction = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ action: z.enum(["acknowledge", "clock_in", "clock_out", "break_start", "break_end"]), version: z.number().int().optional() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, ACTIONS[data.action], data.action === "acknowledge" ? { _version: data.version ?? 0 } : undefined);
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Timesheets are not switched on yet." };
  });


/**
 * Sent about once a minute by every open management tab: "connected", and whether anything was clicked, tapped or
 * typed there since the last report. The database works out the status, disconnections and the reminder from it.
 * Until activity status is in the database this falls back to the older yes-or-no minute report.
 */
export const reportPresence = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ session: z.string().uuid(), interacted: z.boolean(), visible: z.boolean() }).strict().parse(input))
  .handler(async ({ data, context }): Promise<{ installed: boolean; remind: boolean; live: LiveState | null }> => {
    const res = await timeRpc<{ recorded?: boolean; remind?: boolean; live?: LiveState }>(context.supabase, "staff_presence_beat", { _session: data.session, _interacted: data.interacted, _visible: data.visible });
    if (res.installed) return { installed: true, remind: res.data?.remind === true, live: res.data?.live ?? null };
    if (data.visible) await timeRpc<boolean>(context.supabase, "staff_activity_ping", { _interacted: data.interacted });
    return { installed: false, remind: false, live: null };
  });

/** Idle and away periods reported by the staff area. The database decides whether anything is recorded and stamps its own clock. */
export const reportIdle = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ op: z.enum(["begin", "confirm", "end"]), kind: z.enum(["idle", "away"]).optional(), session: z.string().uuid(), secondsAgo: z.number().int().min(0).max(31_536_000).optional(), eventAt: z.string().datetime().optional() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = data.op === "confirm" ? await timeRpc<unknown>(context.supabase, "staff_idle_confirm", { _session: data.session })
      : data.op === "begin" ? await beginInactivity(context.supabase, { _kind: data.kind ?? "idle", _session: data.session, _seconds_ago: data.secondsAgo ?? 0, _event_at: data.eventAt ?? null })
      : await timeRpc<unknown>(context.supabase, "staff_idle_end", { _session: data.session, _seconds_ago: data.secondsAgo ?? 0, _event_at: data.eventAt ?? null });
    const reason = res.data && typeof res.data === "object" && "reason" in res.data ? String((res.data as { reason?: unknown }).reason ?? "") : "";
    return { installed: res.installed, ok: res.installed && !res.error, /** The person is working on another tab or device, so nothing was recorded. */ activeElsewhere: reason === "active_elsewhere" };
  });
/** The newer entry point also checks for activity on another tab or device; before it exists the earlier one is used. */
async function beginInactivity(db: unknown, args: Record<string, unknown>) {
  const res = await timeRpc<unknown>(db, "staff_inactivity_begin", args);
  return res.installed ? res : timeRpc<unknown>(db, "staff_idle_begin", args);
}

/** Owner only (checked in the database): the idle, away and reminder times for records that begin from now on. */
export const setActivitySettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ idle: z.number().int().min(60).max(3600), away: z.number().int().min(120).max(7200), reminder: z.number().int().min(120).max(14400) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<ActivitySettings>(context.supabase, "owner_time_set_activity_settings", { _idle: data.idle, _away: data.away, _reminder: data.reminder });
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Activity status is not switched on yet.", settings: res.data };
  });

export type TeamLive = { installed: boolean; error: string | null; now: string; rows: (LiveState & { staff_id: string })[]; people: Person[] };
/** Owner only (refused by the database for anyone else): every staff member's status right now. */
export const getTeamLiveStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TeamLive> => {
    const res = await timeRpc<(LiveState & { staff_id: string })[]>(context.supabase, "owner_time_live_status");
    const base = { now: new Date().toISOString(), rows: [], people: [] };
    if (!res.installed) return { ...base, installed: false, error: null };
    if (res.error) return { ...base, installed: true, error: res.error };
    const rows = (res.data ?? []).filter((r) => !isTestRecord(r.staff_id));
    const roster = await context.supabase.from("user_roles").select("user_id, role").in("role", [...STAFF_ROLES]);
    const roles = new Map<string, string>();
    for (const r of roster.data ?? []) { const have = roles.get(r.user_id); if (!have || STAFF_ROLES.indexOf(r.role as typeof STAFF_ROLES[number]) < STAFF_ROLES.indexOf(have as typeof STAFF_ROLES[number])) roles.set(r.user_id, r.role); }
    const profiles = await loadProfiles(context.supabase, rows.map((r) => r.staff_id));
    return { ...base, installed: true, error: null, rows, people: rows.map((r) => { const p = profiles.get(r.staff_id); return { id: r.staff_id, username: p?.username ?? null, name: p?.full_name ?? null, avatar_url: p?.avatar_url ?? null, role: roles.get(r.staff_id) ?? null }; }) };
  });

export type SessionRow = InactivitySession & { shift_clock_in: string; shift_clock_out: string | null };
export type SessionList = { installed: boolean; error: string | null; truncated: boolean; sessions: SessionRow[]; breaks: { staff_id: string; started_at: string; ended_at: string | null }[]; shifts: { id: string; staff_id: string; clock_in: string; clock_out: string | null; working: number; monitored: boolean }[]; people: Person[] };
/**
 * Every inactivity record in a range of Eastern days, one row per stretch. With no staffId it is the caller's own;
 * "team" or another account goes through the Owner-only database read, which refuses everyone else first.
 */
export const getInactivitySessions = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ scope: z.enum(["mine", "team"]), staffId: z.string().uuid().optional(), from: day, to: day }).strict().refine((v) => v.from <= v.to && Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`) <= 400 * 86_400_000).parse(input))
  .handler(async ({ data, context }): Promise<SessionList> => {
    const team = data.scope === "team", fn = team ? "owner_time_shifts" : "staff_time_my_shifts", limit = team ? 2000 : 400, now = Date.now();
    const base = { truncated: false, sessions: [], breaks: [], shifts: [], people: [] };
    const parts = await Promise.all(monthChunks(data.from, data.to).map((c) => { const r = dayRange(c.from, c.to); return timeRpc<Shift[]>(context.supabase, fn, { _from: r.from, _to: r.to }); }));
    if (parts.some((p) => !p.installed)) return { ...base, installed: false, error: null };
    const failed = parts.find((p) => p.error);
    if (failed) return { ...base, installed: true, error: failed.error };
    const whole = dayRange(data.from, data.to), from = Date.parse(whole.from), to = Date.parse(whole.to);
    const shifts = [...new Map(parts.flatMap((p) => p.data ?? []).filter((s) => !isTestRecord(s.staff_id) && (!data.staffId || s.staff_id === data.staffId)).map((s) => [s.id, s])).values()];
    const sessions = shifts.flatMap((s) => inactivitySessions(s, now).filter((x) => Date.parse(x.started_at) >= from && Date.parse(x.started_at) < to).map((x) => ({ ...x, shift_clock_in: s.clock_in, shift_clock_out: s.clock_out })))
      .sort((a, b) => a.started_at.localeCompare(b.started_at));
    const profiles = await loadProfiles(context.supabase, [...new Set(shifts.map((s) => s.staff_id))]);
    return { installed: true, error: null, truncated: parts.some((p) => (p.data?.length ?? 0) >= limit), sessions,
      breaks: shifts.flatMap((s) => s.breaks.map((b) => ({ staff_id: s.staff_id, ...b }))),
      shifts: shifts.map((s) => ({ id: s.id, staff_id: s.staff_id, clock_in: s.clock_in, clock_out: s.clock_out, working: shiftTotals(s, now).working, monitored: !!s.idle_monitored })),
      people: [...profiles.entries()].map(([id, p]) => ({ id, username: p.username ?? null, name: p.full_name ?? null, avatar_url: p.avatar_url ?? null, role: null })) };
  });

/** A staff member's own explanation of one of their inactivity records. The record itself never changes. */
export const explainInactivity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ periodId: z.string().uuid(), reason: z.string().trim().min(10).max(1000) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<{ status?: string }>(context.supabase, "staff_idle_request_review", { _period: data.periodId, _reason: data.reason });
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Activity records are not switched on yet.", status: res.data?.status ?? null };
  });

export type ExplanationRow = { id: string; period_id: string; staff_id: string; reason: string; status: string; decided_at: string | null; decision_note: string | null; created_at: string; kind: string; started_at: string; ended_at: string | null; username?: string | null; name?: string | null; avatar_url?: string | null };
/** Owner only: the explanations staff have written, newest first. */
export const getInactivityExplanations = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ status: z.enum(["pending", "accepted", "declined", "noted", "all"]) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<ExplanationRow[]>(context.supabase, "owner_idle_reviews", { _status: data.status === "all" ? null : data.status });
    if (!res.installed || res.error) return { installed: res.installed, error: res.error, rows: [] as ExplanationRow[] };
    return { installed: true, error: null, rows: await withUsernames(context.supabase, (res.data ?? []).filter((r) => !isTestRecord(r.staff_id))) };
  });
export const decideInactivityExplanation = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), accept: z.boolean(), note: z.string().max(1000).optional() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, "owner_idle_review_decide", { _review: data.id, _accept: data.accept, _note: data.note ?? null });
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Activity records are not switched on yet." };
  });

export const getMyTimesheet = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => range.parse(input))
  .handler(async ({ data, context }) => {
    const [shifts, corrections] = await Promise.all([
      timeRpc<Shift[]>(context.supabase, "staff_time_my_shifts", { _from: data.from, _to: data.to }),
      timeRpc<Correction[]>(context.supabase, "staff_time_my_corrections"),
    ]);
    return { installed: shifts.installed, error: shifts.error ?? corrections.error, shifts: shifts.data ?? [], corrections: corrections.data ?? [] };
  });

export const requestTimeCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ shiftId: z.string().uuid().nullable(), start: z.string().datetime(), end: z.string().datetime(), reason: z.string().trim().min(10).max(500) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<string>(context.supabase, "staff_time_request_correction", { _shift: data.shiftId, _clock_in: data.start, _clock_out: data.end, _reason: data.reason });
    return { ok: res.installed && !res.error, error: res.error };
  });

/** Owner only (checked in the database): every staff member's shifts in the range and every correction request, decided or not. */
export const getOwnerTimesheets = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => range.parse(input))
  .handler(async ({ data, context }) => {
    const [shifts, all] = await Promise.all([
      timeRpc<Shift[]>(context.supabase, "owner_time_shifts", { _from: data.from, _to: data.to }),
      timeRpc<Correction[]>(context.supabase, "owner_time_corrections", { _status: null }),
    ]);
    const corrections = await withDeciders(context.supabase, await withUsernames(context.supabase, all.data ?? []));
    return { installed: shifts.installed, error: shifts.error ?? all.error, viewerId: context.userId,
      shifts: await withUsernames(context.supabase, shifts.data ?? []), corrections, pending: corrections.filter((c) => c.status === "pending") };
  });

/** The independent reviewer's list: the Owner's correction requests only. `available` is false until the reviewer step is in the database. */
export const getReviewQueue = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await timeRpc<Correction[]>(context.supabase, "staff_time_review_queue");
    return { available: res.installed, error: res.error, corrections: await withUsernames(context.supabase, res.data ?? []) };
  });
export const decideOwnerCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(500) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, "staff_time_review_decide", { _correction: data.id, _approve: data.approve, _note: data.note });
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Independent review is not switched on yet." };
  });

/** Owner only: who may decide the Owner's own corrections, past appointments included. */
export const getTimeReviewers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await timeRpc<Reviewer[]>(context.supabase, "owner_time_reviewers");
    return { available: res.installed, error: res.error, reviewers: await withUsernames(context.supabase, res.data ?? []) };
  });
export const setTimeReviewer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ username: z.string().trim().min(2).max(64).optional(), userId: z.string().uuid().optional(), active: z.boolean() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    let id = data.userId ?? null;
    if (!id && data.username) {
      const found = await context.supabase.from("profiles").select("id").eq("username", data.username.replace(/^@/, "")).maybeSingle();
      id = found.data?.id ?? null;
    }
    if (!id) return { ok: false, error: "No account has that username." };
    const res = await timeRpc<unknown>(context.supabase, "owner_time_set_reviewer", { _user: id, _active: data.active });
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Independent review is not switched on yet." };
  });

export const decideTimeCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(500) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, "owner_time_decide", { _correction: data.id, _approve: data.approve, _note: data.note });
    return { ok: res.installed && !res.error, error: res.error };
  });

export type ShiftDetail = { shift: Shift; minutes: { minute: string; interacted: boolean }[]; work: { at: string; action: string; record: string | null }[] };
export const getOwnerShiftDetail = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<ShiftDetail>(context.supabase, "owner_time_shift_detail", { _shift: data.id });
    return { error: res.error, detail: res.data };
  });

export type HoursDaily = { installed: boolean; error: string | null; truncated: boolean; now: string; viewerId: string; rows: DayRow[];
  /** Team view only: the kept test records, apart from `rows` so they never enter a total. */ testRows: DayRow[]; people: Person[];
  /** Team view only: who is clocked in right now. */ open: { staff_id: string; since: string; on_break: boolean }[]; rosterIncomplete: boolean };
/**
 * Recorded hours per person and Eastern day. "mine" reads only the caller's own shifts; "team" is refused by the
 * database for anyone but the Owner, and only after that check passes are staff names and roles looked up.
 */
export const getHoursDaily = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ scope: z.enum(["mine", "team"]), from: day, to: day }).strict().refine((v) => v.from <= v.to && Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`) <= 400 * 86_400_000).parse(input))
  .handler(async ({ data, context }): Promise<HoursDaily> => {
    const team = data.scope === "team", fn = team ? "owner_time_shifts" : "staff_time_my_shifts", limit = team ? 2000 : 400;
    const now = Date.now(), base = { truncated: false, now: new Date(now).toISOString(), viewerId: context.userId, rows: [], testRows: [], people: [], open: [], rosterIncomplete: false };
    const parts = await Promise.all(monthChunks(data.from, data.to).map((c) => { const r = dayRange(c.from, c.to); return timeRpc<Shift[]>(context.supabase, fn, { _from: r.from, _to: r.to }); }));
    if (parts.some((p) => !p.installed)) return { ...base, installed: false, error: null };
    const failed = parts.find((p) => p.error);
    if (failed) return { ...base, installed: true, error: failed.error };
    const { real, test } = splitTestShifts([...new Map(parts.flatMap((p) => p.data ?? []).map((s) => [s.id, s])).values()]);
    const result: HoursDaily = { ...base, installed: true, error: null, truncated: parts.some((p) => (p.data?.length ?? 0) >= limit), rows: dailyRows(real, data.from, data.to, now), testRows: dailyRows(test, data.from, data.to, now) };
    const roles = new Map<string, string>();
    if (team) {
      // Reached only when the database accepted the caller as the Owner above.
      const current = await timeRpc<Shift[]>(context.supabase, fn, { _from: result.now, _to: new Date(now + 1000).toISOString() });
      result.open = (current.data ?? []).filter((s) => !s.clock_out && !isTestRecord(s.staff_id)).map((s) => ({ staff_id: s.staff_id, since: s.clock_in, on_break: s.breaks.some((b) => !b.ended_at) }));
      const roster = await context.supabase.from("user_roles").select("user_id, role").in("role", [...STAFF_ROLES]);
      result.rosterIncomplete = !!roster.error;
      for (const r of roster.data ?? []) { const have = roles.get(r.user_id); if (!have || STAFF_ROLES.indexOf(r.role as typeof STAFF_ROLES[number]) < STAFF_ROLES.indexOf(have as typeof STAFF_ROLES[number])) roles.set(r.user_id, r.role); }
    }
    const ids = team ? [...new Set([...roles.keys(), ...result.rows.map((r) => r.staff_id), ...result.testRows.map((r) => r.staff_id), ...result.open.map((o) => o.staff_id)])] : [context.userId];
    const profiles = await loadProfiles(context.supabase, ids);
    result.people = ids.map((id) => { const p = profiles.get(id); return { id, username: p?.username ?? null, name: p?.full_name ?? null, avatar_url: p?.avatar_url ?? null, role: roles.get(id) ?? null }; });
    return result;
  });

export type LifetimeHours = { installed: boolean; error: string | null; truncated: boolean; lifetime: Lifetime | null; assignments: RoleAssignment[]; rolesUnavailable: boolean;
  /** Audit-history actions by this account, all time: evidence the account was used, never hours. Null when it could not be read. */
  prior: { actions: number; first: string | null; last: string | null } | null; trackingStarted: string };
/**
 * Every recorded shift for one account since the time clock existed, added up for the lifetime report. With no
 * staffId it is the caller's own record; another account's record is read through the Owner-only database read,
 * which refuses everyone else before anything else is looked up.
 */
export const getLifetimeHours = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ staffId: z.string().uuid().optional() }).strict().parse(input))
  .handler(async ({ data, context }): Promise<LifetimeHours> => {
    const target = data.staffId ?? context.userId, team = target !== context.userId, fn = team ? "owner_time_shifts" : "staff_time_my_shifts", limit = team ? 2000 : 400;
    const now = Date.now(), base = { truncated: false, lifetime: null, assignments: [], rolesUnavailable: false, prior: null, trackingStarted: TIME_TRACKING_FIRST_DAY };
    const parts = await Promise.all(monthChunks(TIME_TRACKING_FIRST_DAY, easternDate(new Date(now))).map((c) => { const r = dayRange(c.from, c.to); return timeRpc<Shift[]>(context.supabase, fn, { _from: r.from, _to: r.to }); }));
    if (parts.some((p) => !p.installed)) return { ...base, installed: false, error: null };
    const failed = parts.find((p) => p.error);
    if (failed) return { ...base, installed: true, error: failed.error };
    // Reached only when the database accepted the caller as this account or as the Owner.
    const shifts = [...new Map(parts.flatMap((p) => p.data ?? []).filter((s) => s.staff_id === target && !isTestRecord(s.staff_id)).map((s) => [s.id, s])).values()];
    const roles = await context.supabase.from("user_roles").select("role, created_at").eq("user_id", target).in("role", [...STAFF_ROLES]);
    const assignments = (roles.data ?? []).map((r) => ({ role: r.role as string, assigned_at: r.created_at as string }));
    return { installed: true, error: null, truncated: parts.some((p) => (p.data?.length ?? 0) >= limit), lifetime: lifetimeSummary(shifts, assignments, now), assignments,
      rolesUnavailable: !!roles.error, prior: await priorAccountActivity(target), trackingStarted: TIME_TRACKING_FIRST_DAY };
  });

/** Owner-only lifetime idle reporting, independent of the dashboard's bounded chart window. No test shift enters these rows. */
export const getCompanyIdleLifetime = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const now = Date.now(), today = easternDate(new Date(now));
    const authorized = await timeRpc<Shift[]>(context.supabase, "owner_time_shifts", { _from: new Date(now).toISOString(), _to: new Date(now + 1).toISOString() });
    if (!authorized.installed || authorized.error) return { rows: [] as DayRow[], error: authorized.error ?? "Timesheets are not available.", truncated: false };
    const shifts = new Map<string, Shift>();
    let truncated = false;
    for (const chunk of monthChunks(TIME_TRACKING_FIRST_DAY, today)) {
      const range = dayRange(chunk.from, chunk.to);
      const part = await timeRpc<Shift[]>(context.supabase, "owner_time_shifts", { _from: range.from, _to: range.to });
      if (part.error || !part.installed) return { rows: [] as DayRow[], error: part.error ?? "Lifetime records could not be loaded.", truncated: false };
      if ((part.data?.length ?? 0) >= 2000) truncated = true;
      for (const shift of part.data ?? []) if (!isTestRecord(shift.staff_id)) shifts.set(shift.id, shift);
    }
    return { rows: dailyRows([...shifts.values()], TIME_TRACKING_FIRST_DAY, today, now), error: null, truncated };
  });
