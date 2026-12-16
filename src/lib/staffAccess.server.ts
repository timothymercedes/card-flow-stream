// Server side of reason-gated staff access. Every call runs as the signed-in staff member, so the database
// sees their identity and sign-in session and decides; this file never opens anything by itself.
import type { StaffAccessCategory } from "./staffAccess";

type Caller = { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
export type AccessOpened = { ok: true; session: string; visits: number; expiresAt: string; role: string } | { ok: false; reason: string };
export type AccessState = { active: true; expiresAt: string; category: string; targetUserId: string | null; targetRef: string; reason: string } | { active: false; reason: string };

export async function openStaffAccess(caller: Caller, category: StaffAccessCategory, targetUserId: string | null, targetRef: string, reason: string): Promise<AccessOpened> {
  const { data, error } = await caller.rpc("staff_access_open", { _category: category, _target: targetUserId, _target_ref: targetRef, _reason: reason });
  const d = data as { ok?: boolean; session?: string; visits?: number; expires_at?: string; role?: string; reason?: string } | null;
  // No answer means no record was written, so nothing may be shown.
  if (error || !d) return { ok: false, reason: "unrecorded" };
  if (d.ok !== true || !d.session || !d.expires_at) return { ok: false, reason: d.reason ?? "unrecorded" };
  return { ok: true, session: d.session, visits: Number(d.visits ?? 1), expiresAt: d.expires_at, role: d.role ?? "" };
}

export async function checkStaffAccess(caller: Caller, session: string, touch = true): Promise<AccessState> {
  const { data, error } = await caller.rpc("staff_access_check", { _session: session, _touch: touch });
  const d = data as { active?: boolean; expires_at?: string; category?: string; target_user_id?: string | null; target_ref?: string; reason?: string } | null;
  if (error || !d) return { active: false, reason: "not_found" };
  if (d.active !== true || !d.expires_at) return { active: false, reason: d.reason ?? "not_found" };
  return { active: true, expiresAt: d.expires_at, category: d.category ?? "", targetUserId: d.target_user_id ?? null, targetRef: d.target_ref ?? "", reason: d.reason ?? "" };
}

export async function endStaffAccess(caller: Caller, session: string | null, why: "manual" | "signed_out"): Promise<boolean> {
  const { data, error } = await caller.rpc("staff_access_end", { _session: session, _why: why });
  return !error && data === true;
}
