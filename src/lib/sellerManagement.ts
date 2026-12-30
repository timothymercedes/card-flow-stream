export const SELLER_MANAGEMENT = [
  { key: 'business', title: 'Business Overview', note: 'Paid sales, refunds and recorded earnings.' },
  { key: 'performance', title: 'Seller Performance', note: 'Ratings, completion, shipping and customer feedback.' },
  { key: 'analytics', title: 'Sales Analytics', note: 'Sales reports and trends. Balances and bank details stay in Sales & Wallet.' },
  { key: 'rate', title: 'Seller Tier & Benefits', note: 'Your selling rate, next tier and promotional benefits.' },
  { key: 'payouts', title: 'Sales & Wallet', note: 'Available funds, holds and withdrawal history.' },
  { key: 'listings', title: 'Inventory & Listings', note: 'Active items, drafts and past listings.' },
  { key: 'live', title: 'Live Auctions', note: 'Upcoming shows and each show’s sales summary.' },
  { key: 'shipping', title: 'Shipping Center', note: 'Shipping profiles, purchased labels and Smart Bundles.' },
  { key: 'pickup', title: 'Local Pickup', note: 'Appointments and handover steps.' },
  { key: 'mystore', title: 'Store Management', note: 'Store identity, design and public storefront.' },
  { key: 'disputes', title: 'Disputes & Returns', note: 'Claims, responses and retained case history.' },
  { key: 'activity', title: 'Recent Activity', note: 'Recorded payment, shipping, delivery and refund events.' },
] as const;
export function performanceMetrics(orders: any[], reviews: any[]) {
  const terminal = orders.filter(o => (o.paid_at || ['paid','refunded'].includes(o.payment_status)) && (['delivered','completed','cancelled','canceled'].includes(o.status) || o.payment_status === 'refunded'));
  const shipped = orders.filter(o => o.shipped_at && o.shipping_due_at);
  const rating = reviews.filter(r => Number(r.rating) > 0);
  const average = (field: string) => { const rs = reviews.filter(r => Number(r[field]) > 0); return rs.length ? rs.reduce((n, r) => n + Number(r[field]), 0) / rs.length : null; };
  return {
    rating: rating.length ? average('rating') : null,
    completion: terminal.length ? terminal.filter(o => ['delivered','completed'].includes(o.status) && o.payment_status === 'paid').length / terminal.length * 100 : null,
    cancellation: terminal.length ? terminal.filter(o => ['cancelled','canceled'].includes(o.status)).length / terminal.length * 100 : null,
    onTime: shipped.length ? shipped.filter(o => Date.parse(o.shipped_at) <= Date.parse(o.shipping_due_at)).length / shipped.length * 100 : null,
    communication: average('communication_rating'),
  };
}

/** The one name each Seller Hub section carries in every menu, heading and card. */
export const sellerSectionTitle = (key: string, fallback: string): string => SELLER_MANAGEMENT.find((s) => s.key === key)?.title ?? fallback;
