/** Seller payout account rules shared by onboarding, status sync and webhooks. No server imports. */
export type ConnectEnv = "test" | "live";
export type ConnectOnboardingStatus = "not_started" | "incomplete" | "pending" | "restricted" | "complete";

export type ConnectAccountLike = {
  id: string;
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  details_submitted?: boolean | null;
  country?: string | null;
  default_currency?: string | null;
  capabilities?: Record<string, string | undefined> | null;
  requirements?: { disabled_reason?: string | null; currently_due?: string[] | null; past_due?: string[] | null } | null;
  metadata?: Record<string, string> | null;
};

/** Real payout accounts are used only on the published site; every other host is test mode. */
const LIVE_HOSTS = new Set([
  "pullbidlive.com",
  "www.pullbidlive.com",
  "card-flow-stream.lovable.app",
  "project--c81c8301-d89c-4830-8ab7-06f678968bc1.lovable.app",
]);
export function connectEnvForHost(development: boolean, hostname: string): ConnectEnv {
  if (development) return "test";
  return LIVE_HOSTS.has(hostname.trim().toLowerCase()) ? "live" : "test";
}

/** Only a Stripe test-mode key may be used for test seller accounts; a live key is never accepted. */
export function isStripeTestKey(key: string | undefined | null): key is string {
  return typeof key === "string" && /^(?:sk|rk)_test_[A-Za-z0-9]+$/.test(key);
}

export const connectTable = (env: ConnectEnv) => (env === "live" ? "stripe_accounts" : "stripe_test_accounts");

/**
 * A seller is complete only when Stripe has actually enabled charges, bank payouts
 * and the transfers capability. Submitting the form alone is never enough.
 */
export function connectSnapshot(account: ConnectAccountLike | null | undefined) {
  if (!account) {
    return { status: "not_started" as ConnectOnboardingStatus, chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, transfersActive: false, country: null as string | null, defaultCurrency: null as string | null };
  }
  const chargesEnabled = account.charges_enabled === true;
  const payoutsEnabled = account.payouts_enabled === true;
  const detailsSubmitted = account.details_submitted === true;
  const transfersActive = account.capabilities?.["transfers"] === "active";
  const reason = account.requirements?.disabled_reason ?? "";
  const outstanding = (account.requirements?.past_due?.length ?? 0) + (account.requirements?.currently_due?.length ?? 0);
  let status: ConnectOnboardingStatus;
  if (chargesEnabled && payoutsEnabled && detailsSubmitted && transfersActive) status = "complete";
  else if (reason.startsWith("rejected") || reason === "platform_paused" || reason === "listed") status = "restricted";
  else if (!detailsSubmitted) status = "incomplete";
  else if (reason === "requirements.pending_verification" || reason === "under_review") status = "pending";
  else if (outstanding > 0 || reason) status = "restricted";
  else status = "pending";
  return { status, chargesEnabled, payoutsEnabled, detailsSubmitted, transfersActive, country: account.country ?? null, defaultCurrency: account.default_currency ?? null };
}

type AdminLike = { from: (table: string) => any };

/**
 * Store the latest Stripe state for one seller account. Test accounts only ever touch the
 * test table; live accounts touch the live table and the seller's profile status.
 * An account whose Stripe owner tag does not match the stored seller is ignored.
 */
export async function saveConnectSnapshot(admin: AdminLike, env: ConnectEnv, account: ConnectAccountLike) {
  const table = connectTable(env);
  const { data: row, error } = await admin.from(table).select("seller_id").eq("stripe_account_id", account.id).maybeSingle();
  if (error) throw new Error("Seller account lookup is unavailable.");
  const sellerId = (row as { seller_id?: string } | null)?.seller_id;
  if (!sellerId || account.metadata?.["seller_id"] !== sellerId) return null;
  const snap = connectSnapshot(account);
  const flags = {
    charges_enabled: snap.chargesEnabled, payouts_enabled: snap.payoutsEnabled, details_submitted: snap.detailsSubmitted,
    country: snap.country, default_currency: snap.defaultCurrency,
  };
  const patch = env === "live" ? flags : { ...flags, transfers_active: snap.transfersActive, onboarding_status: snap.status };
  const saved = await admin.from(table).update(patch).eq("stripe_account_id", account.id).eq("seller_id", sellerId);
  if (saved?.error) throw new Error("Seller account status could not be saved.");
  if (env === "live") {
    const profile = await admin.from("profiles").update({ stripe_onboarding_status: snap.status }).eq("id", sellerId);
    if (profile?.error) throw new Error("Seller status could not be saved.");
  }
  return { sellerId, ...snap };
}

/** UI readiness uses the same provider snapshot on initial load and refresh. */
export function sellerReadinessMatchesViewer(state: { userId: string } | null, userId: string): boolean {
  return state?.userId === userId;
}
export function sellerConnectReady(status: { charges_enabled?: boolean | null; payouts_enabled?: boolean | null; details_submitted?: boolean | null; transfers_active?: boolean | null; environment?: string } | null | undefined): boolean {
  return !!status && status.charges_enabled === true && status.payouts_enabled === true && status.details_submitted === true && (status.environment === "test" ? status.transfers_active === true : status.transfers_active !== false);
}
