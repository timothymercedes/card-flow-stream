/**
 * Who pays card processing (pure, client-safe). Owner decision Dec 8 2026, Master Platform Improvement:
 *  - Marketplace and Vault sales: the seller pays card processing; the buyer pays none.
 *  - Live Smart Checkout (Owner, Dec 8 2026, reconfirmed Dec 12 2026): no buyer platform fee. The buyer pays a
 *    card processing line only where it is permitted and disclosed (a US credit card in a state that allows it),
 *    never above the cap or the processor's real cost; PullBid Live absorbs the small remainder. Where a buyer may
 *    not be asked (debit, prepaid, unknown, outside the US, listed states) the seller pays processing.
 *    There is no payment counter: the rule is the same for every win in a show.
 * The Live rule is the only Live rule (Owner, Dec 17 2026: every payment counter removed). The Marketplace rule
 * replaces the earlier one only where the owner has released it: test payments always use it so it can be
 * reviewed, real payments keep buyer-paid processing until the release setting is "true".
 * PB Store and PB Bazaar never use this module.
 */
export type FeeSplitMode = "buyer" | "seller_absorbed";
export const FEE_RULES_RELEASE_SETTING = "MARKETPLACE_SELLER_PROCESSING_RELEASED";

export function feeRulesReleased(setting: string | undefined | null): boolean {
  return setting === "true";
}

/** Marketplace and Vault: seller-paid processing in test payments, and in real payments once released. */
export function marketplaceProcessingMode(environment: "sandbox" | "live", releaseSetting: string | undefined | null): FeeSplitMode {
  return environment === "sandbox" || feeRulesReleased(releaseSetting) ? "seller_absorbed" : "buyer";
}

/**
 * Where a buyer may be asked to pay card processing. Conservative on purpose: anything not clearly a
 * US credit card in a state that allows it falls to the seller. The state list and the cap are settings
 * for the owner's legal review, not legal advice; they must be confirmed before real payments use them.
 */
export type SurchargeRules = { prohibitedStates: readonly string[]; maxRate: number };
export const DEFAULT_SURCHARGE_RULES: SurchargeRules = { prohibitedStates: ["CT", "MA", "ME", "PR"], maxRate: 0.03 };

export type BuyerCard = { funding?: string | null; buyerCountry?: string | null; buyerState?: string | null };

export function buyerMayPayProcessing(card: BuyerCard, rules: SurchargeRules = DEFAULT_SURCHARGE_RULES): { allowed: boolean; reason: "ok" | "not_credit" | "outside_us" | "state" } {
  if ((card.funding ?? "").toLowerCase() !== "credit") return { allowed: false, reason: "not_credit" };
  if ((card.buyerCountry ?? "").toUpperCase() !== "US") return { allowed: false, reason: "outside_us" };
  if (rules.prohibitedStates.includes((card.buyerState ?? "").toUpperCase())) return { allowed: false, reason: "state" };
  return { allowed: true, reason: "ok" };
}

/** The most a buyer can be asked to pay toward processing on a charge; the seller covers anything above it. */
export function cappedBuyerProcessingCents(buyerProcessingCents: number, chargeBeforeFeeCents: number, rules: SurchargeRules = DEFAULT_SURCHARGE_RULES): number {
  const cap = Math.floor(Math.max(0, chargeBeforeFeeCents) * rules.maxRate);
  return Math.max(0, Math.min(Math.round(buyerProcessingCents), cap));
}

/**
 * Live fee rules for one payment (Owner, Dec 17 2026): the same on every win in a show, with no payment counter and
 * no buyer platform fee. A permitted US credit card pays a capped, disclosed processing line; otherwise the seller pays.
 */
export function liveFeeRules(opts: { card?: BuyerCard; rules?: SurchargeRules } = {}): { platformFeeCents: number; mode: FeeSplitMode; reason: string; buyerProcessingCapRate?: number } {
  const rules = opts.rules ?? DEFAULT_SURCHARGE_RULES;
  const may = buyerMayPayProcessing(opts.card ?? {}, rules);
  // Not permitted: the seller pays processing and the buyer pays none.
  if (!may.allowed) return { platformFeeCents: 0, mode: "seller_absorbed", reason: may.reason };
  // Permitted: a capped, disclosed buyer line; PullBid Live absorbs what the cap leaves uncovered.
  return { platformFeeCents: 0, mode: "buyer", reason: "ok", buyerProcessingCapRate: rules.maxRate };
}

/**
 * Compare the processing fee the app estimated with the fee Stripe actually took.
 * A difference is recorded, never silently kept: a positive buyer-side excess must be refunded or credited,
 * and it is never platform revenue.
 */
export function reconcileProcessingFee(input: { estimatedCents: number; actualCents: number; buyerPaidCents: number }): { differenceCents: number; buyerExcessCents: number; sellerAdjustmentCents: number } {
  const estimated = Math.round(input.estimatedCents), actual = Math.round(input.actualCents), buyerPaid = Math.max(0, Math.round(input.buyerPaidCents));
  const differenceCents = actual - estimated;
  // The buyer never pays more than the real fee; the seller side absorbs the rest of any difference.
  const buyerExcessCents = Math.max(0, buyerPaid - actual);
  const sellerAdjustmentCents = buyerPaid > 0 ? Math.max(0, actual - buyerPaid) - Math.max(0, estimated - buyerPaid) : differenceCents;
  return { differenceCents, buyerExcessCents, sellerAdjustmentCents };
}
