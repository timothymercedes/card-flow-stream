/**
 * The one approved fee schedule (pure, client-safe). Every public pricing page reads its numbers from here, and
 * every number here is the same constant the payment calculations use (feePolicy.ts, introPromotion.ts), so what
 * members read and what they are charged cannot drift apart. approvedFeeSchedule.test.ts proves the two agree.
 *
 * Changing a fee: change the constant in feePolicy.ts / introPromotion.ts with the Owner's approval, raise the
 * version, and add a history line. Never write a rate into a page.
 */
import { COMMISSION_BASE_RATE, COMMISSION_TIER_CENTS, COMMISSION_UPPER_RATE, LIVE_PLATFORM_FEE_RATE, MARKETPLACE_BUYER_FEE_CENTS, VIP_THRESHOLD_CENTS } from "./feePolicy";
import { DEFAULT_SURCHARGE_RULES } from "./processingPolicy";
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_RATE, INTRO_PROMO_RATE_REVISED } from "./introPromotion";
import { LOWEST_TIER, PROTECTION_DAYS, SELLER_TIERS, SELLER_TIERS_ACTIVE, STANDARD_RATE_BPS, TIER_WINDOW_DAYS, ratePct } from "./sellerTiers";

export const FEE_SCHEDULE_VERSION = "2026-12-22.3";
export const FEE_SCHEDULE_HISTORY: readonly { version: string; change: string }[] = [
  { version: "2026-11-27", change: "Weekly commission 5% / 8%; Live 2% buyer fee (max $5) and buyer-paid processing on the first 5 payments per show." },
  { version: "2026-11-30", change: "First-time seller promotion approved: 3% for 14 days or $3,000, whichever comes first." },
  { version: "2026-12-07", change: "Marketplace buyer platform fee removed." },
  { version: "2026-12-17", change: "Live buyer platform fee removed. Live card processing: buyer pays on the first 3 payments per show, seller from the 4th. Company retail named PB Store and PB Bazaar." },
  { version: "2026-12-17.2", change: "Live payment counters removed. Live card processing is the same on every payment: a permitted US credit card pays a capped processing line, otherwise the seller pays. One combined payment carries the fixed amount once." },
  { version: "2026-12-17.3", change: "First-time seller promotion limit worded as $3,000 in delivered sales: a paid sale holds its place toward the limit until it is delivered, so 3% never applies to more than $3,000. No rate changed." },
  { version: "2026-12-22", change: "Seven seller tiers replace the weekly 5% / 8% commission: 8% to begin with, down to 3%, by eligible delivered sales of the last 30 days, with 30 days of rate protection. First-time seller promotion is 5% for sellers enrolled from this date; a seller enrolled earlier keeps the rate they were given. Sales charged before this date keep their fee." },
  { version: "2026-12-22.2", change: "First-time seller promotion revised: 5% starting with the seller's first paid sale (no longer with approval), for at least 14 days; when fewer than 15 sales are completed after the 14 days it continues until the 15th; $3,000 in eligible delivered sales remains the absolute limit. A seller approved under the earlier terms keeps them. No rate changed." },
  { version: "2026-12-22.3", change: "For the first-time seller promotion's 15-sale extension, each eligible successful payment counts before delivery. The separate $3,000 eligible delivered-sales limit is unchanged. No rate changed." },
];

export const COMPANY_RETAIL_DIVISIONS = ["PB Store", "PB Bazaar"] as const;

export const APPROVED_FEE_SCHEDULE = {
  version: FEE_SCHEDULE_VERSION,
  /** The weekly rule charged until Dec 22 2026. Kept for the orders it priced and for the switch-off; the tiers in sellerTiers.ts price sales now. */
  commission: { baseRate: COMMISSION_BASE_RATE, weeklyTierCents: COMMISSION_TIER_CENTS, upperRate: COMMISSION_UPPER_RATE },
  vipReview: { weeklyDeliveredCents: VIP_THRESHOLD_CENTS, approvedRate: COMMISSION_BASE_RATE },
  firstTimeSeller: { rate: INTRO_PROMO_RATE, days: INTRO_PROMO_DAYS, minSales: INTRO_PROMO_MIN_SALES, capCents: INTRO_PROMO_CAP_CENTS, startsWith: "first_paid_sale" as const },
  buyerPlatformFee: { marketplaceCents: MARKETPLACE_BUYER_FEE_CENTS, liveRate: LIVE_PLATFORM_FEE_RATE },
  cardProcessing: { marketplacePaidBy: "buyer" as const, live: { paymentCounter: null, buyerPaysOn: "permitted_us_credit_card" as const, buyerMaxRate: DEFAULT_SURCHARGE_RULES.maxRate, sellerPaysInStates: DEFAULT_SURCHARGE_RULES.prohibitedStates, fixedAmountPerCombinedPayment: 1 } },
} as const;

