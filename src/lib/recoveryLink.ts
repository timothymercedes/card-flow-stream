/**
 * Password-reset links: read what the link says before the sign-in client consumes and clears it,
 * so the reset page can tell a valid link from an expired, used or missing one.
 * The token is kept in memory only (never in storage) and is never logged.
 */
export type RecoveryLink =
  | { kind: "recovery"; accessToken: string }
  | { kind: "error"; reason: "expired" | "invalid" }
  | { kind: "none" };

export function parseRecoveryLink(hash: string, search: string): RecoveryLink {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search.replace(/^\?/, ""));
  const pick = (k: string) => h.get(k) ?? q.get(k);
  if (pick("error") || pick("error_code")) {
    const text = `${pick("error_code") ?? ""} ${pick("error_description") ?? ""}`;
    return { kind: "error", reason: /expired/i.test(text) ? "expired" : "invalid" };
  }
  const token = h.get("access_token");
  if (h.get("type") === "recovery" && token) return { kind: "recovery", accessToken: token };
  return { kind: "none" };
}

export type ResetPageState = "checking" | "ready" | "expired" | "invalid";

/**
 * The new-password form opens only for a proven reset: the sign-in service announced a recovery,
 * or the current session is the very one this link carried. Being signed in is not enough.
 */
export function resolveResetState(i: { link: RecoveryLink; recoveryEvent: boolean; sessionToken: string | null; settled: boolean }): ResetPageState {
  if (i.recoveryEvent) return "ready";
  if (i.link.kind === "error") return i.link.reason;
  if (i.link.kind === "recovery" && i.sessionToken && i.sessionToken === i.link.accessToken) return "ready";
  if (!i.settled) return "checking";
  return i.link.kind === "recovery" ? "expired" : "invalid";
}

let startup: RecoveryLink | null = null;
/**
 * Captured once, when the app first loads. A recovery link is kept whichever page it opens on
 * (an email link can land on the home page); link errors count only on the reset page itself,
 * because other sign-in links report errors the same way.
 */
export function recoveryLinkAtStartup(): RecoveryLink {
  if (startup) return startup;
  if (typeof window === "undefined") return { kind: "none" };
  const link = parseRecoveryLink(window.location.hash, window.location.search);
  startup = link.kind === "recovery" || window.location.pathname === RESET_PATH ? link : { kind: "none" };
  return startup;
}
export function clearRecoveryLink() { startup = { kind: "none" }; }

export const RESET_PATH = "/reset-password";

/** The sign-in service announced a recovery on another page: remember the session it opened, for the reset page. */
export function noteRecoveryEvent(accessToken: string | null | undefined) {
  if (accessToken) startup = { kind: "recovery", accessToken };
}

/**
 * Whether a visitor on another page must be taken to the reset form: only when the session now
 * active is the very one a recovery link opened. A signed-in member without such a link stays put.
 */
export function mustOpenResetForm(i: { pathname: string; link: RecoveryLink; sessionToken: string | null | undefined }): boolean {
  return i.pathname !== RESET_PATH && i.link.kind === "recovery" && !!i.sessionToken && i.sessionToken === i.link.accessToken;
}

/**
 * A reset link that opened on another page is moved to the reset page before the app starts,
 * fragment unchanged, so the page it landed on never begins to load with a half-applied sign-in
 * (that produced a "page had to refresh" warning). Returns true when the browser is being moved.
 */
export function moveRecoveryLinkToResetPage(): boolean {
  if (typeof window === "undefined" || window.location.pathname === RESET_PATH) return false;
  if (parseRecoveryLink(window.location.hash, window.location.search).kind !== "recovery") return false;
  window.location.replace(RESET_PATH + window.location.hash);
  return true;
}
