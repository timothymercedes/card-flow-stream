export type AddressCorrectionOrder = { buyer_id: string; payment_status: string; status: string; tracking_number: string | null; label_transaction_id: string | null; ship_state: string | null; ship_country: string | null };

/** Paid-tax and label invariants for a buyer's pre-fulfillment address correction. */
export function addressCorrectionProblem(order: AddressCorrectionOrder, buyerId: string, state: string, country: string): string | null {
  if (order.buyer_id !== buyerId) return 'Only the buyer can correct this delivery address.';
  if (order.payment_status !== 'paid' || order.status !== 'pending' || order.tracking_number || order.label_transaction_id) return 'This order can no longer change its delivery address.';
  if ((order.ship_state ?? '').toUpperCase() !== state.toUpperCase() || (order.ship_country ?? 'US').toUpperCase() !== country.toUpperCase()) return 'A different state or country needs a new checkout so tax can be recalculated.';
  return null;
}
