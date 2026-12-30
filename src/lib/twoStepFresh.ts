// Client-safe. A sensitive payout change needs an authenticator code entered recently, not merely at some point in
// this sign-in. The server decides from the verified session; the browser copy only chooses when to ask.
export const TWO_STEP_FRESH_SECONDS = 15 * 60;
export const TWO_STEP_STALE_MESSAGE = "Two-step verification is required to change payout details.";

/** Shown when the authenticator was set up in a sign-in that was not recent: the member signs in again, once. */
export const TWO_STEP_SETUP_REAUTH_MESSAGE = "For your protection, sign out and sign in again, then enter your authenticator code. This is asked once after two-step verification is set up.";

type Claims = { aal?: unknown; amr?: unknown } | null | undefined;
const NOT_A_SIGN_IN = new Set(["totp", "mfa/totp", "mfa/phone", "token_refresh"]);
/** When this session last proved the account with its password, a provider or an emailed link (seconds); 0 when unknown. */
export function primarySignInAt(claims: Claims): number {
  if (!claims || !Array.isArray(claims.amr)) return 0;
  let latest = 0;
  for (const entry of claims.amr as Array<{ method?: unknown; timestamp?: unknown }>) {
    if (typeof entry?.method !== "string" || NOT_A_SIGN_IN.has(entry.method)) continue;
    const at = Number(entry.timestamp);
    if (Number.isFinite(at) && at > latest) latest = at;
  }
  return latest;
}
/**
 * An authenticator counts for payout changes only when it existed before this sign-in, or was set up within 15 minutes
 * of signing in. One added later in a long-running session is not trusted until the member signs in again, so a
 * borrowed or stolen open session cannot add its own authenticator and then change where money goes.
 */
export function authenticatorSetUpSafely(claims: Claims, factorCreatedAtSeconds: number): boolean {
  const signedInAt = primarySignInAt(claims);
  if (!signedInAt || !Number.isFinite(factorCreatedAtSeconds) || factorCreatedAtSeconds <= 0) return false;
  return factorCreatedAtSeconds <= signedInAt || factorCreatedAtSeconds - signedInAt <= TWO_STEP_FRESH_SECONDS;
}
/** Whether a first authenticator may be set up now for payout changes: the sign-in itself must be recent. */
export function signedInRecently(claims: Claims, nowSeconds: number = Date.now() / 1000): boolean {
  const at = primarySignInAt(claims);
  return at > 0 && nowSeconds - at <= TWO_STEP_FRESH_SECONDS;
}

/** True only when the session is at two-step level and its latest authenticator code is at most 15 minutes old. */
export function twoStepFresh(claims: Claims, nowSeconds: number = Date.now() / 1000): boolean {
  if (!claims || claims.aal !== "aal2" || !Array.isArray(claims.amr)) return false;
  let latest = 0;
  for (const entry of claims.amr as Array<{ method?: unknown; timestamp?: unknown }>) {
    if (entry?.method !== "totp") continue;
    const at = Number(entry.timestamp);
    if (Number.isFinite(at) && at > latest) latest = at;
  }
  return latest > 0 && latest <= nowSeconds + 60 && nowSeconds - latest <= TWO_STEP_FRESH_SECONDS;
}

/** Reads the claims out of an access token without trusting them for anything but the choice to ask again. */
export function claimsOfToken(token: string | null | undefined): Claims {
  try {
    const part = String(token ?? "").split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(json) as Claims;
  } catch { return null; }
}
