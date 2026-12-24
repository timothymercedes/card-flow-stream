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

export type SignalHistory = { device_hash: string | null; ua_hash?: string | null; network_hash?: string | null };
/**
 * A new device ID from the same kind of browser on the same network this account already used. It is still
 * recorded as an alert and is never treated as trusted; it only lets repeated alerts from one browser be shown
 * together and announced once a day instead of every time. A shared network alone never counts.
 * Where no network is reported at all (the preview and test browsers), a sign-in can only match earlier sign-ins
 * that also had none: it is never matched to a known network, and a known network is never matched to it.
 */
export function isRelatedSession(history: readonly SignalHistory[], uaHash: string | null, networkHash: string | null): boolean {
  if (!uaHash) return false;
  return history.some((h) => h.ua_hash === uaHash && (h.network_hash ?? null) === (networkHash ?? null));
}
/** The network a request came from: the address the hosting edge saw, which a caller cannot rewrite, before any forwarded one. */
export function requestNetworkAddress(edgeAddress: string | null | undefined, forwarded: string | null | undefined): string | null {
  const pick = (v: string | null | undefined) => { const t = (v ?? "").split(",")[0]?.trim() ?? ""; return /^[0-9a-fA-F.:]{3,45}$/.test(t) ? t : null; };
  return pick(edgeAddress) ?? pick(forwarded);
}
/** Whether to announce this alert: always for a new country or an unrelated device; a related session once per day. */
export function shouldAnnounce(input: { newCountry: boolean; related: boolean; announcedInLastDay: boolean }): boolean {
  return input.newCountry || !input.related || !input.announcedInLastDay;
}
