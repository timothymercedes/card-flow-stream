/**
 * The name of the buyer's card processing line (pure, client-safe).
 * Owner rule, Dec 17 2026: it stays "Card processing" until Stripe and legal counsel confirm the preferred name
 * "Buyer Platform Fee". The name is an Owner-only setting in the database; it changes wording only — never an amount,
 * a rate or who pays.
 */
export const BUYER_FEE_LABELS = ["card_processing", "buyer_platform_fee"] as const;
export type BuyerFeeLabel = (typeof BUYER_FEE_LABELS)[number];
export const DEFAULT_BUYER_FEE_LABEL: BuyerFeeLabel = "card_processing";
export const BUYER_FEE_LABEL_NAME: Record<BuyerFeeLabel, string> = { card_processing: "Card processing", buyer_platform_fee: "Buyer Platform Fee" };
/** A written compliance record of at least this many characters is required before the preferred name can be used. */
export const COMPLIANCE_NOTE_MIN = 20;

/** Anything that is not clearly the approved alternative shows the compliant name. */
export const readBuyerFeeLabel = (v: unknown): BuyerFeeLabel => (v === "buyer_platform_fee" ? "buyer_platform_fee" : DEFAULT_BUYER_FEE_LABEL);

/** The line name with the same ending the screen already uses ("Card processing fee" / "Card processing"). */
export function buyerFeeLineName(label: BuyerFeeLabel, withFee = true): string {
  return label === "buyer_platform_fee" ? BUYER_FEE_LABEL_NAME.buyer_platform_fee : withFee ? "Card processing fee" : "Card processing";
}

/** Renames a ready-made line ("Card processing fee", "Card processing") and leaves every other line alone. */
export function renameBuyerFeeLine(text: string, label: BuyerFeeLabel): string {
  if (label === DEFAULT_BUYER_FEE_LABEL) return text;
  return text === "Card processing fee" || text === "Card processing" ? BUYER_FEE_LABEL_NAME.buyer_platform_fee : text;
}
