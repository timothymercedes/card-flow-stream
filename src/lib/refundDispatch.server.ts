/**
 * Decides, from Stripe's own record of the payment, which refund flow an order needs,
 * and runs the reversal-first flow when the seller was paid by separate transfers.
 * Returns "legacy" when today's refund call is the correct one, so the existing
 * destination-charge path stays exactly as it is.
 */
import { chooseRefundPath, refundCaseKeyForOrder } from "@/lib/refundRouting";
import { refundWithReversalFirst, type RefundCase, type RefundCaseStore, type RefundStripe } from "@/lib/refundOrder.server";
import { RefundStoreUnavailableError } from "@/lib/refundCaseStore.server";

export interface DispatchStripe extends RefundStripe {
  paymentIntents: {
    retrieve(id: string): Promise<{ id: string; livemode: boolean; latest_charge?: unknown; transfer_group?: string | null; transfer_data?: { destination?: unknown } | null }>;
  };
}
export type DispatchResult =
  | { kind: "legacy" }
  | { kind: "case"; refundCase: RefundCase }
  | { kind: "refused"; reason: string };

export async function dispatchRefund(p: {
  stripe: DispatchStripe; store: RefundCaseStore;
  order: { id: string; seller_id: string | null }; paymentIntentId: string;
  /** Real-money refunds under the new model stay closed until the owner releases the cutover. */
  liveSeparateTransfersReleased: boolean;
  /** Optional partial amount and a separate case key for a delivered return. */
  refundCents?: number;
  caseKey?: string;
}): Promise<DispatchResult> {
  const pi = await p.stripe.paymentIntents.retrieve(p.paymentIntentId);
  const path = chooseRefundPath({ destination: pi.transfer_data?.destination, transferGroup: pi.transfer_group ?? null });
  if (path !== "separate_transfers") return { kind: "legacy" };
  if (!p.order.seller_id) return { kind: "refused", reason: "This refund needs staff review: the order has no seller on record." };
  if (pi.livemode && !p.liveSeparateTransfersReleased) {
    return { kind: "refused", reason: "This refund needs staff review: refunds for this payment type are not released yet." };
  }
  try {
    const refundCase = await refundWithReversalFirst(p.stripe, p.store, {
      environment: pi.livemode ? "live" : "sandbox",
      caseKey: p.caseKey ?? refundCaseKeyForOrder(p.order.id),
      orderId: p.order.id, sellerId: p.order.seller_id, paymentIntentId: pi.id,
      ...(p.refundCents != null ? { refundCents: p.refundCents } : {}),
    });
    return { kind: "case", refundCase };
  } catch (e) {
    if (e instanceof RefundStoreUnavailableError) {
      return { kind: "refused", reason: "This refund needs staff review: refund records are not set up yet, so nothing was refunded." };
    }
    throw e;
  }
}
