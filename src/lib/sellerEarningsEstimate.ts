// The public Seller Earnings Calculator's arithmetic. Every rate comes from the approved schedule the checkout and
// the payout records use (approvedFeeSchedule.ts, sellerTiers.ts); nothing here is a rate of its own.
import { APPROVED_FEE_SCHEDULE } from "./approvedFeeSchedule";
import { ILLUSTRATIVE_TRADITIONAL, SELLER_TIERS_ACTIVE, sellingFeeCents, tierForSales, type SellerTier } from "./sellerTiers";

export type SaleChannel = "marketplace" | "live";
/** Card processing on one payment: 2.9% plus $0.30, the same figures the payment code uses (checked by a test). */
export const CARD_PROCESSING = { bps: 290, fixedCents: 30 } as const;
const PERIOD_DAYS = 30;
const whole = (v: number) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/**
 * Today's selling fee: the weekly rule (a lower rate on the first part of each week's sales, the standard rate above
 * it), with the 30 days of sales spread evenly over the weeks. Once the seller tiers are switched on, the tier rate.
 */
export function sellingFeeToday(salesCents: number, tier: SellerTier, tiersActive = SELLER_TIERS_ACTIVE): number {
  const sales = whole(salesCents);
  if (tiersActive) return sellingFeeCents(sales, tier.rateBps);
  const c = APPROVED_FEE_SCHEDULE.commission;
  const lowPart = Math.min(sales, Math.round((c.weeklyTierCents * PERIOD_DAYS) / 7));
  return Math.round(lowPart * c.baseRate + (sales - lowPart) * c.upperRate);
}

export type SellerEstimate = ReturnType<typeof sellerEarningsEstimate>;

/**
 * `salesCents` is 30 days of delivered sales. The number of transactions is always worked out from the sales and the
 * average sale, so the three can never disagree: no sales means no transactions and no fees, and an average larger
 * than the sales counts as one transaction.
 *
 * Card processing follows the approved rule: Marketplace buyers pay it. Live Auction buyers pay it where their card
 * and location allow, and the seller pays it on the payments where they do not, so Live shows both ends.
 */
export function sellerEarningsEstimate(input: { salesCents: number; averageCents: number; channel: SaleChannel; tiersActive?: boolean }) {
  const sales = whole(input.salesCents);
  const asked = whole(input.averageCents);
  const average = sales === 0 ? 0 : Math.min(sales, asked || sales);
  const transactions = sales === 0 ? 0 : Math.max(1, Math.round(sales / average));
  const tier = tierForSales(sales);
  const tiersActive = input.tiersActive ?? SELLER_TIERS_ACTIVE;
  const sellingFee = sellingFeeToday(sales, tier, tiersActive);
  const tierFee = sellingFeeCents(sales, tier.rateBps);
  const processingAll = sales === 0 ? 0 : Math.round((sales * CARD_PROCESSING.bps) / 10_000) + transactions * CARD_PROCESSING.fixedCents;
  const sellerProcessingMax = input.channel === "live" ? processingAll : 0;
  const traditional = sales === 0 ? 0 : sellingFeeCents(sales, ILLUSTRATIVE_TRADITIONAL.feeBps) + Math.round((sales * ILLUSTRATIVE_TRADITIONAL.processingBps) / 10_000) + transactions * ILLUSTRATIVE_TRADITIONAL.processingFixedCents;
  const savings = Math.max(0, traditional - sellingFee);
  const savingsLowest = Math.max(0, traditional - sellingFee - sellerProcessingMax);
  return {
    salesCents: sales, averageCents: average, transactions, averageAdjusted: sales > 0 && asked > sales,
    tier, tiersActive, sellingFeeCents: sellingFee, tierFeeCents: tierFee,
    sellerProcessingCents: 0, sellerProcessingMaxCents: sellerProcessingMax,
    proceedsCents: sales - sellingFee, proceedsLowestCents: Math.max(0, sales - sellingFee - sellerProcessingMax),
    traditionalFeeCents: traditional,
    monthlySavingsCents: savings, monthlySavingsLowestCents: savingsLowest,
    annualSavingsCents: savings * 12, annualSavingsLowestCents: savingsLowest * 12,
  };
}
