// Server side of personal staff codes. Every check runs inside database functions as the signed-in
// caller, so the account, its current role and its session are read from the verified sign-in, never
// from the browser. The code itself is passed straight through and is never logged or returned.
import type { StaffCodeResult, StaffCodeStatus } from "./staffCode";

type Rpc = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> };
/** PostgREST's "no such function": the personal-code records have not been added to the database yet. */
const notInstalled = (e: { code?: string } | null) => e?.code === "PGRST202";

export async function readStaffCodeStatus(db: unknown): Promise<StaffCodeStatus> {
  const { data, error } = await (db as Rpc).rpc("staff_code_status");
  if (notInstalled(error)) return { installed: false };
  // Any other failure is treated as locked: an error must never open the staff area.
  if (error || !data || typeof data !== "object") return { installed: true, is_staff: true, has_code: true, unlocked: false };
  return { installed: true, ...(data as object) } as StaffCodeStatus;
}

/**
 * For staff server operations: passes while personal codes are not installed (behaviour unchanged),
 * and once they are, only for a session that has entered its own code and still holds a staff role.
 */
export async function assertStaffCodeUnlocked(db: unknown): Promise<void> {
  const { data, error } = await (db as Rpc).rpc("staff_code_unlocked");
  if (notInstalled(error)) return;
  if (error || data !== true) throw new Error("Enter your staff authorization code to continue.");
}

export async function callStaffCode(db: unknown, fn: "staff_code_set" | "staff_code_verify" | "staff_code_recover" | "staff_code_request_reset", args?: Record<string, unknown>): Promise<StaffCodeResult> {
  const { data, error } = await (db as Rpc).rpc(fn, args);
  if (error) {
    const text = error.message ?? "";
    const known = ["Staff access required", "Sign in again to continue", "Sign in required"].find((m) => text.includes(m));
    return { ok: false, reason: "unavailable", ...(known ? { message: known + "." } : {}) };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  if (r["ok"] === true) return { ok: true };
  return { ok: false, reason: (r["reason"] as never) ?? "unavailable", ...(typeof r["message"] === "string" ? { message: r["message"] } : {}),
    ...(typeof r["locked_until"] === "string" ? { locked_until: r["locked_until"] } : {}), ...(typeof r["tries_before_lock"] === "number" ? { tries_before_lock: r["tries_before_lock"] } : {}) };
}

export async function ownerStaffCodeCall<T>(db: unknown, fn: "staff_code_overview" | "staff_code_events" | "staff_code_owner_reset" | "staff_code_reset_requests" | "staff_code_owner_decide_reset", args?: Record<string, unknown>): Promise<{ installed: boolean; data: T | null; error: string | null }> {
  const { data, error } = await (db as Rpc).rpc(fn, args);
  if (notInstalled(error)) return { installed: false, data: null, error: null };
  if (error) {
    const known = ["Owner access required", "Enter your authorization code first", "Give a short reason for the reset", "To replace your own code, use Forgot code", "That account has no staff role", "That request is no longer waiting"].find((m) => (error.message ?? "").includes(m));
    return { installed: true, data: null, error: known ?? "This could not be completed." };
  }
  return { installed: true, data: data as T, error: null };
}
