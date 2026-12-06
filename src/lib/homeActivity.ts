/** Pure publication contract; never pass buyer fields to the homepage. */
export type SaleEvidence = { completed: boolean; paid: boolean; refunded: boolean; cancelled: boolean; disputed: boolean; title: string; imageUrl: string | null; finalPrice: number; soldAt: string; division: 'marketplace' | 'pb_store' | 'bazaar' | 'live' };
export function publicCompletedSale(sale: SaleEvidence) {
  if (!sale.completed || !sale.paid || sale.refunded || sale.cancelled || sale.disputed || !Number.isFinite(sale.finalPrice) || sale.finalPrice < 0) return null;
  return { title: sale.title, imageUrl: sale.imageUrl, finalPrice: sale.finalPrice, soldAt: sale.soldAt, division: sale.division, purchasable: false as const };
}
