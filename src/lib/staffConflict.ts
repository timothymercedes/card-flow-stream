// Conflict-of-interest rule for staff who also buy or sell: nobody decides a money or case matter they are part of.
export const OWN_SALE_REFUSAL = "This is your own sale, so another authorized person must decide its payout.";
export function isOwnSale(actorId: string | null | undefined, sellerId: string | null | undefined): boolean {
  return !!actorId && !!sellerId && actorId === sellerId;
}
export const OWN_PURCHASE_REFUSAL = "This is your own purchase, so another authorized person must decide its refund.";
export function isOwnPurchase(actorId: string | null | undefined, buyerId: string | null | undefined): boolean {
  return !!actorId && !!buyerId && actorId === buyerId;
}
