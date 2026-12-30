// Screen-side twin of the database rule payout_lock_holds_money / staff_release_payout_lock. The database decides;
// these only choose what the staff screen offers and say why before a request is sent.
import { OWN_SALE_REFUSAL, isOwnSale } from "./staffConflict";

/** A lock holds money only while its order is paid and has no refund on it. A missing order holds nothing. */
export function lockHoldsMoney(order: { payment_status?: string | null; refunded_amount?: number | string | null } | null | undefined): boolean {
  return !!order && order.payment_status === "paid" && Number(order.refunded_amount ?? 0) === 0;
}

export function lockReleaseProblem(input: { viewerId: string | null; sellerId: string; holdsMoney: boolean; reason: string }): string | null {
  if (isOwnSale(input.viewerId, input.sellerId)) return OWN_SALE_REFUSAL;
  if (input.holdsMoney) return "This lock still holds money for an open order. Decide its refund, dispute or hold instead.";
  if (input.reason.trim().length < 3) return "Write a short reason for the record first.";
  return null;
}
