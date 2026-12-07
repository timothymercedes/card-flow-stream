// Server side of staff timesheets. Every call runs a database function as the signed-in caller, which
// decides from the verified sign-in and the current role what that person may see or do.
type Rpc = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };
/** Messages the database functions raise on purpose; anything else is hidden behind a plain sentence. */
const KNOWN = ["Sign in required", "Staff access required", "Owner access required", "Acknowledge the monitoring notice before clocking in", "Read the current monitoring notice first", "You are already clocked in",
  "You are not clocked in", "Clock in before starting a break", "You are already on a break", "You are not on a break", "Explain the correction in a sentence", "The end must be after the start",
  "A correction cannot be in the future", "A shift cannot be longer than 24 hours", "That shift is not yours", "Clock out before asking for a correction", "A correction for this shift is already waiting",
  "Correction not found", "This correction was already decided", "Say why the correction is rejected", "The corrected times overlap another shift", "Shift not found",
  "You cannot decide your own correction", "Reviewer access required", "Only the Owner decides staff corrections", "An Owner cannot review Owner corrections", "The reviewer must be an Admin", "Staff member not found"];
export type TimeCall<T> = { installed: boolean; data: T | null; error: string | null };

export async function timeRpc<T>(db: unknown, fn: string, args?: Record<string, unknown>): Promise<TimeCall<T>> {
  const { data, error } = await (db as Rpc).rpc(fn, args);
  // PostgREST's "no such function": the timesheet records have not been added to the database yet.
  if (error?.code === "PGRST202") return { installed: false, data: null, error: null };
  if (error) return { installed: true, data: null, error: (KNOWN.find((m) => (error.message ?? "").includes(m)) ?? "This could not be completed. Nothing was changed") + "." };
  return { installed: true, data: data as T, error: null };
}
export async function withUsernames<T extends { staff_id: string; username?: string | null }>(db: unknown, rows: T[]): Promise<T[]> {
  const ids = [...new Set(rows.map((r) => r.staff_id))];
  if (!ids.length) return rows;
  const names = await (db as { from(t: string): { select(c: string): { in(c: string, v: string[]): PromiseLike<{ data: { id: string; username: string | null }[] | null }> } } }).from("profiles").select("id,username").in("id", ids);
  const by = new Map((names.data ?? []).map((p) => [p.id, p.username]));
  return rows.map((r) => ({ ...r, username: by.get(r.staff_id) ?? null }));
}
