// Client-safe. A sensitive payout change needs an authenticator code entered recently, not merely at some point in
// this sign-in. The server decides from the verified session; the browser copy only chooses when to ask.
export const TWO_STEP_FRESH_SECONDS = 15 * 60;
export const TWO_STEP_STALE_MESSAGE = "Two-step verification is required to change payout details.";

type Claims = { aal?: unknown; amr?: unknown } | null | undefined;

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
