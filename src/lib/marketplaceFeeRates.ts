/**
 * Public (non-secret) buyer-facing fee constants mirrored from
 * `src/lib/stripe.server.ts` so client UIs (e.g. cart preview) can show
 * the same numbers Stripe will charge at checkout WITHOUT a server round
 * trip. Keep these in sync with the server file.
 */
/** Base constant only; real Marketplace/Live buyer fees come from src/lib/feePolicy.ts. */
export const BUYER_PLATFORM_FEE_CENTS = 0;
export const INTL_PROCESSING_FEE_RATE = 0.04; // 4%

// Backward-compatible names; the canonical values and logic live in feePolicy.
export {
  MARKETPLACE_BUYER_FEE_MIN_SUBTOTAL_CENTS as MARKETPLACE_PLATFORM_FEE_THRESHOLD_CENTS,
  marketplaceBuyerPlatformFeeCents as marketplacePlatformFeeCents,
} from "./feePolicy";
