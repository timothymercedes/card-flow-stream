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

/** Controlled carrier testing forbids even unused non-sandbox payment configuration. */
export function nonSandboxPaymentSettingsPresent(env: Record<string, string | undefined>): boolean {
  return ["STRIPE_SECRET_KEY", "STRIPE_LIVE_API_KEY", "STRIPE_PUBLISHABLE_KEY", "STRIPE_WEBHOOK_SECRET", "PAYMENTS_LIVE_WEBHOOK_SECRET"].some(key => !!env[key]);
}

export function backendRef(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const hostname = new URL(url).hostname;
    // Exact alias verified against the testing project; never classify arbitrary Cloud hosts as isolated.
    if (hostname === "c--e00a2396-263e-486b-95d3-5b2a18492b6e-prod.lovable.cloud") return "hfwpskyiedlcxnkvqvdt";
    const ref = hostname.split(".")[0] ?? "";
    return /^[a-z0-9]{8,}$/.test(ref) ? ref : null;
  } catch { return null; }
}

/**
 * A draft's own disposable backend answers on the sandbox loopback address. The app's records are never there, and a
 * published or preview build never points at it, so test payments may mark that draft's test orders paid.
 * Real-money clients are refused separately (paymentClients.server.ts), whatever credentials are stored.
 */
export function isolatedDraftBackend(env: Record<string, string | undefined>): boolean {
  try {
    const u = new URL(env["SUPABASE_URL"] ?? "");
    return u.hostname === "127.0.0.1" || u.hostname === "localhost";
  } catch { return false; }
}

export function teamTestBackend(env: Record<string, string | undefined>): boolean {
  if (isolatedDraftBackend(env)) return true;
  if (env[TEAM_TEST_SETTING] !== "true") return false;
  const ref = backendRef(env["SUPABASE_URL"]);
  if (!ref || ref === PRODUCTION_BACKEND_REF) return false;
  if (env["STRIPE_LIVE_API_KEY"] || env["PAYMENTS_LIVE_WEBHOOK_SECRET"]) return false;
  const direct = env["STRIPE_SECRET_KEY"];
  if (direct && !/^(sk|rk)_test_/.test(direct)) return false;
  return true;
}

/**
 * True on a backend known NOT to be the app's own: a draft's loopback backend or a separate copy with its own backend.
 * An unknown address answers false, so the app itself behaves exactly as before.
 */
export function outsideProduction(env: Record<string, string | undefined>): boolean {
  if (isolatedDraftBackend(env)) return true;
  const ref = backendRef(env["SUPABASE_URL"]);
  return !!ref && ref !== PRODUCTION_BACKEND_REF;
}

/**
 * Outside the app's own backend the accounts are test accounts with made-up phone numbers and devices, and a supplier
 * order or a real carrier label costs real money. There, texts, push alerts and supplier orders are never attempted,
 * whatever keys are stored, and no setting turns this off.
 */
export const OUTBOUND_BLOCKED_REASON = "test_environment_blocked";
export function outboundBlocked(env: Record<string, string | undefined>): boolean { return outsideProduction(env); }

/**
 * The carrier key this backend may use: outside the app's own backend only a carrier TEST key, so no real label is bought.
 * servedFromLiveSite (the running app passes it): a real key is also refused when the request is positively known not to
 * come from the published site, so a preview can never buy or void real postage. Unknown (null) keeps the earlier answer,
 * so the published site's own scheduled work is never stopped by doubt.
 */
export function carrierKey(env: Record<string, string | undefined>, servedFromLiveSite: boolean | null = null): string | undefined {
  const key = env["SHIPPO_API_KEY"];
  if (!key) return undefined;
  const test = key.startsWith("shippo_test_");
  if (outsideProduction(env) && !test) return undefined;
  if (servedFromLiveSite === false && !test) return undefined;
  return key;
}

/**
 * Names (never values) of real-money or real-contact credentials present on a backend that is not the app's own.
 * Every one of them is refused at run time there; a non-empty answer means the copy's configuration should be cleaned,
 * not that anything real can happen. Used by the sealed start check and by tests.
 */
export const REAL_EFFECT_SETTINGS = ["STRIPE_SECRET_KEY", "STRIPE_LIVE_API_KEY", "PAYMENTS_LIVE_WEBHOOK_SECRET", "STRIPE_WEBHOOK_SECRET", "EASYPOST_API_KEY", "SHIPPO_API_KEY", "SHIPPO_LIVE_API_KEY", "TWILIO_API_KEY", "FCM_SERVICE_ACCOUNT", "VAPID_PRIVATE_KEY", "CJ_API_KEY"] as const;
const TEST_VALUE: Record<string, RegExp> = { STRIPE_SECRET_KEY: /^(sk|rk)_test_/, SHIPPO_API_KEY: /^shippo_test_/, EASYPOST_API_KEY: /^EZTK/ };
export function realCredentialsOutsideProduction(env: Record<string, string | undefined>): string[] {
  if (!outsideProduction(env)) return [];
  return REAL_EFFECT_SETTINGS.filter((name) => { const v = env[name]; return !!v && !(TEST_VALUE[name]?.test(v)); });
}
/** Release switches that only the published site should carry. Reported by name when set on another backend. */
export const LIVE_ONLY_SWITCHES = ["LIVE_SELLER_SALES_RELEASED", "LIVE_WITHDRAWAL_SENDER_RELEASED", "EASYPOST_LIVE_RELEASED", "PERSONAL_PROFILE_VISITORS_RELEASED", "CJ_ORDERS_ENABLED"] as const;
export function liveSwitchesOutsideProduction(env: Record<string, string | undefined>): string[] {
  if (!outsideProduction(env)) return [];
  return LIVE_ONLY_SWITCHES.filter((name) => env[name] === "true");
}

/**
 * The address a separate team test copy returns shoppers to after a test payment: its own address, stored by the Owner
 * as TEAM_TEST_PUBLIC_ORIGIN. Honoured only where test payments may settle (never on the app's own backend), only for
 * an https lovable.app address, and never for one of the app's published addresses.
 */
export const TEAM_TEST_ORIGIN_SETTING = "TEAM_TEST_PUBLIC_ORIGIN";
export function teamTestOrigin(env: Record<string, string | undefined>, published: ReadonlySet<string>): string | null {
  if (!teamTestBackend(env) || isolatedDraftBackend(env)) return null;
  const raw = env[TEAM_TEST_ORIGIN_SETTING];
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) return null;
    if (!/^[a-z0-9-]+\.lovable\.app$/.test(url.hostname) || published.has(url.origin)) return null;
    // The external-caller host serves webhooks, not browser pages. Keep the stored
    // webhook address intact, but send payment/onboarding visitors to this copy's preview.
    const external = /^project--([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-dev\.lovable\.app$/i.exec(url.hostname);
    return external ? `https://id-preview--${external[1]}.lovable.app` : url.origin;
  } catch { return null; }
}
