/**
 * The one approved fee schedule (pure, client-safe). Every public pricing page reads its numbers from here, and
 * every number here is the same constant the payment calculations use (feePolicy.ts, introPromotion.ts), so what
 * members read and what they are charged cannot drift apart. approvedFeeSchedule.test.ts proves the two agree.
 *
 * Changing a fee: change the constant in feePolicy.ts / introPromotion.ts with the Owner's approval, raise the
 * version, and add a history line. Never write a rate into a page.
 */
import { COMMISSION_BASE_RATE, COMMISSION_TIER_CENTS, COMMISSION_UPPER_RATE, LIVE_BUYER_PAID_TRANSACTIONS, LIVE_PLATFORM_FEE_RATE, MARKETPLACE_BUYER_FEE_CENTS, VIP_THRESHOLD_CENTS } from "./feePolicy";
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_RATE } from "./introPromotion";

export const FEE_SCHEDULE_VERSION = "2026-12-17";
export const FEE_SCHEDULE_HISTORY: readonly { version: string; change: string }[] = [
  { version: "2026-11-27", change: "Weekly commission 5% / 8%; Live 2% buyer fee (max $5) and buyer-paid processing on the first 5 payments per show." },
  { version: "2026-11-30", change: "First-time seller promotion approved: 3% for 14 days or $3,000, whichever comes first." },
  { version: "2026-12-07", change: "Marketplace buyer platform fee removed." },
  { version: "2026-12-17", change: "Live buyer platform fee removed. Live card processing: buyer pays on the first 3 payments per show, seller from the 4th. Company retail named PB Store and PB Bazaar." },
];

export const COMPANY_RETAIL_DIVISIONS = ["PB Store", "PB Bazaar"] as const;

export const APPROVED_FEE_SCHEDULE = {
  version: FEE_SCHEDULE_VERSION,
  commission: { baseRate: COMMISSION_BASE_RATE, weeklyTierCents: COMMISSION_TIER_CENTS, upperRate: COMMISSION_UPPER_RATE },
  vipReview: { weeklyDeliveredCents: VIP_THRESHOLD_CENTS, approvedRate: COMMISSION_BASE_RATE },
  firstTimeSeller: { rate: INTRO_PROMO_RATE, days: INTRO_PROMO_DAYS, capCents: INTRO_PROMO_CAP_CENTS },
  buyerPlatformFee: { marketplaceCents: MARKETPLACE_BUYER_FEE_CENTS, liveRate: LIVE_PLATFORM_FEE_RATE },
  cardProcessing: { marketplacePaidBy: "buyer" as const, liveBuyerPaidPaymentsPerShow: LIVE_BUYER_PAID_TRANSACTIONS },
} as const;

export const feePct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
export const feeUsd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0 })}`;
const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];
export const feeOrdinal = (n: number) => ORDINAL[n] ?? `${n}th`;
