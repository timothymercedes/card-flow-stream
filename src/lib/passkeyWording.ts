/** Passkey wording that matches what the device actually offers, so Android never says "Face ID". */
export type DeviceKind = "ios" | "android" | "mac" | "windows" | "other";

export function deviceKind(userAgent: string, nativePlatform: "ios" | "android" | "web" = "web", maxTouchPoints = 0): DeviceKind {
  if (nativePlatform === "ios" || nativePlatform === "android") return nativePlatform;
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "ios";
  if (/Macintosh/i.test(userAgent)) return "mac";
  if (/Windows/i.test(userAgent)) return "windows";
  return "other";
}

const UNLOCK: Record<DeviceKind, string> = {
  ios: "Face ID or Touch ID",
  android: "your fingerprint, face or screen lock",
  mac: "Touch ID",
  windows: "Windows Hello",
  other: "your device's screen lock",
};

export function passkeyWording(kind: DeviceKind) {
  return {
    signIn: kind === "ios" ? "Sign in with Face ID / Passkey" : kind === "android" ? "Sign in with fingerprint / Passkey" : "Sign in with a passkey",
    title: kind === "ios" ? "Face ID / Passkey Login" : kind === "android" ? "Fingerprint / Passkey Login" : "Passkey Login",
    quickTitle: kind === "ios" ? "Face ID quick sign-in" : kind === "android" ? "Fingerprint quick sign-in" : kind === "mac" ? "Touch ID quick sign-in" : kind === "windows" ? "Windows Hello quick sign-in" : "Quick sign-in",
    quickSignIn: kind === "ios" ? "Sign in with Face ID" : kind === "android" ? "Sign in with fingerprint" : kind === "mac" ? "Sign in with Touch ID" : kind === "windows" ? "Sign in with Windows Hello" : "Quick sign-in",
    unlock: UNLOCK[kind],
    explain: `Add a passkey on this device so you can sign in with ${UNLOCK[kind]} — no password.`,
  };
}

export function passkeyUnavailableMessage(kind: DeviceKind, insideApp: boolean): string {
  if (insideApp && kind === "android") return "This version of the app can't use passkeys yet. Update the app, or sign in with your password or Google.";
  return "Passkeys aren't supported in this browser";
}
