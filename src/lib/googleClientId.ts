/**
 * Strict validation for Google OAuth client IDs.
 *
 * A real client ID looks like `<project number>-<hash>.apps.googleusercontent.com`.
 * Anything else (empty, a placeholder such as the literal text
 * "GOOGLE_WEB_CLIENT_ID", a reversed URL scheme, a URL) is rejected so the
 * native Google SDK is never started with a configuration it would abort on.
 */
const GOOGLE_CLIENT_ID_PATTERN = /^\d{6,}-[a-z0-9]{8,}\.apps\.googleusercontent\.com$/;

export function isValidGoogleClientId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  return GOOGLE_CLIENT_ID_PATTERN.test(value.trim());
}

/** Returns the trimmed client ID when it is valid, otherwise undefined. */
export function validGoogleClientId(value: unknown): string | undefined {
  return isValidGoogleClientId(value) ? value.trim() : undefined;
}
