// Quick sign-in is a passkey kept by this device: the fingerprint, face or screen lock is checked by the device
// itself and never reaches PullBid Live, and no password is stored. Browser-only helpers.
import { startRegistration } from "@simplewebauthn/browser";
import { browserFamily } from "@/lib/loginAlert";
import { familyLabel } from "@/lib/trustedDevices";
import { isNative } from "@/lib/capacitor";

/**
 * Whether this device can confirm the person itself (fingerprint, face or screen lock).
 * Inside the phone apps the web view often answers "no" to the availability question even when passkeys work, so there
 * the passkey feature being present is enough and the attempt itself decides; a refusal is explained in plain words.
 */
export async function deviceCanVerify(): Promise<boolean> {
  try {
    if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
    if (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)) return true;
    return isNative();
  } catch { return false; }
}

/** Plain words for what the device answered when a passkey could not be made or used. Never the raw device text. */
export function passkeyProblemText(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  const message = e instanceof Error ? e.message : "";
  if (message.startsWith("This device already") || name === "InvalidStateError") return "This device already has a passkey for your account. Use it on the sign-in screen.";
  if (name === "SecurityError") return "This app is not yet linked to pullbidlive.com on this device, so the fingerprint or face check could not start. Update the app, then try again. Your password still works.";
  if (name === "NotSupportedError" || name === "NotReadableError") return "This device could not use its fingerprint, face or screen lock here. Check that one is set up in the device settings. Your password still works.";
  return "Quick sign-in could not be set up on this device. Your password still works.";
}

type Start = (a: { data: { username: string } }) => Promise<{ options: any; challengeKey: string }>;
type Finish = (a: { data: { response: unknown; challengeKey: string; label?: string } }) => Promise<unknown>;

export const thisDeviceLabel = () => familyLabel(browserFamily(navigator.userAgent)) ?? "Passkey";

/**
 * Creates a passkey and returns its ID. With `onThisDevice` the device's own lock is asked for (quick sign-in);
 * without it the person may also choose a security key or another phone.
 */
export async function createPasskey(start: Start, finish: Finish, username: string, onThisDevice: boolean): Promise<string> {
  const { options, challengeKey } = await start({ data: { username } });
  const optionsJSON = onThisDevice ? { ...options, authenticatorSelection: { ...options.authenticatorSelection, authenticatorAttachment: "platform" } } : options;
  let response;
  try { response = await startRegistration({ optionsJSON }); }
  catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === "InvalidStateError") throw new Error("This device already has a passkey for your account. Use it on the sign-in screen.");
    if (name === "NotAllowedError" || name === "AbortError") throw new Error("cancelled");
    throw e;
  }
  await finish({ data: { response, challengeKey, label: thisDeviceLabel() } });
  return response.id;
}
