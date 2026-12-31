import Stripe from "stripe";
import {
  identityProblem, isProductionBackend, isTestSecretKey, paymentModeFor,
  environmentProblem, LIVE_ONLY_MESSAGE, SHARED_RECORDS_MESSAGE, TEST_NOT_ON_LIVE_SITE_MESSAGE, TEST_NOT_SET_UP_MESSAGE, type PaymentMode,
} from "./paymentMode";
import { outsideProduction } from "./teamTestEnvironment";

/**
 * The one place a payment client is built.
 *  - Published site ("live"): the real credentials, exactly as before.
 *  - Everywhere else ("test"): only the Owner's own Stripe account in TEST mode. The real credentials are
 *    never read there, and nothing falls back to them.
 */
export function currentPaymentMode(): PaymentMode {
  // Read as import.meta.env so the build replaces it; scripts run outside the build have no env at all, which is not development.
  const buildEnv = import.meta.env as { DEV?: boolean } | undefined;
  const development = buildEnv?.DEV === true;
  if (development) return "test";
  let host: string | null = null;
  try { host = new URL(currentRequestUrl()).hostname || null; } catch { host = null; }
  return paymentModeFor(false, host);
}

/**
 * The address of the request being served, read from the framework's own per-request store (the same one its
 * getRequest uses). It is read here directly because this file can be reached from pages' import graphs, where
 * the framework's server entry may not be imported. No store or no request means "unknown", which refuses.
 * paymentMode.test.ts checks the installed framework still publishes this store.
 */
export const REQUEST_STORE_KEY = "tanstack-start:event-storage";
function currentRequestUrl(): string {
  const store = (globalThis as Record<symbol, unknown>)[Symbol.for(REQUEST_STORE_KEY)] as { getStore?: () => { h3Event?: { req?: { url?: string } } } | undefined } | undefined;
  const url = store?.getStore?.()?.h3Event?.req?.url;
  if (!url) throw new Error("no request");
  return url;
}

/** True only where the request's own address is the published site. An address that cannot be read is never the live site. */
export function onLiveSite(): boolean {
  try { return currentPaymentMode() === "live"; } catch { return false; }
}
/**
 * True only when this request is positively known to come from a preview (or a local run) that works on the app's
 * real records. There, nothing may reach a member's phone or inbox. An address that cannot be read answers false,
 * so the published site's own background work is never silenced by doubt.
 */
export const PREVIEW_NOT_SENT_REASON = "preview_not_sent";
export function previewOnLiveRecords(env: Record<string, string | undefined> = process.env): boolean {
  if (!isProductionBackend(env["SUPABASE_URL"])) return false;
  try { return currentPaymentMode() === "test"; } catch { return false; }
}
/** For carrier keys: false when this request is positively a preview on the app's real records, otherwise unknown (null). */
export function notPreviewOrUnknown(): false | null { return previewOnLiveRecords() ? false : null; }
/** Every checkout entry point calls this: the published site refuses test payments, every other address refuses real ones. */
export function assertCheckoutEnvironment(environment: "sandbox" | "live"): void {
  const problem = environmentProblem(currentPaymentMode(), environment);
  if (problem) throw new Error(problem);
}

const TEST_KEY_SETTING = "STRIPE_TEST_SECRET_KEY";
/**
 * Test-mode client. Before its first request leaves, it confirms the key is a test key AND that it belongs to the
 * Owner's account; on any mismatch every request is refused. The check repeats after a failure, never silently passes.
 */
const _test = new Map<string, Stripe>();
function testStripe(apiVersion: string): Stripe {
  // The published site never builds a test client, so no step there can end up in test mode.
  if (onLiveSite()) throw new Error(TEST_NOT_ON_LIVE_SITE_MESSAGE);
  const key = process.env[TEST_KEY_SETTING];
  if (!isTestSecretKey(key)) throw new Error(TEST_NOT_SET_UP_MESSAGE);
  const cached = _test.get(apiVersion);
  if (cached) return cached;
  let identity: Promise<void> | null = null;
  const confirm = () => (identity ??= (async () => {
    const res = await fetch("https://api.stripe.com/v1/account", { headers: { Authorization: `Bearer ${key}` } });
    const problem = identityProblem(res.status, await res.json().catch(() => null));
    if (problem) throw new Error(problem);
  })().catch((e) => { identity = null; throw e; }));
  const client = new Stripe(key, {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    apiVersion: apiVersion as any,
    httpClient: Stripe.createFetchHttpClient(async (input, init) => { await confirm(); return fetch(input, init); }),
  });
  _test.set(apiVersion, client);
  return client;
}

