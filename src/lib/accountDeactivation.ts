// Account deactivation (reversible, separate from deletion): the rules both the pages and the server use.
// The database steps live in release-candidates/account-deactivation and are not applied to the live database;
// until they are, every screen says "not available yet" and nothing changes.
export const DEACTIVATION_BLOCKERS = {
  live_show: "End your live show first.",
  auction_with_bids: "One of your auctions has a bid. Wait until it ends.",
  leading_bid: "You are the highest bidder in an auction. Wait until it ends.",
  orders_to_ship: "Ship your paid orders first.",
} as const;
export type DeactivationBlocker = keyof typeof DEACTIVATION_BLOCKERS;

export const DEACTIVATION_TEXT = {
  unavailable: "Account deactivation is not available yet. Nothing was changed.",
  wrongPassword: "That password is not correct.",
  signInAgain: "For your security, sign out, sign in again and come back within 10 minutes to confirm.",
  failed: "That could not be completed. Nothing was changed.",
  blocked: "Finish these first. Nothing was changed.",
} as const;

/** How a member proves it is really them: their password, or a sign-in in the last ten minutes when they have none. */
export type IdentityCheck = "password" | "recent_sign_in";
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;
export const identityCheckKind = (providers: readonly unknown[]): IdentityCheck => (providers.includes("email") ? "password" : "recent_sign_in");
export function recentSignIn(lastSignInAt: string | null | undefined, now: number): boolean {
  const at = lastSignInAt ? Date.parse(lastSignInAt) : NaN;
  return Number.isFinite(at) && at <= now && now - at <= RECENT_SIGN_IN_MS;
}
/** Only the reasons this app knows, in a fixed order, so an unexpected value is never shown to a member. */
export function knownBlockers(value: unknown): DeactivationBlocker[] {
  const given = new Set(Array.isArray(value) ? value : []);
  return (Object.keys(DEACTIVATION_BLOCKERS) as DeactivationBlocker[]).filter((k) => given.has(k));
}

export type DeactivationStatus =
  | { installed: false }
  | { installed: true; deactivated: boolean; since: string | null; blockers: DeactivationBlocker[]; confirm: IdentityCheck };
export type DeactivationResult = { ok: true; listingsKeptHidden: boolean } | { ok: false; error: string; blockers?: DeactivationBlocker[] };
