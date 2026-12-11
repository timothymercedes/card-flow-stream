// Server side of staff timesheets. Every call runs a database function as the signed-in caller, which
// decides from the verified sign-in and the current role what that person may see or do.
type Rpc = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };
/** Messages the database functions raise on purpose; anything else is hidden behind a plain sentence. */
const KNOWN = ["Sign in required", "Staff access required", "Owner access required", "Acknowledge the monitoring notice before clocking in", "Read the current monitoring notice first", "You are already clocked in",
  "You are not clocked in", "Clock in before starting a break", "You are already on a break", "You are not on a break", "Explain the correction in a sentence", "The end must be after the start",
  "A correction cannot be in the future", "A shift cannot be longer than 24 hours", "That shift is not yours", "Clock out before asking for a correction", "A correction for this shift is already waiting",
  "Correction not found", "This correction was already decided", "Say why the correction is rejected", "The corrected times overlap another shift", "Shift not found",
  "Choose a threshold between 1 and 60 minutes", "Choose an idle time between 1 and 60 minutes", "The away time must be longer than the idle time and at most 2 hours", "The reminder must come at or after the away time and within 4 hours",
  "Explain what you were doing (at least 10 characters)", "That record was not found on your timesheet", "That record is still in progress", "You have already explained this record", "That explanation was not found", "That explanation has already been answered", "You cannot decide your own explanation", "You cannot decide your own correction", "Reviewer access required", "Only the Owner decides staff corrections", "An Owner cannot review Owner corrections", "The reviewer must be an Admin", "Staff member not found"];
export type TimeCall<T> = { installed: boolean; data: T | null; error: string | null };

export async function timeRpc<T>(db: unknown, fn: string, args?: Record<string, unknown>): Promise<TimeCall<T>> {
  const { data, error } = await (db as Rpc).rpc(fn, args);
  // PostgREST's "no such function": the timesheet records have not been added to the database yet.
  if (error?.code === "PGRST202") return { installed: false, data: null, error: null };
  if (error) return { installed: true, data: null, error: (KNOWN.find((m) => (error.message ?? "").includes(m)) ?? "This could not be completed. Nothing was changed") + "." };
  return { installed: true, data: data as T, error: null };
}
type ProfileRow = { id: string; username: string | null; full_name: string | null; avatar_url: string | null };
type ProfileDb = { from(t: string): { select(c: string): { in(c: string, v: string[]): PromiseLike<{ data: ProfileRow[] | null }> } } };
/** Current name and picture for account ids. The id stays the identity; a username is only ever a label. */
export async function loadProfiles(db: unknown, ids: string[]): Promise<Map<string, ProfileRow>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const res = await (db as ProfileDb).from("profiles").select("id,username,full_name,avatar_url").in("id", unique);
  return new Map((res.data ?? []).map((p) => [p.id, p]));
}
export async function withUsernames<T extends { staff_id: string; username?: string | null; name?: string | null; avatar_url?: string | null }>(db: unknown, rows: T[]): Promise<T[]> {
  const by = await loadProfiles(db, rows.map((r) => r.staff_id));
  return rows.map((r) => { const p = by.get(r.staff_id); return { ...r, username: p?.username ?? null, name: p?.full_name ?? null, avatar_url: p?.avatar_url ?? null }; });
}
/** Owner view: the username of whoever decided each correction. */
export async function withDeciders<T extends { decided_by?: string | null; decider_username?: string | null }>(db: unknown, rows: T[]): Promise<T[]> {
  const by = await loadProfiles(db, rows.flatMap((r) => r.decided_by ? [r.decided_by] : []));
  return rows.map((r) => ({ ...r, decider_username: r.decided_by ? by.get(r.decided_by)?.username ?? null : null }));
}
/** Calendar-month pieces of an inclusive day range, so one long report never runs into a single read's row limit. */
export function monthChunks(fromDay: string, toDay: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let from = fromDay; from <= toDay;) {
    const next = new Date(`${from.slice(0, 7)}-01T12:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
    const first = next.toISOString().slice(0, 10), end = new Date(`${first}T12:00:00Z`); end.setUTCDate(end.getUTCDate() - 1);
    const last = end.toISOString().slice(0, 10);
    out.push({ from, to: last < toDay ? last : toDay }); from = first;
  }
  return out;
}

/**
 * Account actions already kept in the audit history (audit_logs and admin_action_log) for one account: how many and
 * the first and last date. They show the account was used, never how long anyone worked. Call only after the
 * caller is verified as that account or as the Owner; the privileged read returns counts and dates only.
 */
export async function priorAccountActivity(staffId: string): Promise<{ actions: number; first: string | null; last: string | null } | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as { from(t: string): { select(c: string, o?: { count: "exact"; head?: boolean }): { eq(c: string, v: string): { order(c: string, o: { ascending: boolean }): { limit(n: number): PromiseLike<{ data: { created_at: string }[] | null; error: unknown }> } } & PromiseLike<{ count: number | null; error: unknown }> } } };
  const one = async (table: string, col: string) => {
    const [count, first, last] = await Promise.all([
      db.from(table).select("id", { count: "exact", head: true }).eq(col, staffId),
      db.from(table).select("created_at").eq(col, staffId).order("created_at", { ascending: true }).limit(1),
      db.from(table).select("created_at").eq(col, staffId).order("created_at", { ascending: false }).limit(1),
    ]);
    if (count.error || first.error || last.error) return null;
    return { actions: count.count ?? 0, first: first.data?.[0]?.created_at ?? null, last: last.data?.[0]?.created_at ?? null };
  };
  const parts = await Promise.all([one("audit_logs", "actor_id"), one("admin_action_log", "admin_id")]);
  if (parts.some((p) => !p)) return null;
  const ok = parts as { actions: number; first: string | null; last: string | null }[];
  const dates = (k: "first" | "last") => ok.map((p) => p[k]).filter((d): d is string => !!d).sort();
  return { actions: ok.reduce((n, p) => n + p.actions, 0), first: dates("first")[0] ?? null, last: dates("last").at(-1) ?? null };
}
