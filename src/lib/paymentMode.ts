/**
 * Which payment account a request may use. Pure rules, no server imports.
 *
 * - "live": the published site only. Real credentials, behaviour unchanged.
 * - "test": everything else (previews, drafts, the team copy, local runs). Only the Owner's own Stripe
 *   account in TEST mode is used; a real credential is never read and there is no fallback to it.
 */
import { connectEnvForHost } from "./connectStatus";
import { PRODUCTION_BACKEND_REF } from "./teamTestEnvironment";

export type PaymentMode = "test" | "live";
/** The Owner's Stripe account. Its test mode holds the test sellers; identifiers from any other account are never used. */
export const PLATFORM_ACCOUNT_ID = "acct_1TTpKjEFKvOVcKUh";
const ACCOUNT_FRAGMENT = PLATFORM_ACCOUNT_ID.slice("acct_1".length);

export const NO_REQUEST_MESSAGE = "The payment environment could not be determined, so no payment step was run.";
export const LIVE_ONLY_MESSAGE = "Real payments run only on the published site. Nothing was charged.";
export const SHARED_RECORDS_MESSAGE = "This payment step is test-only here and needs the separate test environment, because this preview shares the app's real records. Nothing was charged or saved.";
export const TEST_NOT_SET_UP_MESSAGE = "Test payments are not set up, so no payment step was run.";
export const TEST_NOT_ON_LIVE_SITE_MESSAGE = "Test payments are not available on the live site. Nothing was charged.";

/**
 * Each address has exactly one payment environment: the published site takes real payments only, every other
 * address test payments only. A caller can never choose the other one and nothing switches between them (Owner rule, Dec 24 2026).
 */
export function checkoutEnvironmentFor(mode: PaymentMode): "sandbox" | "live" {
  return mode === "live" ? "live" : "sandbox";
}
/** Null when the requested environment is the one this address uses. */
export function environmentProblem(mode: PaymentMode, environment: "sandbox" | "live"): string | null {
  if (environment === checkoutEnvironmentFor(mode)) return null;
  return mode === "live" ? TEST_NOT_ON_LIVE_SITE_MESSAGE : LIVE_ONLY_MESSAGE;
}

/** Decided from the build and the request's own address; never from caller input. No address outside development means refuse. */
export function paymentModeFor(development: boolean, hostname: string | null): PaymentMode {
  if (development) return "test";
  if (!hostname) throw new Error(NO_REQUEST_MESSAGE);
  return connectEnvForHost(false, hostname);
}

export function isProductionBackend(supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try { return new URL(supabaseUrl).hostname.split(".")[0] === PRODUCTION_BACKEND_REF; } catch { return false; }
}

export function isTestSecretKey(key: string | undefined | null): key is string {
  return typeof key === "string" && /^(?:sk|rk)_test_[A-Za-z0-9]+$/.test(key);
}

/** A browser key is accepted for test mode only when it is a test key of the Owner's own account. */
export function isOwnTestPublishableKey(key: string | undefined | null): key is string {
  return typeof key === "string" && /^pk_test_[A-Za-z0-9]+$/.test(key) && key.startsWith(`pk_test_51${ACCOUNT_FRAGMENT}`);
}
export function isOwnLivePublishableKey(key: string | undefined | null): key is string {
  return typeof key === "string" && /^pk_live_[A-Za-z0-9]+$/.test(key) && key.startsWith(`pk_live_51${ACCOUNT_FRAGMENT}`);
}

/** Null when the account answer is the expected one. */
export function identityProblem(status: number, body: unknown): string | null {
  const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
  if (status !== 200 || typeof id !== "string") return "The test payment account could not be confirmed, so no payment step was run.";
  if (id !== PLATFORM_ACCOUNT_ID) return "The test payment key belongs to a different account, so no payment step was run.";
  return null;
}

/** Every object read back in test mode must be a test object. */
export function assertTestObject(o: { livemode?: boolean | null } | null | undefined): void {
  if (!o || o.livemode !== false) throw new Error("A payment record that is not a test record was returned in test mode. Nothing further was done.");
}
