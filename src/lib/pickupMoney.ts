// Local Pickup money rules that the app works out itself. The database enforces the same limits again.

/**
 * How one refund is divided when the buyer paid partly with Compensation Wallet credit: the card first, never more than the
 * card paid; the rest returns to the wallet, never more than the credit used. Null when the refund would exceed what was paid.
 */
export function splitPickupRefund(p: { amountCents: number; cardPaidCents: number; refundedSoFarCents: number; creditUsedCents: number; creditRestoredCents: number }): { cardCents: number; creditCents: number } | null {
  if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) return null;
  const cardLeft = Math.max(0, p.cardPaidCents - (p.refundedSoFarCents - p.creditRestoredCents));
  const cardCents = Math.min(p.amountCents, cardLeft);
  const creditCents = p.amountCents - cardCents;
  if (creditCents > p.creditUsedCents - p.creditRestoredCents) return null;
  return { cardCents, creditCents };
}

/**
 * The lines of one pickup sale. The 2% protection fee is the buyer's, on top of the item price, and belongs to the
 * Verification Fund; the seller commission and the seller's earnings come out of the item price only.
 */
export function pickupMoneyLines(p: { merchandiseCents: number; commissionCents: number; protectionFeeCents: number; processingFeeCents: number; taxCents: number; creditCents?: number }) {
  const credit = p.creditCents ?? 0;
  return {
    sellerEarningsCents: p.merchandiseCents - p.commissionCents,
    commissionCents: p.commissionCents,
    verificationFundCents: p.protectionFeeCents,
    taxHeldCents: p.taxCents,
    buyerPriceCents: p.merchandiseCents + p.protectionFeeCents + p.processingFeeCents + p.taxCents,
    cardCents: p.merchandiseCents + p.protectionFeeCents + p.processingFeeCents + p.taxCents - credit,
  };
}
