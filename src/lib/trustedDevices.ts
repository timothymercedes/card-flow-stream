// The member's own recognised devices (pure, client-safe). Built from the sign-in records the account already
// keeps: no address, no device ID and no browser version is shown, only the kind of browser, the country and dates.
export const FORGOTTEN_EVENT = "device_forgotten";
export const FORGOTTEN_NOTE = "The member removed this device from their recognised devices. Its next sign-in is announced as a new device.";

export type DeviceSignal = { device_hash: string; ua_hash: string | null; country: string | null; created_at: string };
export type DeviceForget = { device: string; at: string };
export type TrustedDevice = { id: string; label: string | null; country: string | null; firstSeen: string; lastSeen: string; current: boolean };

/** The short public reference for a device: enough to pick it from the member's own list, not the stored value. */
export const deviceRef = (deviceHash: string) => deviceHash.slice(0, 16);

const BROWSER: Record<string, string> = { chrome: "Chrome", safari: "Safari", edge: "Edge", firefox: "Firefox", opera: "Opera", samsung: "Samsung Internet", app: "PullBid Live app" };
const OS: Record<string, string> = { ios: "iPhone or iPad", android: "Android", windows: "Windows", macos: "Mac", linux: "Linux", chromeos: "Chromebook" };
export const FAMILY_BROWSERS = ["chrome", "safari", "edge", "firefox", "opera", "samsung", "app", "other"] as const;
export const FAMILY_SYSTEMS = ["ios", "android", "windows", "macos", "linux", "chromeos", "other"] as const;
export const FAMILY_FORMS = ["phone", "tablet", "desktop"] as const;
/** "chrome.android.phone" → "Chrome · Android phone". Null when neither part is known. */
export function familyLabel(family: string | null | undefined): string | null {
  const [b, o, form] = (family ?? "").split(".");
  const browser = b ? BROWSER[b] : undefined, os = o ? OS[o] : undefined;
  if (!browser && !os) return null;
  const device = os ? (o === "android" && form ? `Android ${form}` : os) : null;
  return [browser, device].filter(Boolean).join(" · ");
}

/** A device was forgotten when the member removed it and it has not signed in since. */
export function forgottenSince(lastSeen: string | null, forgottenAt: string | null): boolean {
  return !!forgottenAt && (!lastSeen || forgottenAt >= lastSeen);
}

/** One row per device, newest first; removed devices that have not returned are left out. The current device is first. */
export function groupTrustedDevices(signals: readonly DeviceSignal[], forgets: readonly DeviceForget[], currentHash: string | null, labelOf: (uaHash: string | null) => string | null): TrustedDevice[] {
  const lastForget = new Map<string, string>();
  for (const f of forgets) if (!lastForget.has(f.device) || lastForget.get(f.device)! < f.at) lastForget.set(f.device, f.at);
  const by = new Map<string, TrustedDevice & { labelAt: string }>();
  for (const s of signals) {
    const d = by.get(s.device_hash);
    if (!d) { by.set(s.device_hash, { id: deviceRef(s.device_hash), label: labelOf(s.ua_hash), labelAt: s.created_at, country: s.country, firstSeen: s.created_at, lastSeen: s.created_at, current: s.device_hash === currentHash }); continue; }
    if (s.created_at < d.firstSeen) d.firstSeen = s.created_at;
    if (s.created_at > d.lastSeen) { d.lastSeen = s.created_at; d.country = s.country ?? d.country; }
    // The newest record that names a browser wins, so an old unnamed record never hides the name.
    const label = labelOf(s.ua_hash);
    if (label && (!d.label || s.created_at > d.labelAt)) { d.label = label; d.labelAt = s.created_at; }
  }
  return [...by].filter(([hash, d]) => d.current || !forgottenSince(d.lastSeen, lastForget.get(hash) ?? null))
    .map(([, { labelAt: _labelAt, ...d }]) => d)
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeen.localeCompare(a.lastSeen));
}
