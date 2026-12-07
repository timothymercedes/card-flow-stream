// Personal staff authorization codes: the rules shown on screen. The database functions in
// release-candidates/staff-codes are the authority; these mirror them so mistakes are caught before sending.
export const STAFF_CODE_MIN = 8;
export const STAFF_CODE_MAX = 72;
/** Wrong tries in a row -> minutes locked. Always temporary; the longest is one hour. */
export const STAFF_CODE_LOCK_LADDER = [{ tries: 3, minutes: 1 }, { tries: 4, minutes: 5 }, { tries: 5, minutes: 15 }, { tries: 6, minutes: 30 }, { tries: 7, minutes: 60 }] as const;
export const staffCodeLockMinutes = (failed: number) => (failed < 3 ? 0 : failed === 3 ? 1 : failed === 4 ? 5 : failed === 5 ? 15 : failed === 6 ? 30 : 60);

export function staffCodeProblem(code: string, confirm: string): string | null {
  if (code.length < STAFF_CODE_MIN) return `Use at least ${STAFF_CODE_MIN} characters.`;
  if (new TextEncoder().encode(code).length > STAFF_CODE_MAX) return `Use ${STAFF_CODE_MAX} characters or fewer.`;
  if (new Set([...code]).size < 4) return "Use at least 4 different characters.";
  if (code !== confirm) return "The two entries do not match.";
  return null;
}

/** `installed: false` means the personal-code records are not switched on yet; the staff area works as before. */
export type StaffCodeStatus =
  | { installed: false }
  | { installed: true; is_staff: boolean; role?: string; has_code?: boolean; was_reset?: boolean; locked_until?: string | null; unlocked?: boolean };
export type StaffCodeResult = { ok: true } | { ok: false; reason: "wrong" | "locked" | "no_code" | "invalid" | "reverify" | "unavailable"; message?: string; locked_until?: string | null; tries_before_lock?: number };

export function staffCodeFailureText(r: Extract<StaffCodeResult, { ok: false }>, now = Date.now()): string {
  if (r.reason === "locked" && r.locked_until) return `Too many wrong tries. Try again in ${lockWait(r.locked_until, now)}.`;
  if (r.reason === "wrong") return r.tries_before_lock ? `That code isn't right. ${r.tries_before_lock} more ${r.tries_before_lock === 1 ? "try" : "tries"} before a short pause.` : "That code isn't right.";
  if (r.reason === "no_code") return "You need to create your code first.";
  if (r.reason === "unavailable") return "The check could not be completed. Nothing was unlocked. Please try again.";
  return r.message || "That didn't work. Please try again.";
}
export function lockWait(until: string, now = Date.now()): string {
  const s = Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000));
  return s >= 90 ? `${Math.ceil(s / 60)} minutes` : s >= 60 ? "1 minute" : `${s} seconds`;
}
export type StaffCodeOverviewRow = { user_id: string; staff_role: string | null; has_code: boolean; was_reset: boolean; locked_until: string | null; set_at: string | null; username?: string | null };
