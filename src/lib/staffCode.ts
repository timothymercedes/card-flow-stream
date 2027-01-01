// Personal staff authorization codes: the rules shown on screen. The database functions in
// release-candidates/staff-codes are the authority; these mirror them so mistakes are caught before sending.
export const STAFF_CODE_LENGTH = 6;
const EASY_CODES = new Set(["123456", "234567", "345678", "456789", "567890", "012345", "654321", "765432", "876543", "987654", "098765", "543210"]);
/** Wrong tries in a row -> minutes locked. Always temporary; the longest is one hour. */
export const STAFF_CODE_LOCK_LADDER = [{ tries: 3, minutes: 1 }, { tries: 4, minutes: 5 }, { tries: 5, minutes: 15 }, { tries: 6, minutes: 30 }, { tries: 7, minutes: 60 }] as const;
export const staffCodeLockMinutes = (failed: number) => (failed < 3 ? 0 : failed === 3 ? 1 : failed === 4 ? 5 : failed === 5 ? 15 : failed === 6 ? 30 : 60);

/** A personal access code is exactly six digits, with at least three different ones and no simple run. */
export function staffCodeProblem(code: string, confirm: string): string | null {
  if (!/^[0-9]{6}$/.test(code)) return "Use exactly 6 digits.";
  if (new Set([...code]).size < 3) return "Use at least 3 different digits.";
  if (EASY_CODES.has(code)) return "Choose a code that is harder to guess.";
  if (code !== confirm) return "The two entries do not match.";
  return null;
}

/** `installed: false` means the personal-code records are not switched on yet; the staff area works as before. */
export type StaffCodeStatus =
  | { installed: false }
  | { installed: true; is_staff: boolean; role?: string; has_code?: boolean; was_reset?: boolean; reset_pending?: boolean; locked_until?: string | null; unlocked?: boolean };
/** Entry choice only; StaffCodeGate and server checks still enforce account, role and code. */
export function staffPortalEntry(status: StaffCodeStatus | null): "personal" | "authenticator" | "unavailable" {
  if (!status) return "unavailable";
  return status.installed ? "personal" : "authenticator";
}
/**
 * What the staff area shows for one account. A staff member who has no personal code yet keeps their role and
 * their portal tab and is shown the code setup screen; the staff area itself opens only once the code is unlocked.
 */
export function staffGateScreen(status: StaffCodeStatus | null): "open" | "create_code" | "enter_code" | "not_staff" | "closed" {
  if (!status) return "closed";
  if (!status.installed) return "open";
  if (!status.is_staff) return "not_staff";
  if (status.unlocked === true) return "open";
  return status.has_code ? "enter_code" : "create_code";
}
export type StaffCodeResult = { ok: true } | { ok: false; reason: "wrong" | "locked" | "no_code" | "invalid" | "reverify" | "owner_approval" | "pending" | "unavailable"; message?: string; locked_until?: string | null; tries_before_lock?: number };

export function staffCodeFailureText(r: Extract<StaffCodeResult, { ok: false }>, now = Date.now()): string {
  if (r.reason === "locked" && r.locked_until) return `Too many wrong tries. Try again in ${lockWait(r.locked_until, now)}.`;
  if (r.reason === "wrong") return r.tries_before_lock ? `That code isn't right. ${r.tries_before_lock} more ${r.tries_before_lock === 1 ? "try" : "tries"} before a short pause.` : "That code isn't right.";
  if (r.reason === "no_code") return "You need to create your code first.";
  if (r.reason === "unavailable") {
    if (r.message === "Sign in again to continue.") return "Sign out, then sign in again with your Team Testing email or username and password. Nothing was unlocked.";
    return "The check could not be completed. Nothing was unlocked. Please try again.";
  }
  return r.message || "That didn't work. Please try again.";
}
export function lockWait(until: string, now = Date.now()): string {
  const s = Math.max(0, Math.ceil((new Date(until).getTime() - now) / 1000));
  return s >= 90 ? `${Math.ceil(s / 60)} minutes` : s >= 60 ? "1 minute" : `${s} seconds`;
}
export type StaffCodeOverviewRow = { user_id: string; staff_role: string | null; has_code: boolean; was_reset: boolean; locked_until: string | null; set_at: string | null; username?: string | null };
export type StaffCodeResetRequest = { id: number; user_id: string; staff_role: string | null; status: "pending" | "approved" | "declined"; requested_at: string; decided_at: string | null; username?: string | null };

/** The server's sentence when a staff page is opened before the personal code was entered. */
export const STAFF_CODE_SENTENCE = "Enter your staff authorization code to continue.";
/** True when a failed read was the server asking for the staff code, not a loading fault. */
export const staffCodeRequested = (message: string | null | undefined): boolean => !!message && message.toLowerCase().includes("staff authorization code");
