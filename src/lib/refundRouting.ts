/**
 * Which refund flow a payment needs (pure).
 * - "destination": today's charge model. Stripe takes the seller's share back as part
 *   of the refund itself (reverse_transfer), so the existing refund call is correct.
 * - "separate_transfers": the platform charged the buyer and paid the seller later by
 *   its own transfers. The seller's share must be taken back first, confirmed, and only
 *   then is the buyer refunded (refundWithReversalFirst).
 * - "platform_only": no seller was paid from this payment.
 */
export type RefundPath = "destination" | "separate_transfers" | "platform_only";

export type PaymentShape = {
  /** payment_intent.transfer_data?.destination (id or object), when present. */
  destination?: unknown;
  transferGroup?: string | null;
};

const idOf = (v: unknown): string => (typeof v === "string" ? v : String((v as { id?: string } | null)?.id ?? ""));

export function chooseRefundPath(p: PaymentShape): RefundPath {
  if (idOf(p.destination)) return "destination";
  // Seller transfers under the new model are always grouped as orders_<order id>.
  if (typeof p.transferGroup === "string" && /^orders_[0-9a-f-]{8,}$/i.test(p.transferGroup)) return "separate_transfers";
  return "platform_only";
}

/** One refund case per order and attempt reason; stable across retries. */
export function refundCaseKeyForOrder(orderId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) throw new Error("Invalid order");
  return `order_${orderId}`;
}

export type RefundOutcome =
  | { refunded: true }
  | { refunded: false; pending: boolean; reason: string };

/** What the person pressing Refund is told. Never claims a refund Stripe has not confirmed. */
export function describeCaseOutcome(status: "refunded" | "refund_pending" | "pending_seller_recovery" | "refund_failed"): RefundOutcome {
  if (status === "refunded") return { refunded: true };
  if (status === "refund_failed") {
    return { refunded: false, pending: true, reason: "Stripe could not return the money to the buyer's card. Staff have been alerted; the buyer has not been refunded yet." };
  }
  if (status === "pending_seller_recovery") {
    return { refunded: false, pending: true, reason: "The refund is waiting: the seller's share could not be taken back yet. Staff have been alerted and the buyer has not been told it is refunded." };
  }
  return { refunded: false, pending: true, reason: "The refund has been started but Stripe has not confirmed it yet. Check again shortly; the order is not marked refunded." };
}
