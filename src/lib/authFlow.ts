export function safeAuthReturnTo(raw: string | undefined, origin: string): string {
  if (!raw) return "/";
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin || url.pathname === "/auth") return "/";
    return url.pathname + url.search + url.hash;
  } catch { return "/"; }
}

/** A new member with a session goes to Home like everyone else; personalization is offered later, never forced. */
export function signupNextStep(session: unknown): "confirm-email" | "home" {
  return session ? "home" : "confirm-email";
}

export const OAUTH_RETURN_KEY = "pullbidlive.oauthReturnTo";

/** Emails are matched exactly by the sign-in service, so strip stray spaces and capitals before any request. */
export function normalizeAuthEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
