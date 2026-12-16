// Reason-gated staff access to restricted sections: shared wording and small rules (safe for the browser).
export const STAFF_ACCESS_MINUTES = 30;
export const STAFF_ACCESS_MIN_REASON = 10;
export type StaffAccessCategory = "private_profile" | "content_archive" | "message_review" | "confidential_record" | "investigation";
export const STAFF_ACCESS_CATEGORY_LABEL: Record<StaffAccessCategory | "legacy_archive" | "legacy_log", string> = {
  private_profile: "Private member profile", content_archive: "Content Archive", message_review: "Message review",
  confidential_record: "Confidential member information", investigation: "Restricted investigation",
  legacy_archive: "Content Archive (earlier record)", legacy_log: "Private page (earlier record)",
};
const DENIED: Record<string, string> = {
  not_staff: "Only staff can open restricted information. This attempt was recorded.",
  account_restricted: "Your account is restricted, so access was refused. This attempt was recorded.",
  role_not_permitted: "Your staff role is not allowed to open this section. This attempt was recorded.",
  staff_code_required: "Enter your personal staff access code first, then submit your reason again.",
  no_sign_in_session: "Your sign-in could not be confirmed. Sign out, sign in again and submit your reason.",
  reason_not_meaningful: "Write a real business reason of at least 10 characters, for example the report, dispute or support case you are working on.",
};
const ENDED: Record<string, string> = {
  expired: "Access ended after 30 minutes without activity. Submit a new reason to continue.",
  signed_out: "Access ended because you signed out. Submit a new reason to continue.",
  role_removed: "Access ended because your staff permission changed.",
  manual: "You locked this section. Submit a new reason to open it again.",
  replaced: "This access was replaced by a newer one. Submit a new reason to continue.",
  not_found: "This access is no longer open. Submit a new reason to continue.",
};
export function accessDeniedText(reason: string | null | undefined): string {
  return DENIED[reason ?? ""] ?? "Access could not be authorized and recorded, so nothing was shown.";
}
export function accessEndedText(reason: string | null | undefined): string {
  return ENDED[reason ?? ""] ?? "Access ended. Submit a new reason to continue.";
}
/** The same test the database applies, so the button can say why before a refusal is recorded. */
export function reasonLooksMeaningful(reason: string): boolean {
  const why = reason.trim();
  return why.length >= STAFF_ACCESS_MIN_REASON && why.length <= 1000 && /[A-Za-zÀ-ÿ]{3}/.test(why) && why.replace(/(.)\1+/g, "$1").length >= 6;
}
/** Whole minutes left before the access closes (never negative). */
export function accessMinutesLeft(expiresAt: string | null | undefined, now: number): number {
  const end = Date.parse(expiresAt ?? "");
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - now) / 60_000)) : 0;
}