/** The new seller promotion that goes with the seller tiers (Owner, Dec 17 2026). Pages that present the tiers use this; pages that state what is charged today use APPROVED_FEE_SCHEDULE.firstTimeSeller. The two are the same once the tiers are active. */
export const TIER_PROMOTION = { rate: INTRO_PROMO_RATE_REVISED, days: INTRO_PROMO_DAYS, minSales: INTRO_PROMO_MIN_SALES, capCents: INTRO_PROMO_CAP_CENTS } as const;
/** The figures every page fills into PROMO_SUMMARY / PROMO_SHORT. */
export const promoVars = (p: { rate: number; days: number; minSales: number; capCents: number } = TIER_PROMOTION) => ({ rate: feePct(p.rate), days: p.days, sales: p.minSales, cap: feeUsd(p.capCents) });
/** The first-time seller offer as the agreements state it (English, like the agreements). */
export function firstTimeOfferTerms(): string {
  const v = promoVars(APPROVED_FEE_SCHEDULE.firstTimeSeller);
  return `where PullBid Live has approved your promotional enrollment, the selling fee is ${v.rate} starting with your first paid sale, for at least ${v.days} days counted from that sale. If you have completed fewer than ${v.sales} sales when the ${v.days} days end, the offer continues until you have completed ${v.sales}. For this offer, a completed sale is an eligible successful payment; delivery is not required. ${v.cap} in eligible delivered merchandise sales is the absolute limit and ends the offer at any point, including during an extension. The offer is given once per verified person or business. Sales to yourself or to an account linked to you, and refunded, cancelled, disputed or fraudulent sales, do not get the offer rate and do not count as completed sales.`;
}

/**
 * The selling fee as agreements and notices state it: the seller tiers while they are charged, the weekly rule
 * otherwise. Built from the same lists the fee calculation uses, so an agreement can never state another rate.
 */
export function sellingFeeTerms(who: "you" | "seller"): string {
  const your = who === "you" ? "your" : "the seller's";
  if (!SELLER_TIERS_ACTIVE) {
    const c = APPROVED_FEE_SCHEDULE.commission;
    return `${feePct(c.baseRate)} on the first ${feeUsd(c.weeklyTierCents)} ${who === "you" ? "you sell" : "a seller sells"} in a week and ${feePct(c.upperRate)} on sales above ${feeUsd(c.weeklyTierCents)}. The week starts Monday at 12:00 am Eastern Time.`;
  }
  const steps = SELLER_TIERS.filter((t) => t.minCents > 0).map((t) => `${t.name} ${ratePct(t.rateBps)} from ${feeUsd(t.minCents)}`).join(", ");
  return `${ratePct(STANDARD_RATE_BPS)} of the eligible merchandise price of each Marketplace and Live Auction sale to begin with. The rate is lower once ${your} eligible delivered sales of the last ${TIER_WINDOW_DAYS} days reach a seller tier: ${steps}. A tier that is reached keeps its rate for ${PROTECTION_DAYS} days, after which the last ${TIER_WINDOW_DAYS} days are reviewed again. A new rate applies only to later sales; a fee already charged does not change. Shipping, sales tax, refunded, cancelled and disputed sales do not count toward a tier.`;
}
/** The same rule in a few words, for a line inside another sentence. */
export function sellingFeeShort(): string {
  const c = APPROVED_FEE_SCHEDULE.commission;
  return SELLER_TIERS_ACTIVE ? `${ratePct(STANDARD_RATE_BPS)} to begin with, down to ${ratePct(LOWEST_TIER.rateBps)} by seller tier` : `${feePct(c.baseRate)} on your first ${feeUsd(c.weeklyTierCents)} of sales each week, ${feePct(c.upperRate)} above`;
}

export const feePct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
export const feeUsd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0 })}`;
