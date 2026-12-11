/**
 * Team acceptance testing: a separate copy of the app with its own empty backend, where the Owner's team
 * completes test purchases from start to finish. Only there may Stripe TEST payments mark orders paid.
 *
 * All three must hold, otherwise the answer is "no":
 *  1. the server setting TEAM_TEST_ENVIRONMENT is exactly "true";
 *  2. the backend is NOT the production backend (so the setting does nothing if it is ever added there);
 *  3. no real-money Stripe credential is present, so no real charge, transfer or refund can be made.
 */
export const PRODUCTION_BACKEND_REF = "yklpitgmqyclscnsswte";
export const TEAM_TEST_SETTING = "TEAM_TEST_ENVIRONMENT";

function backendRef(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const ref = new URL(url).hostname.split(".")[0] ?? "";
    return /^[a-z0-9]{8,}$/.test(ref) ? ref : null;
  } catch { return null; }
}

export function teamTestBackend(env: Record<string, string | undefined>): boolean {
  if (env[TEAM_TEST_SETTING] !== "true") return false;
  const ref = backendRef(env["SUPABASE_URL"]);
  if (!ref || ref === PRODUCTION_BACKEND_REF) return false;
  if (env["STRIPE_LIVE_API_KEY"] || env["PAYMENTS_LIVE_WEBHOOK_SECRET"]) return false;
  const direct = env["STRIPE_SECRET_KEY"];
  if (direct && !/^(sk|rk)_test_/.test(direct)) return false;
  return true;
}
