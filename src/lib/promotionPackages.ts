/** Server-enforced stream promotion packages (cents). Buyers pick one; no free-form amounts. */
export const PROMOTION_PACKAGES_CENTS = [100, 500, 1000, 2500, 5000] as const;

export function isPromotionPackage(amountCents: number): boolean {
  return (PROMOTION_PACKAGES_CENTS as readonly number[]).includes(amountCents);
}
