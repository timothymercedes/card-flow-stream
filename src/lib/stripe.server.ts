import Stripe from "stripe";
import { marketplaceBuyerPlatformFeeCents } from "./feePolicy";
import { isStripeTestKey } from "./connectStatus";
import { teamTestBackend } from "./teamTestEnvironment";

let _stripe: Stripe | null = null;
let _teamTestStripe: Stripe | null = null;

export function getStripe(): Stripe {
  // The separate team test copy has no real-money credential: every payment step there uses Stripe test mode.
  if (teamTestBackend(process.env)) return (_teamTestStripe ??= createStripeClient("sandbox"));
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not configured");
    _stripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as any });
  }
  return _stripe;
}

/** Test-mode client for seller payout setup outside the published site. Refuses anything but a Stripe test key. */
let _testStripe: Stripe | null = null;
export function getTestStripe(): Stripe {
  const key = process.env["STRIPE_TEST_SECRET_KEY"];
  if (!isStripeTestKey(key)) throw new Error("Stripe test mode is not set up yet, so test seller accounts are unavailable.");
  if (!_testStripe) _testStripe = new Stripe(key, { apiVersion: "2024-12-18.acacia" as any });
  return _testStripe;
}

const getEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not configured`);
  return value;
};
export type StripeEnv = 'sandbox' | 'live';
const GATEWAY_STRIPE_BASE = 'https://connector-gateway.lovable.dev/stripe';
export function getConnectionApiKey(env: StripeEnv): string {
  return env === 'sandbox' ? getEnv('STRIPE_SANDBOX_API_KEY') : getEnv('STRIPE_LIVE_API_KEY');
}
export function createStripeClient(env: StripeEnv): Stripe {
  const connectionApiKey = getConnectionApiKey(env);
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
export function getStripeErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { message?: string; raw?: { message?: string } };
    if (e.raw?.message ?? e.message) return e.raw?.message ?? e.message ?? 'Stripe request failed';
  }
  return 'Stripe request failed';
}
export async function verifyManagedStripeEvent(request: Request, env: StripeEnv) {
  const stripe = createStripeClient(env);
  const secret = getEnv(env === 'sandbox' ? 'PAYMENTS_SANDBOX_WEBHOOK_SECRET' : 'PAYMENTS_LIVE_WEBHOOK_SECRET');
  const signature = request.headers.get('stripe-signature');
  if (!signature) throw new Error('Missing signature');
  return stripe.webhooks.constructEventAsync(await request.text(), signature, secret);
}

// Fixed buyer platform fee added on top of marketplace purchases.
// Helps offset Stripe processing fees (2.9% + $0.30) for sellers.
export const BUYER_PLATFORM_FEE_CENTS = 0; // removed by Marketplace+Live fee policy (Nov 2026)

// International processing fee — applied when buyer or seller is outside
// the USA. Helps cover cross-border card processing, FX conversion, and
// dispute exposure. Routed entirely to the platform Stripe account via the
// Connect application_fee_amount split (NOT to the seller).
export const INTL_PROCESSING_FEE_RATE = 0.04; // 4%

// Tip platform fee — platform takes 10% of tip amount before payout.
export const TIP_PLATFORM_FEE_RATE = 0.10;

// Legacy export kept for any code still importing it. Buyer marketplace
// purchases now use a fixed fee instead of these percentages.
export const PLATFORM_FEE_RATE = 0.05;
export const BUYER_SERVICE_FEE_RATE = 0.0145;
export const BUYER_SERVICE_FEE_FIXED_CENTS = 15;

// Marketplace commission — platform takes 5% of every marketplace subtotal
// (auctions AND fixed-price). Deducted from seller payout via the Connect
// application_fee_amount split. Phase 2: now applied uniformly.
export const MARKETPLACE_COMMISSION_RATE = 0.05;

// Stripe card processing fees (US standard: 2.9% + $0.30).
// Phase 2: passed through to the buyer in `calculateFees`, so sellers
// never see Stripe fees deducted from their subtotal.
export const STRIPE_PROCESSING_RATE = 0.029;
export const STRIPE_PROCESSING_FIXED_CENTS = 30;
export { LIVE_BUYER_PAID_TRANSACTIONS as LIVE_BUYER_FEE_THRESHOLD } from "./feePolicy";

/**
 * Gross-up the Stripe processing fee so the buyer covers it entirely.
 * Solve B such that B - (B * rate + fixed) = preFee. Returns the extra
 * cents added on top of `preFeeCents`.
 */
function grossedUpStripeFeeCents(preFeeCents: number): number {
  if (preFeeCents <= 0) return 0;
  const buyerTotal = (preFeeCents + STRIPE_PROCESSING_FIXED_CENTS) / (1 - STRIPE_PROCESSING_RATE);
  return Math.ceil(buyerTotal - preFeeCents);
}

/**
 * Gross-up HALF of the Stripe processing fee onto the buyer. The other half
 * is absorbed by the seller (deducted from their payout). Used for live
 * auctions, live-stream purchases, and instant auction wins.
 *
 * Solve X such that X = (preFee + X) * rate / 2 + fixed / 2:
 *   X * (1 - rate/2) = (preFee * rate + fixed) / 2
 *   X = (preFee * rate + fixed) / (2 - rate)
 */
function buyerHalfStripeFeeCents(preFeeCents: number): number {
  if (preFeeCents <= 0) return 0;
  const numerator = preFeeCents * STRIPE_PROCESSING_RATE + STRIPE_PROCESSING_FIXED_CENTS;
  const denominator = 2 - STRIPE_PROCESSING_RATE;
  return Math.ceil(numerator / denominator);
}

/**
 * Marketplace purchase fees (Phase 2 + live-auction split, Phase 12).
 *
 *  - feeSplitMode === 'buyer' (default, marketplace fixed-price): buyer
 *    covers 100% of the Stripe processing fee.
 *  - feeSplitMode === 'split' (live auctions / live-stream purchases /
 *    instant auction wins): buyer and seller each cover ~50% of the
 *    Stripe processing fee. Buyer pays their grossed-up half on top of
 *    subtotal + platformFee + intlFee; seller's half is deducted from
 *    sellerNet.
 *  - Platform application_fee_amount always covers: platformFee + intlFee
 *    + commission + sellerAbsorbedFee + TOTAL Stripe processing fee
 *    (Stripe deducts the processing fee from the platform side of the
 *    Connect transfer, regardless of which party economically funded it).
 */
export function calculateFees(
  subtotalCents: number,
  opts?: {
    isInternational?: boolean;
    platformFeeCentsOverride?: number;
    sellerAbsorbedFeeCentsOverride?: number;
    commissionRate?: number;
    /** Exact commission (weekly tiered policy); overrides commissionRate math. */
    commissionCentsOverride?: number;
    /**
     * Other non-processing amounts the Stripe charge also carries (shipping,
     * sales tax, buyer-paid insurance). They never affect the platform fee
     * threshold or commission, but they are part of the grossed-up
     * processing-fee base. Callers still add them to the charge themselves:
     * buyerTotal excludes them.
     */
    extraChargeCents?: number;
    feeSplitMode?: "buyer" | "split" | "seller_absorbed";
  },
) {
  const platformFee =
    typeof opts?.platformFeeCentsOverride === "number"
      ? Math.max(0, Math.round(opts.platformFeeCentsOverride))
      : marketplaceBuyerPlatformFeeCents(subtotalCents);
  const intlFee = opts?.isInternational
    ? Math.round(subtotalCents * INTL_PROCESSING_FEE_RATE)
    : 0;
  // Bundle discount: seller absorbs the difference so platform still nets
  // the same per-order margin even when the buyer fee is waived.
  const sellerAbsorbedFee = typeof opts?.sellerAbsorbedFeeCentsOverride === "number"
    ? Math.max(0, Math.round(opts.sellerAbsorbedFeeCentsOverride))
    : Math.max(0, BUYER_PLATFORM_FEE_CENTS - platformFee);
  const commissionRate = typeof opts?.commissionRate === "number"
    ? opts.commissionRate
    : MARKETPLACE_COMMISSION_RATE;
  const commissionCents = typeof opts?.commissionCentsOverride === "number"
    ? Math.max(0, Math.round(opts.commissionCentsOverride))
    : Math.round(subtotalCents * commissionRate);
  const extraChargeCents = Math.max(0, Math.round(opts?.extraChargeCents ?? 0));
  const preFeeBuyerCents = subtotalCents + platformFee + intlFee;
  const processingBaseCents = preFeeBuyerCents + extraChargeCents;

  const splitMode = opts?.feeSplitMode ?? "buyer";
  const buyerProcessingFee = splitMode === "seller_absorbed"
    ? 0
    : splitMode === "split"
      ? buyerHalfStripeFeeCents(processingBaseCents)
      : grossedUpStripeFeeCents(processingBaseCents);
  const buyerTotal = preFeeBuyerCents + buyerProcessingFee;

  // Actual Stripe fee Stripe will deduct from the charge on the buyer total.
  const totalProcessingFee = Math.round(
    (buyerTotal + extraChargeCents) * STRIPE_PROCESSING_RATE + STRIPE_PROCESSING_FIXED_CENTS,
  );
  const sellerProcessingFee = splitMode === "seller_absorbed"
    ? totalProcessingFee
    : splitMode === "split"
      ? Math.max(0, totalProcessingFee - buyerProcessingFee)
      : 0;

  const applicationFee =
    platformFee + intlFee + commissionCents + sellerAbsorbedFee + totalProcessingFee;
  const sellerNet = subtotalCents - commissionCents - sellerAbsorbedFee - sellerProcessingFee;
  return {
    subtotalCents,
    platformFee,
    sellerAbsorbedFee,
    intlFee,
    commissionCents,
    commissionRate,
    // Total Stripe processing fee Stripe will deduct from the charge.
    processingFee: totalProcessingFee,
    // Portion of the Stripe fee added to the buyer's total.
    buyerProcessingFee,
    // Portion of the Stripe fee deducted from the seller's payout.
    sellerProcessingFee,
    feeSplitMode: splitMode,
    isInternational: Boolean(opts?.isInternational),
    applicationFee,
    sellerNet,
    buyerServiceFee: platformFee,
    buyerTotal,
    extraChargeCents,
    processingBaseCents,
  };
}


/**
 * Tip / shoutout fees.
 *  - Buyer pays the exact tip amount (no extra service fee on top).
 *  - Platform takes 10% as application fee.
 *  - Streamer payout = tip - 10%.
 */
export function calculateTipFees(tipCents: number) {
  const platformFee = Math.round(tipCents * TIP_PLATFORM_FEE_RATE);
  const streamerPayout = tipCents - platformFee;
  return {
    subtotalCents: tipCents,
    platformFee,
    streamerPayout,
    buyerServiceFee: 0,
    buyerTotal: tipCents,
  };
}

/**
 * Promotion duration mapping. Promotion payments go directly to the platform
 * (no Connect transfer), and buy time on the discoverability boost.
 *
 *   $1  -> 5 minutes
 *   $5  -> 15 minutes
 *   $10 -> 25 minutes
 *   custom amounts scale piecewise-linearly between/above the anchors.
 */
export function promotionDurationSeconds(amountCents: number): number {
  const dollars = amountCents / 100;
  let minutes: number;
  if (dollars <= 1) minutes = 5;
  else if (dollars <= 5) minutes = 5 + (dollars - 1) * 2.5;          // $1→5, $5→15
  else if (dollars <= 10) minutes = 15 + (dollars - 5) * 2;          // $5→15, $10→25
  else minutes = 25 + (dollars - 10) * 2;                            // linear above
  return Math.max(60, Math.round(minutes * 60));
}
