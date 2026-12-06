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
/** Captured once, when the app first loads on the reset page. */
export function recoveryLinkAtStartup(): RecoveryLink {
  if (startup) return startup;
  if (typeof window === "undefined") return { kind: "none" };
  startup = window.location.pathname === "/reset-password"
    ? parseRecoveryLink(window.location.hash, window.location.search)
    : { kind: "none" };
  return startup;
}
export function clearRecoveryLink() { startup = { kind: "none" }; }
