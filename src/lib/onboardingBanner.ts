// The optional "Make PullBid Live yours!" banner on Home (Phase 2, requirement 17). Nothing here opens a window
// by itself: the banner is only offered, and only after the member has had a chance to look around.
export const EXPLORE_KEY = "pb.explored.v1";
/** Different pages a member must have opened on this device before the banner is offered. */
export const EXPLORE_PAGES_NEEDED = 4;
/** …or their account is at least this old, so an existing member is not asked to "explore" again on a new device. */
export const EXPLORE_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_REMEMBERED = 12;
/** Pages where a member is busy; visiting them never counts and the banner is never shown over them. */
const BUSY = /^\/(checkout|bazaar\/checkout|cart|messages|live\/|studio|join-cam|auth|onboarding|reset-password|admin)/;

/** The first part of an address, so /listing/a and /listing/b count as one kind of page. */
export function pageKind(pathname: string): string | null {
  if (BUSY.test(pathname)) return null;
  const first = pathname.split("/").filter(Boolean)[0];
  return first ? "/" + first : "/";
}
/** Adds a visit to the remembered list; the same list comes back when nothing new was learned. */
export function withVisit(seen: readonly string[], pathname: string): readonly string[] {
  const kind = pageKind(pathname);
  if (!kind || seen.includes(kind) || seen.length >= MAX_REMEMBERED) return seen;
  return [...seen, kind];
}
export function hasExplored(seenCount: number, accountCreatedAt: string | null | undefined, now: number): boolean {
  if (seenCount >= EXPLORE_PAGES_NEEDED) return true;
  const created = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN;
  return Number.isFinite(created) && now - created >= EXPLORE_ACCOUNT_AGE_MS;
}
export type BannerFacts = { signedIn: boolean; profileLoaded: boolean; dismissedOrSaved: boolean; explored: boolean };
/** Shown only to a signed-in member who has explored and has neither dismissed it nor saved preferences. */
export function showPersonalizeBanner(f: BannerFacts): boolean {
  return f.signedIn && f.profileLoaded && !f.dismissedOrSaved && f.explored;
}
export function readSeen(storage: Pick<Storage, "getItem"> | null): readonly string[] {
  try {
    const raw = JSON.parse(storage?.getItem(EXPLORE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string").slice(0, MAX_REMEMBERED) : [];
  } catch { return []; }
}
/** Call on every page change. Stores only a short list of page kinds on this device; nothing is sent anywhere. */
export function noteVisit(pathname: string): void {
  if (typeof window === "undefined") return;
  try {
    const seen = readSeen(window.localStorage); const next = withVisit(seen, pathname);
    if (next !== seen) window.localStorage.setItem(EXPLORE_KEY, JSON.stringify(next));
  } catch { /* private browsing: the account-age rule still applies */ }
}
