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

/**
 * What a submit does with the check.
 * Today the site confirms the token itself (preVerify) before calling the sign-in service.
 * Once the sign-in service is set to demand the check, the token is single-use and must reach
 * that service untouched, so it is sent with the request (sendToken) and never confirmed twice.
 */
export type CaptchaSubmission =
  | { step: "blocked" }
  | { step: "wait" }
  | { step: "proceed"; preVerify: boolean; sendToken: string | null };

export function captchaSubmission(i: { gate: CaptchaGate; token: string | null; enforcedBySignInService: boolean }): CaptchaSubmission {
  if (i.gate === "blocked") return { step: "blocked" };
  if (i.gate === "wait" || (i.gate === "ready" && !i.token)) return { step: "wait" };
  if (i.gate === "skip") return { step: "proceed", preVerify: false, sendToken: null };
  return i.enforcedBySignInService
    ? { step: "proceed", preVerify: false, sendToken: i.token }
    : { step: "proceed", preVerify: true, sendToken: null };
}

/** True when the sign-in service itself refused the attempt because of the security check. */
export function isCaptchaRefusal(message: string | undefined | null): boolean {
  return !!message && /captcha/i.test(message);
}

/** Hosts where the security check cannot run (the key works only on the real site): localhost and recognized Lovable previews. */
export function isCaptchaExemptHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/:\d+$/, "");
  if (h === "localhost" || h === "127.0.0.1") return true;
  const first = h.split(".")[0] ?? "";
  if (!/\.(lovable\.app|lovableproject\.com|lovableproject-dev\.com|gpt-eng\.com|gptengineer\.run)$/.test(h)) return false;
  return /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(first)
    || /^live--[0-9a-f-]{36}(?:-thr_[a-z0-9]+)?$/.test(first)
    || /-dev\.lovable\.app$/.test(h)
    || /lovableproject(-dev)?\.com$/.test(h);
}

/** Server rule for password-reset emails: "verify" the token, "skip" only where no check can run, else "refuse". */
export function resetCaptchaRule(i: { configured: boolean; enforcedBySignInService: boolean; exemptHost: boolean; hasToken: boolean }): "verify" | "service" | "skip" | "refuse" {
  if (!i.configured || i.exemptHost) return "skip";
  if (i.enforcedBySignInService) return i.hasToken ? "service" : "refuse";
  return i.hasToken ? "verify" : "refuse";
}
