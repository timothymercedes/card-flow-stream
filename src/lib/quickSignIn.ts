// Quick sign-in is a passkey kept by this device: the fingerprint, face or screen lock is checked by the device
// itself and never reaches PullBid Live, and no password is stored. Browser-only helpers.
import { startRegistration } from "@simplewebauthn/browser";
import { browserFamily } from "@/lib/loginAlert";
import { familyLabel } from "@/lib/trustedDevices";

/** Whether this device can confirm the person itself (fingerprint, face or screen lock). */
export async function deviceCanVerify(): Promise<boolean> {
  try {
    return typeof window !== "undefined" && !!window.PublicKeyCredential && (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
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
