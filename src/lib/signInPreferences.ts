// Sign-in choices kept on this device only (client-safe). Nothing here is a password, a session or biometric
// data: a remembered username, whether the sign-in ends when the browser or app closes, and whether quick
// sign-in was switched on here (the ID of this device's own passkey, which is useless without the device).
export const REMEMBERED_USERNAME_KEY = "pbl_remembered_username";
/** "0" means the member asked for the sign-in to end when the browser or app is closed. Absent means stay signed in. */
export const KEEP_SIGNED_IN_KEY = "pbl_keep_signed_in";
/** A cookie without an end date and a per-tab marker: both disappear when the browser or app is closed. */
export const OPEN_MARK = "pbl_open";
export const QUICK_SIGN_IN_KEY = "pbl_quick_signin";
export const QUICK_DECLINED_KEY = "pbl_quick_signin_declined";
export const QUICK_OFFER_KEY = "pbl_quick_signin_offer";
/** The offer follows a sign-in; it is not shown on a later visit. */
export const QUICK_OFFER_WINDOW_MS = 15 * 60_000;

/** A username or email worth remembering; never anything long or multi-line. */
export function cleanRememberedUsername(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return v.length >= 3 && v.length <= 254 && !/\s/.test(v) ? v : null;
}

/** The sign-in ends only when the member asked for that and the browser or app was closed since. */
export function sessionShouldEnd(f: { keep: string | null; open: boolean }): boolean {
  return f.keep === "0" && !f.open;
}

/**
 * Whether the page being opened itself delivers a sign-in: a password-reset link, a sign-in return, or a phone-app
 * sign-in still on its way back. That sign-in is new, so "end on close" must never remove it.
 */
export function opensWithSignIn(o: { path: string; hash: string; search: string; pendingAppSignIn: boolean }): boolean {
  if (o.pendingAppSignIn) return true;
  if (/^\/(reset-password|auth\/callback)(\/|$)/.test(o.path)) return true;
  const h = new URLSearchParams(o.hash.replace(/^#/, "")), q = new URLSearchParams(o.search.replace(/^\?/, ""));
  return ["access_token", "code", "token_hash"].some((k) => h.has(k) || q.has(k));
}
// Read once as the app loads, before the sign-in client reads and clears the address.
const OPENING = typeof window !== "undefined" ? { path: window.location.pathname, hash: window.location.hash, search: window.location.search } : null;
export const openingAddress = () => OPENING;

export type QuickOfferFacts = {
  signedIn: boolean;
  /** When this device last finished a password, Google or Apple sign-in (ms), if it did. */
  offeredAt: number | null;
  now: number;
  /** The device can confirm the person with a fingerprint, face or screen lock. */
  deviceCanVerify: boolean;
  enabledHere: boolean;
  declinedHere: boolean;
  path: string;
};
/** Offer quick sign-in once, right after a sign-in, only where it can work and was neither chosen nor declined. */
export function quickSignInOffer(f: QuickOfferFacts): boolean {
  if (!f.signedIn || !f.deviceCanVerify || f.enabledHere || f.declinedHere) return false;
  if (f.offeredAt == null || f.offeredAt > f.now || f.now - f.offeredAt > QUICK_OFFER_WINDOW_MS) return false;
  // Never over a show, a call to sign in, or the staff entrance.
  return !/^\/(auth|live|flex|reels|admin-control|reset-password)(\/|$)/.test(f.path);
}

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };
const readMap = (k: string): Record<string, string> => { try { const v = JSON.parse(read(k) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

export const rememberedUsername = () => cleanRememberedUsername(read(REMEMBERED_USERNAME_KEY));
export function setRememberedUsername(value: string | null): boolean { return write(REMEMBERED_USERNAME_KEY, cleanRememberedUsername(value)); }

const openCookie = () => typeof document !== "undefined" && document.cookie.split("; ").some((c) => c === `${OPEN_MARK}=1`);
export function markedOpen(): boolean {
  try { if (sessionStorage.getItem(OPEN_MARK) === "1") return true; } catch { /* storage blocked */ }
  return openCookie();
}
/** Marks this browser or app as open; true when the mark could be read back. */
export function markOpen(): boolean {
  try { sessionStorage.setItem(OPEN_MARK, "1"); } catch { /* storage blocked */ }
  try { document.cookie = `${OPEN_MARK}=1; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`; } catch { /* cookies blocked */ }
  return markedOpen();
}
export const keepSignedIn = () => read(KEEP_SIGNED_IN_KEY) !== "0";
/**
 * Saves the choice. Ending the sign-in on close needs a mark that disappears on close; where the browser
 * refuses one the choice is not saved (false), because it would sign the member out on every page.
 */
export function setKeepSignedIn(keep: boolean): boolean {
  if (keep) return write(KEEP_SIGNED_IN_KEY, null);
  if (!markOpen()) return false;
  return write(KEEP_SIGNED_IN_KEY, "0");
}

/** The ID of the passkey quick sign-in created on this device for this account, if any. */
export const quickSignInCredential = (userId: string): string | null => readMap(QUICK_SIGN_IN_KEY)[userId] ?? null;
export const quickSignInOnThisDevice = () => Object.keys(readMap(QUICK_SIGN_IN_KEY)).length > 0;
export function setQuickSignInCredential(userId: string, credentialId: string | null): void {
  const map = readMap(QUICK_SIGN_IN_KEY);
  if (credentialId) map[userId] = credentialId; else delete map[userId];
  write(QUICK_SIGN_IN_KEY, Object.keys(map).length ? JSON.stringify(map) : null);
}
export const quickSignInDeclined = (userId: string) => readMap(QUICK_DECLINED_KEY)[userId] === "1";
export function setQuickSignInDeclined(userId: string, declined: boolean): void {
  const map = readMap(QUICK_DECLINED_KEY);
  if (declined) map[userId] = "1"; else delete map[userId];
  write(QUICK_DECLINED_KEY, Object.keys(map).length ? JSON.stringify(map) : null);
}
export const quickOfferAt = (): number | null => { const n = Number(read(QUICK_OFFER_KEY)); return Number.isFinite(n) && n > 0 ? n : null; };
export function setQuickOffer(on: boolean): void { write(QUICK_OFFER_KEY, on ? String(Date.now()) : null); }

/** Called by the sign-in screen as a sign-in starts or succeeds. Returns false when "end on close" could not be honoured. */
export function applySignInChoices(c: { keep: boolean; remember?: boolean; identifier?: string; offerQuick: boolean }): boolean {
  if (c.remember !== undefined) setRememberedUsername(c.remember ? (c.identifier ?? null) : null);
  setQuickOffer(c.offerQuick);
  return setKeepSignedIn(c.keep);
}
