/** Sign-in security check: one decision for whether a form may be submitted. Never opens on a failure. */
export type CaptchaStatus = "loading" | "verified" | "failed" | "not_configured";
export type CaptchaGate = "skip" | "ready" | "wait" | "blocked";

/**
 * - skip: no check exists here (preview/local host, or the site has no check configured).
 * - ready: the visitor finished the check and a token is held.
 * - wait: the check is still loading or running.
 * - blocked: the check could not load or complete; the visitor must retry it.
 */
export function captchaGate(i: { previewHost: boolean; status: CaptchaStatus; hasToken: boolean }): CaptchaGate {
  if (i.previewHost || i.status === "not_configured") return "skip";
  if (i.status === "failed") return "blocked";
  if (i.status === "verified" && i.hasToken) return "ready";
  return "wait";
}

/** What the server answer means for the attempt. Only an explicit success, or a site with no check configured, passes. */
export function captchaServerVerdict(result: { success: boolean; error?: string } | null): "pass" | "retry" {
  if (!result) return "retry";
  if (result.success) return "pass";
  return result.error === "turnstile_not_configured" ? "pass" : "retry";
}