let _stripe: Stripe | null = null;
/**
 * Saved cards, label charges, refunds, live-show charges, offer holds, tips and reconciliation.
 * Outside the published site this is test mode, and it refuses on the app's real records so a test
 * identifier is never written beside a real one.
 */
export function getStripe(): Stripe {
  if (currentPaymentMode() === "test") {
    if (isProductionBackend(process.env["SUPABASE_URL"])) throw new Error(SHARED_RECORDS_MESSAGE);
    return testStripe("2024-12-18.acacia");
  }
  // Fail-safe: a backend positively known not to be the app's own never gets the real account, whatever address serves it.
  if (outsideProduction(process.env)) throw new Error(LIVE_ONLY_MESSAGE);
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not configured");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as any });
  }
  return _stripe;
}

/** Test-mode client for seller payout setup (separate test seller records). Refuses anything but the Owner's test key. */
export function getTestStripe(): Stripe {
  try { return testStripe("2024-12-18.acacia"); }
  catch (e) { if ((e as Error).message === TEST_NOT_SET_UP_MESSAGE) throw new Error("Stripe test mode is not set up yet, so test seller accounts are unavailable."); throw e; }
}

const getEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not configured`);
  return value;
};
export type StripeEnv = 'sandbox' | 'live';
const GATEWAY_STRIPE_BASE = 'https://connector-gateway.lovable.dev/stripe';
/**
 * Checkout client. "sandbox" is the same test account as everything else (the one holding the test sellers), on every
 * address. "live" exists only on the published site; anywhere else it refuses before a request is made.
 */
export function createStripeClient(env: StripeEnv): Stripe {
  if (env === 'sandbox') return testStripe('2026-03-25.dahlia');
  if (currentPaymentMode() !== 'live' || outsideProduction(process.env)) throw new Error(LIVE_ONLY_MESSAGE);
  const connectionApiKey = getEnv('STRIPE_LIVE_API_KEY');
  const lovableApiKey = getEnv('LOVABLE_API_KEY');
  return new Stripe(connectionApiKey, {
    apiVersion: '2026-03-25.dahlia',
    httpClient: Stripe.createFetchHttpClient((input, init) => {
      const stripeUrl = input instanceof Request ? input.url : input.toString();
      const gatewayUrl = stripeUrl.replace('https://api.stripe.com', GATEWAY_STRIPE_BASE);
      return fetch(gatewayUrl, {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).entries()),
          'X-Connection-Api-Key': connectionApiKey,
          'Lovable-API-Key': lovableApiKey,
        },
      });
    }),
  });
}
/** The payment account an open checkout page belongs to here: the real one on the published site, the test one (when set up) elsewhere. */
export function checkoutStripes(): Stripe[] {
  const out: Stripe[] = [];
  const live = onLiveSite();
  if (!live && isTestSecretKey(process.env[TEST_KEY_SETTING])) out.push(createStripeClient('sandbox'));
  if (live && process.env['STRIPE_LIVE_API_KEY']) out.push(createStripeClient('live'));
  return out;
}
export function getStripeErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { message?: string; raw?: { message?: string } };
    if (e.raw?.message ?? e.message) return e.raw?.message ?? e.message ?? 'Stripe request failed';
  }
  return 'Stripe request failed';
}
/** Signature check only; no request is sent. Real events are accepted only on the published site. */
export async function verifyManagedStripeEvent(request: Request, env: StripeEnv) {
  if (env === 'live' && currentPaymentMode() !== 'live') throw new Error(LIVE_ONLY_MESSAGE);
  // Test notices are never accepted, let alone applied, on the published site.
  if (env === 'sandbox' && onLiveSite()) throw new Error(TEST_NOT_ON_LIVE_SITE_MESSAGE);
  const secret = getEnv(env === 'sandbox' ? 'PAYMENTS_SANDBOX_WEBHOOK_SECRET' : 'PAYMENTS_LIVE_WEBHOOK_SECRET');
  const signature = request.headers.get('stripe-signature');
  if (!signature) throw new Error('Missing signature');
  const event = await new Stripe('sk_test_signature_check_only').webhooks.constructEventAsync(await request.text(), signature, secret);
  if (event.livemode !== (env === 'live')) throw new Error('Event does not belong to this environment');
  return event;
}
