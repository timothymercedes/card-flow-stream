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

/** Sign-in accepts a registered email or @username; sign-up still requires a real email. */
export function normalizeAuthIdentifier(raw: string): { kind: "email" | "username"; value: string } {
  const value = raw.trim().toLowerCase();
  if (value.includes("@") && !value.startsWith("@")) return { kind: "email", value: normalizeAuthEmail(value) };
  return { kind: "username", value: value.replace(/^@+/, "").replace(/[^a-z0-9_.-]/g, "").slice(0, 40) };
}

/** Recovery emails can return only to the application's exact recovery page. */
export function validateResetRedirect(raw: string, allowedOrigins: readonly string[]): string {
  const url = new URL(raw);
  const origins = allowedOrigins.map((origin) => new URL(origin).origin);
  if (!origins.includes(url.origin) || url.pathname !== "/reset-password" || url.search || url.hash || url.username || url.password) throw new Error("Invalid recovery destination");
  return url.href;
}
