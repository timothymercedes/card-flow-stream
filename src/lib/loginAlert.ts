// New-device sign-in alerts (client-safe, pure). The notice type must be one the notifications check accepts:
// "security" is refused there, which silently dropped every alert, so alerts are sent as "warning".
export const LOGIN_ALERT_TYPE = "warning";
/** Sent with a category outside the member's on/off groups, so turning off a group never hides a security alert. */
export const LOGIN_ALERT_CATEGORY = "security";
export const LOGIN_ALERT_LINK = "/settings?section=sessions";

/** A device is unfamiliar only when the account has earlier sign-ins and none came from it; a first sign-in never alerts. */
export function isUnfamiliarDevice(history: readonly { device_hash: string | null }[], deviceHash: string): boolean {
  return history.length > 0 && !history.some((h) => h.device_hash === deviceHash);
}

/** What the member reads. The country is named only when it is new for the account; no address or device details. */
export function loginAlertBody(newCountry: boolean, country: string | null): string {
  const where = newCountry && country ? ` in a new country (${country})` : "";
  return `New sign-in to your account from a device we have not seen before${where}. If this was not you, change your password and sign out of other devices in Settings.`;
}
