/** app_metadata key (server-writable only) holding the sign-in address an email change was requested from. */
export const EMAIL_CHANGE_FROM_KEY = "email_change_from";

/**
 * Who is told that a sign-in email changed: only the address the server itself recorded from the verified session
 * when the change was requested. profiles.email is member-editable, so it is never used as a recipient here.
 */
export function emailChangeAlertRecipient(recordedFrom: unknown, current: string): string | null {
  if (typeof recordedFrom !== "string") return null;
  const from = recordedFrom.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) || from === current.trim().toLowerCase()) return null;
  return from;
}
