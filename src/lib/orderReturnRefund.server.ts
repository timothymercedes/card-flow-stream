/** Server-only completion of a delivered return. The carrier delivery is the trigger; no browser can call this. */
import { getStripe } from "./paymentClients.server";
import { dispatchRefund, type DispatchStripe } from "./refundDispatch.server";
import { databaseRefundCaseStore, supabaseRefundCaseDb } from "./refundCaseStore.server";
import { describeCaseOutcome } from "./refundRouting";
import { refundOrderShare, recordOrderRefunded, type OrderRefundStripe } from "./orderRefund.server";
import { returnChargeCents, returnCommissionCents, returnRefundTargetCents } from "./orderReturns";

type Db = any;
const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));
const cents = (v: unknown) => Math.round(Number(v ?? 0));
const money = (v: unknown) => Math.round(Number(v ?? 0) * 100);

export type ReturnRefundResult = { ok: true; refundId: string; refundCents: number } | { ok: false; error: string };

/** Complete one return after EasyPost confirms delivery back to the seller. Safe to retry after any failed write. */
export async function completeOrderReturnRefund(db: Db, returnId: string): Promise<ReturnRefundResult> {
  const { data: row, error: readError } = await db.from("order_returns").select("*").eq("id", returnId).maybeSingle();
  if (readError) return { ok: false, error: missing(readError) ? "Returns are not switched on yet." : "The return could not be read." };
  if (!row) return { ok: false, error: "Return not found." };
  if (!["delivered", "refund_pending", "refunded"].includes(row.status)) return { ok: false, error: "The carrier has not confirmed delivery back to the seller yet." };
  const { data: order, error: orderError } = await db.from("orders").select("id,title,buyer_id,seller_id,amount,shipping_amount,tax_cents,commission_amount,company_retail,stripe_payment_intent_id,payment_status,final_charged_total_cents,seller_payout_amount,refunded_amount,refunded_tax_cents").eq("id", row.order_id).maybeSingle();
  if (orderError || !order) return { ok: false, error: "The original order could not be read. Staff must review the return." };
  const pi = String(order.stripe_payment_intent_id ?? "");
  if (!pi) return { ok: false, error: "This order has no payment to refund. Staff must review the return." };
  if (!["paid", "partial_refund"].includes(order.payment_status)) return { ok: false, error: "The order is not in a refundable paid state. Staff must review it." };

  const chargedCents = returnChargeCents(order);
  let refundCents = Number(row.refund_cents ?? 0);
  let refundId = String(row.refund_id ?? "");
  let providerComplete = row.status === "refunded" && !!refundId;
  try {
    if (!providerComplete) {
      const postageCents = Number(row.label_postage_cents);
      if (!Number.isSafeInteger(postageCents) || postageCents < 0) throw new Error("The return label's postage is not recorded. Staff must review it before a refund.");
      refundCents = returnRefundTargetCents({ chargedCents, postageCents });
      if (refundCents <= 0) throw new Error("Return postage uses the whole refundable amount. Staff must review this return.");
      const stripe = getStripe() as unknown as OrderRefundStripe & DispatchStripe;
      const dispatch = await dispatchRefund({
        stripe, store: databaseRefundCaseStore(supabaseRefundCaseDb(db)),
        order: { id: order.id, seller_id: order.seller_id ?? null }, paymentIntentId: pi,
        liveSeparateTransfersReleased: process.env["SCT_LIVE_REFUNDS_RELEASED"] === "true",
        refundCents, caseKey: `return_${returnId}`,
      });
      if (dispatch.kind === "refused") throw new Error(dispatch.reason);
      if (dispatch.kind === "case") {
        const outcome = describeCaseOutcome(dispatch.refundCase.status);
        if (!outcome.refunded) throw new Error(outcome.reason);
        refundId = dispatch.refundCase.refundId ?? "";
        if (!refundId) throw new Error("The payment provider confirmed the refund without a reference. Staff must review it.");
        if (dispatch.refundCase.refundCents !== refundCents) throw new Error("The payment provider returned a different amount. Staff must review it.");
      } else {
        const share = await refundOrderShare(stripe, db, { id: order.id }, pi, "order_return", {
          force: true, refundCents, idempotencyKey: `order-return:${returnId}`,
          metadata: { order_id: order.id, scope: "order_return", return_id: returnId },
        });
        if (!share || share.refundCents !== refundCents) throw new Error("The payment provider did not confirm the expected return refund. Staff must review it.");
        refundId = share.refundId;
      }
      providerComplete = true;
    }

    const taxCents = Math.min(Math.max(0, cents(order.tax_cents)), refundCents);
    const commissionCents = returnCommissionCents({ commissionCents: money(order.commission_amount), refundCents, chargeCents: chargedCents });
    // A return is a partial refund: the original outbound shipping stays with the order, and the return postage
    // is already deducted. The database function sends the one-time buyer/seller return notices.
    await recordOrderRefunded(db, order, pi, refundId, "app", true, {
      refundCents, refundedAmountCents: Math.max(money(order.refunded_amount), refundCents),
      refundedTaxCents: Math.max(cents(order.refunded_tax_cents), taxCents),
      paymentStatus: "partial_refund", taxCents, retailCents: Math.max(0, refundCents - taxCents), commissionCents,
      shippingRefunded: false, notify: false, recordRisk: false, fullyRefunded: false, noticeCents: refundCents, eventKey: returnId,
    });
    // Close only after required accounting succeeds, so recovery still sees any interrupted completion.
    const recorded = await db.rpc("record_order_return_refund", { _id: returnId, _refund_id: refundId, _refund_cents: refundCents, _success: true, _error: null });
    if (recorded.error) throw new Error(recorded.error.message);
    return { ok: true, refundId, refundCents };
  } catch (e) {
    const error = e instanceof Error ? e.message : "The return refund could not be completed.";
    if (!providerComplete) {
      try { await db.rpc("record_order_return_refund", { _id: returnId, _refund_id: "", _refund_cents: 0, _success: false, _error: error }); } catch { /* the next carrier/retry pass will try again */ }
    }
    return { ok: false, error };
  }
}
