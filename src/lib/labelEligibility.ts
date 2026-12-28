/**
 * A shipping label is paid for by PullBid Live, so it may only be bought for an order the buyer has really paid for
 * and that is still going ahead. Giveaway prizes have no buyer payment: the host pays that label on their own card.
 */
export const LABEL_NOT_PAID_MESSAGE = "This order isn't paid yet, so a label can't be bought for it.";
export const LABEL_ORDER_CLOSED_MESSAGE = "This order was cancelled or refunded, so a label can't be bought for it.";

import { sellerLabelAccessProblem, type ShippingStageFacts } from "./shippingStages";

export function labelPurchaseProblem(order: ShippingStageFacts & { is_giveaway?: boolean | null }): string | null {
  const status = order.status ?? "";
  const payment = order.payment_status ?? "";
  if (status === "cancelled" || status === "refunded" || payment === "refunded") return LABEL_ORDER_CLOSED_MESSAGE;
  const locked = sellerLabelAccessProblem(order);
  if (locked) return locked;
  if (order.is_giveaway) return null;
  return payment === "paid" ? null : LABEL_NOT_PAID_MESSAGE;
}
