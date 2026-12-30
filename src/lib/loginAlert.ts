// New-device sign-in alerts (client-safe, pure). The notice type must be one the notifications check accepts:
// "security" is refused there, which silently dropped every alert, so alerts are sent as "warning".
export const LOGIN_ALERT_TYPE = "warning";
/** Sent with a category outside the member's on/off groups, so turning off a group never hides a security alert. */
export const LOGIN_ALERT_CATEGORY = "security";
export const LOGIN_ALERT_LINK = "/settings?section=sessions";
/** Recorded (already closed, no notice) when a browser this account already uses arrives with a new device ID. */
export const RECOGNISED_EVENT = "recognised_browser";
export const RECOGNISED_NOTE = "Recognised automatically: the same kind of browser on a network this account already signed in from. No alert was sent.";

/** Recorded (already closed) for a device not seen before when nothing else about the sign-in is unusual. */
export const ROUTINE_DEVICE_NOTE = "Routine: a device not seen before with no other risk signal. The member was told; no staff review is needed.";
/** Recorded (already closed) when a device the account already uses appears somewhere new. */
export const LOCATION_EVENT = "known_device_new_location";
export const LOCATION_NOTE = "A device this account already uses signed in from a new place. Recorded as travel or a network change; no alert was sent.";

/** What the member reads. The country is named only when it is new for the account; no address or device details. */
export function loginAlertBody(newCountry: boolean, country: string | null): string {
  const where = newCountry && country ? ` in a new country (${country})` : "";
  return `New sign-in to your account from a device we have not seen before${where}. If this was not you, change your password and sign out of other devices in Settings.`;
}

/**
 * The kind of browser, without its version: "chrome.windows.desktop". A browser or app update changes the full
 * browser description but not this, so an updated browser is still the same browser. Null when nothing is known.
 */
export function browserFamily(userAgent: string | null | undefined): string | null {
  const ua = (userAgent ?? "").trim();
  if (!ua) return null;
  const os = /iPhone|iPad|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : /Windows/.test(ua) ? "windows" : /CrOS/.test(ua) ? "chromeos"
    : /Mac OS X|Macintosh/.test(ua) ? "macos" : /Linux|X11/.test(ua) ? "linux" : "other";
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "edge" : /OPR\/|Opera/.test(ua) ? "opera" : /SamsungBrowser\//.test(ua) ? "samsung" : /Firefox\/|FxiOS\//.test(ua) ? "firefox"
    : /; wv\)/.test(ua) || ((os === "ios") && !/Safari\//.test(ua)) ? "app" : /Chrome\/|CriOS\//.test(ua) ? "chrome" : /Safari\//.test(ua) ? "safari" : "other";
  if (os === "other" && browser === "other") return null;
  const form = /iPad/.test(ua) || (os === "android" && !/Mobile/.test(ua)) ? "tablet" : /Mobile|iPhone|iPod/.test(ua) ? "phone" : "desktop";
  return `${browser}.${os}.${form}`;
}

export type SignInFacts = {
  /** The account has at least one earlier sign-in record. */
  hasHistory: boolean;
  /** This exact device ID was recorded for the account before (at any time, however long ago). */
  deviceKnown: boolean;
  /** The same kind of browser was recorded for the account on this same network (or both without a network). */
  browserKnownOnNetwork: boolean;
  /** The sign-in comes from a country the account never signed in from. */
  newCountry: boolean;
  /** The member removed this device from their recognised devices and it has not signed in since. */
  deviceForgotten?: boolean;
};
export type SignInVerdict = "first" | "known" | "recognised" | "unfamiliar";
/**
 * Whether a sign-in is from an unfamiliar device. Only "unfamiliar" tells the member (and the Owner for staff).
 * - A device the member removed from their list is unfamiliar again, whatever else matches.
 * - A known device ID is always known.
 * - A new country always alerts, even from a browser that looks familiar.
 * - A new device ID from the same kind of browser on a network the account already used is the same browser seen
 *   through another address of the site, a private window or cleared storage: recognised, recorded, not announced.
 * - A shared network alone, or the same kind of browser on another network, never makes a device familiar.
 */
export function signInVerdict(f: SignInFacts): SignInVerdict {
  if (!f.hasHistory) return "first";
  if (f.deviceForgotten) return "unfamiliar";
  if (f.deviceKnown) return "known";
  if (f.newCountry) return "unfamiliar";
  return f.browserKnownOnNetwork ? "recognised" : "unfamiliar";
}

/** The network a request came from: the address the hosting edge saw, which a caller cannot rewrite, before any forwarded one. */
export function requestNetworkAddress(edgeAddress: string | null | undefined, forwarded: string | null | undefined): string | null {
  const pick = (v: string | null | undefined) => { const t = (v ?? "").split(",")[0]?.trim() ?? ""; return /^[0-9a-fA-F.:]{3,45}$/.test(t) ? t : null; };
  return pick(edgeAddress) ?? pick(forwarded);
}

/** How long one browser waits before reporting itself again; shared by every tab of that browser. */
export const SIGNAL_INTERVAL_MS = 6 * 3_600_000;
/** Whether this browser already reported for this account recently (any tab), so tabs and refreshes never repeat it. */
export function signalRecentlySent(stored: string | null | undefined, now: number): boolean {
  const at = Number(stored);
  return Number.isFinite(at) && at > 0 && at <= now && now - at < SIGNAL_INTERVAL_MS;
}
/** The cookie scope for the device ID: the whole site name, so pullbidlive.com and www.pullbidlive.com share one ID. */
export function deviceCookieDomain(hostname: string): string | null {
  const m = /(^|\.)(pullbidlive\.com)$/i.exec(hostname);
  return m ? m[2]!.toLowerCase() : null;
}
