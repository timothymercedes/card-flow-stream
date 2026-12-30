/**
 * Refunds one order's own share of a payment and records it once. Server only.
 * Shared by the app's refund/cancel actions and the provider's refund notice, so both write the same per-order
 * figures whichever arrives first. Sibling orders paid in the same payment are never touched.
 */
import { refundConfirmed } from "@/lib/paymentConfirmation";
import { planOrderRefund, reconcileRefundNotice, allocatedShares, type ProviderRefund } from "@/lib/orderRefundAllocation";

type Opts = { idempotencyKey?: string };
type Meta = Record<string, string> | null | undefined;
export interface OrderRefundStripe {
  paymentIntents: { retrieve(id: string, p?: { expand?: string[] }): Promise<any> };
  refunds: {
    list(p: { payment_intent: string; limit: number }): Promise<{ data: { id: string; amount: number; status: string | null; metadata?: Meta }[]; has_more?: boolean }>;
    create(p: Record<string, unknown>, o?: Opts): Promise<{ id: string; amount: number; status: string | null }>;
    retrieve(id: string): Promise<{ id: string; amount: number; status: string | null }>;
  };
  applicationFees: {
    retrieve(id: string, p?: { expand?: string[] }): Promise<any>;
    createRefund(id: string, p: { amount: number; metadata?: Record<string, string> }, o?: Opts): Promise<{ id: string; amount: number }>;
  };
}
export type RefundDb = { from(table: string): any; rpc(fn: string, args: Record<string, unknown>): any };
export type RefundableOrder = {
  id: string; title?: string | null; buyer_id?: string | null; seller_id?: string | null; amount?: number | string | null;
  shipping_amount?: number | string | null; tax_cents?: number | null; commission_amount?: number | string | null; company_retail?: boolean | null;
};
const ORDER_COLUMNS = "id,title,buyer_id,seller_id,amount,shipping_amount,tax_cents,commission_amount,seller_payout_amount,final_charged_total_cents,payment_status,company_retail";
const toProvider = (r: { id: string; amount: number; status: string | null; metadata?: Meta }): ProviderRefund => ({ id: r.id, amountCents: Number(r.amount), status: r.status, orderId: r.metadata?.["order_id"] || null });

async function paymentOrders(db: RefundDb, pi: string): Promise<any[]> {
  const { data, error } = await db.from("orders").select(ORDER_COLUMNS).eq("stripe_payment_intent_id", pi);
  if (error) throw new Error("The orders paid by this payment could not be read");
  return (data ?? []) as any[];
}
async function listRefunds(stripe: OrderRefundStripe, pi: string): Promise<ProviderRefund[]> {
  const list = await stripe.refunds.list({ payment_intent: pi, limit: 100 });
  if (list.has_more) throw new Error("This refund needs staff review: this payment has too many refunds to verify.");
  return list.data.map(toProvider);
}

/**
 * Returns exactly this order's share. Payments covering one order keep the caller's existing refund call
 * (returns null). Throws when the provider refuses or has not confirmed; nothing is recorded then.
 */
export async function refundOrderShare(stripe: OrderRefundStripe, db: RefundDb, order: { id: string }, pi: string, reason?: string, options?: { refundCents?: number; force?: boolean; idempotencyKey?: string; metadata?: Record<string, string> }): Promise<{ refundId: string; refundCents: number; returnKeptCents: number } | null> {
  const orders = await paymentOrders(db, pi);
  if (orders.length <= 1 && !options?.force) return null;
  const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] });
  const charge = intent.latest_charge;
  if (!charge || typeof charge === "string") throw new Error("This refund needs staff review: the payment's charge could not be read.");
  const refunds = await listRefunds(stripe, pi);
  // Real sales send the money on to the seller; the provider then takes the order's whole share back from the seller as
  // part of the refund, and PullBid Live hands back what it kept for that order, so the seller is down exactly their earnings.
  const routed = Boolean(charge.transfer);
  const feeId = typeof charge.application_fee === "string" ? charge.application_fee : charge.application_fee?.id;
  let routing: { feeCents: number; feeRefundedCents: number; feeRefundedForOrderCents: number } | null = null;
  if (routed && feeId) {
    const fee = await stripe.applicationFees.retrieve(feeId, { expand: ["refunds"] });
    if (fee.refunds?.has_more) throw new Error("This refund needs staff review: this payment's kept amount has too many returns to verify.");
    const mine = ((fee.refunds?.data ?? []) as any[]).filter((r) => r.metadata?.order_id === order.id).reduce((s, r) => s + Number(r.amount), 0);
    routing = { feeCents: Number(fee.amount), feeRefundedCents: Number(fee.amount_refunded ?? 0), feeRefundedForOrderCents: mine };
  }
  const plan = planOrderRefund({ orderId: order.id, orders, chargeCents: Number(charge.amount), chargeRefundedCents: Number(charge.amount_refunded ?? 0), refunds, routing, ...(options?.refundCents != null ? { requestedCents: options.refundCents } : {}) });
  if (plan.kind === "refused") throw new Error(plan.reason);
  let refundId: string;
  if (plan.kind === "already") {
    // Sent earlier (a retry, or the notice has not been recorded yet): report it only once the provider confirms.
    const sent = refunds.filter((r) => plan.refundIds.includes(r.id));
    if (!sent.every((r) => refundConfirmed(r.status))) throw new Error("Stripe has not confirmed this refund yet. The order was not marked refunded; try again shortly.");
    refundId = sent[sent.length - 1]?.id ?? `order:${order.id}`;
  } else {
    const refund = await stripe.refunds.create(
      { payment_intent: pi, amount: plan.refundCents, ...(routed ? { reverse_transfer: true } : {}), reason: "requested_by_customer",
        metadata: { order_id: order.id, scope: "order_share", cancel_reason: (reason || "order_cancelled").slice(0, 200), ...(options?.metadata ?? {}) } },
      { idempotencyKey: options?.idempotencyKey ?? `refund:${order.id}:share:${plan.refundCents}` },
    );
    const confirmed = refundConfirmed(refund.status) ? refund : await stripe.refunds.retrieve(refund.id);
    if (!refundConfirmed(confirmed.status)) throw new Error("Stripe has not confirmed this refund yet. The order was not marked refunded; try again shortly.");
    refundId = confirmed.id;
  }
  // Also on a retry: an earlier attempt may have stopped between the refund and this step.
  if (feeId && plan.returnKeptCents > 0) {
    await stripe.applicationFees.createRefund(feeId, { amount: plan.returnKeptCents, metadata: { order_id: order.id, basis: plan.keptBasis, refund: refundId } },
      { idempotencyKey: `refund:${order.id}:kept:${plan.returnKeptCents}` });
  }
  return { refundId, refundCents: plan.kind === "already" ? (plan.refundCents ?? 0) : plan.refundCents, returnKeptCents: plan.returnKeptCents };
}

/**
 * Marks one order refunded, once. The row is claimed with a conditional update, so of the app action and the
 * provider notice only the first one records the ledger entries' owner and tells the buyer and seller.
 * Ledger entries are keyed per order, so a retry or a replayed notice adds nothing.
 */
export type RefundRecordOptions = {
  /** This provider refund, not the order's full amount. */
  refundCents?: number;
  /** Cumulative values on the order after this refund. */
  refundedAmountCents?: number;
  refundedTaxCents?: number;
  paymentStatus?: "refunded" | "partial_refund";
  taxCents?: number;
  retailCents?: number;
  commissionCents?: number;
  shippingRefunded?: boolean;
  notify?: boolean;
  recordRisk?: boolean;
  fullyRefunded?: boolean;
  noticeCents?: number;
  buyerNotice?: string;
  sellerNotice?: string;
  /** A stable suffix keeps separate partial refunds' ledger keys apart. */
  eventKey?: string;
};

export async function recordOrderRefunded(db: RefundDb, order: RefundableOrder, pi: string, refundId: string, source: "app" | "notice", commissionReturned = true, options?: RefundRecordOptions): Promise<boolean> {
  const paymentStatus = options?.paymentStatus ?? "refunded";
  const refundedAmountCents = options?.refundedAmountCents ?? Math.round(Number(order.amount || 0) * 100);
  const { data: claimed, error } = await db.from("orders")
    .update({
      payment_status: paymentStatus,
      // orders.amount already includes shipping (items = amount - shipping everywhere), so it is not added again.
      refunded_amount: refundedAmountCents / 100,
      refunded_at: new Date().toISOString(),
      refunded_tax_cents: options?.refundedTaxCents ?? Number(order.tax_cents || 0),
    })
    .eq("id", order.id).in("payment_status", ["paid", "partial_refund"]).select("id");
  if (error) throw new Error("The refund was sent but the order could not be updated; staff must review it.");
  const first = ((claimed ?? []) as unknown[]).length > 0;
  if (!first && !options?.eventKey) {
    // Not ours to record unless an earlier attempt marked the order and stopped before its ledger entries:
    // only a settled order that is refunded and has no refund entry yet is completed here. Never-paid orders get none.
    const { data: now } = await db.from("orders").select("payment_status,paid_at").eq("id", order.id).maybeSingle();
    if (!now || now.payment_status !== "refunded" || !now.paid_at) return false;
    const { data: had } = await db.from("platform_revenue").select("id").eq("order_id", order.id).in("kind", ["sales_tax_refund", "refund_loss", "retail_refund"]).limit(1);
    if (((had ?? []) as unknown[]).length > 0) return false;
  }

  const ledger = async (kind: string, cents: number, part: string) => {
    if (cents <= 0) return;
    const { error: e } = await db.rpc("log_platform_revenue", {
      _kind: kind, _amount_cents: -cents, _seller_id: order.company_retail ? null : order.seller_id ?? null, _buyer_id: order.buyer_id ?? null,
      _order_id: order.id, _stripe_pi: pi, _stripe_event: `order-refund:${order.id}:${options?.eventKey ? `${options.eventKey}:${part}` : part}`, _meta: { stripe_refund_id: refundId, source },
    });
    if (e) {
      if (options?.eventKey) throw new Error("The refund was sent but its accounting needs another recovery attempt.");
      console.error("refund ledger entry failed", kind, order.id, e.message);
    }
  };
  // Shipping returned to the buyer is written to the shipping ledger (once per refund; never blocks the refund).
  if (options?.shippingRefunded !== false) await (await import("./shippingLedger.server")).recordBuyerShippingRefunded(db, order.id, refundId);
  // Tax leaves "held for tax authorities"; the commission on a fully refunded order is no longer kept.
  await ledger("sales_tax_refund", options?.taxCents ?? Number(order.tax_cents || 0), "tax");
  // PB Store company retail: the returned sale comes off PullBid Live's own retail revenue.
  if (order.company_retail) await ledger("retail_refund", options?.retailCents ?? Math.round((Number(order.amount || 0)) * 100), "retail");
  if (commissionReturned) await ledger("refund_loss", options?.commissionCents ?? Math.round(Number(order.commission_amount || 0) * 100), "commission");

  if (first && options?.notify !== false) {
    const dollars = ((options?.noticeCents ?? Math.round(Number(order.amount || 0) * 100) + Number(order.tax_cents || 0)) / 100).toFixed(2);
    const notes = [
      order.buyer_id ? { user_id: order.buyer_id, type: "order", body: options?.buyerNotice ?? `Refund issued for "${order.title ?? "your order"}". Funds will return to your card in 5–10 business days.`, link: "/orders" } : null,
      order.seller_id ? { user_id: order.seller_id, type: "order", body: options?.sellerNotice ?? `↩️ Refund issued on "${order.title ?? "an order"}" ($${dollars}).`, link: "/store" } : null,
    ].filter(Boolean);
    try {
      const { error: noteError } = notes.length ? await db.from("notifications").insert(notes) : { error: null };
      if (noteError) console.error("refund notice failed", order.id, noteError.message);
    } catch (e) { console.error("refund notice failed", order.id, e); }
    if (order.buyer_id && options?.recordRisk !== false) {
      try {
        await db.rpc("record_buyer_risk_signal", { _user_id: order.buyer_id, _kind: "refund_requested", _ref_table: "orders", _ref_id: order.id, _seller_id: order.seller_id ?? null, _metadata: { fully_refunded: options?.fullyRefunded ?? true } });
      } catch (e) { console.error("risk signal refund", e); }
    }
  }
  return first;
}

/** The provider's refund notice: each order is updated from its own confirmed refunds only. Safe to replay. */
export async function applyRefundNotice(stripe: OrderRefundStripe, db: RefundDb, charge: { id?: string; payment_intent?: unknown; amount?: number; amount_refunded?: number; refunded?: boolean }): Promise<void> {
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : "";
  if (!pi) return;
  const orders = await paymentOrders(db, pi);
  const refunds = await listRefunds(stripe, pi);
  const confirmed = refunds.filter((r) => r.status === "succeeded");
  const latest = confirmed[0]?.id ?? `charge:${charge.id ?? pi}`;
  // Tax of orders closed by money returned outside the app: entered as returned tax, so it is taken off the loss below.
  let outsideTaxCents = 0;
  if (orders.length > 0) {
    const out = reconcileRefundNotice({ orders, chargeCents: Number(charge.amount ?? 0), chargeRefundedCents: Number(charge.amount_refunded ?? 0), chargeFullyRefunded: charge.refunded === true, refunds });
    for (const id of out.fullyRefunded) {
      const o = orders.find((x) => x.id === id);
      if (!o) continue;
      const named = confirmed.find((r) => r.orderId === id && r.amountCents >= (allocatedShares(orders, Number(charge.amount ?? 0))?.get(id) ?? Infinity));
      // A refund the app sent for this order returned its commission; money returned outside the app is booked as a loss instead.
      await recordOrderRefunded(db, o, pi, named?.id ?? latest, "notice", Boolean(named));
      if (!named) outsideTaxCents += Number(o.tax_cents || 0);
    }
    for (const p of out.partly) {
      const { error } = await db.from("orders").update({ payment_status: "partial_refund", refunded_amount: p.cents / 100, refunded_at: new Date().toISOString() })
        .eq("id", p.id).in("payment_status", ["paid", "partial_refund"]);
      if (error) console.error("partial refund could not be recorded", p.id, error.message);
    }
    if (out.needsReview) console.error(`[refund-review] $${(out.unattributedCents / 100).toFixed(2)} was refunded on ${pi} outside the app and cannot be matched to one order; no order was changed for it`);
  }
  // Money returned outside the app (no order named, or more than the named order's share) is a loss to the platform's
  // side of the book: one entry per provider refund, never the running total again.
  const shares = allocatedShares(orders, Number(charge.amount ?? 0));
  for (const r of confirmed) {
    const named = r.orderId && shares?.has(r.orderId) ? Math.min(r.amountCents, shares.get(r.orderId) ?? 0) : 0;
    const gross = r.amountCents - named;
    if (gross <= 0) continue;
    const taxPart = Math.min(gross, outsideTaxCents); outsideTaxCents -= taxPart;
    const outside = gross - taxPart;
    if (outside <= 0) continue;
    const { error } = await db.rpc("log_platform_revenue", {
      _kind: "refund_loss", _amount_cents: -outside, _stripe_pi: pi, _stripe_charge: charge.id ?? null,
      _stripe_event: `refund:${r.id}:outside-app`, _meta: { stripe_refund_id: r.id, named_order: r.orderId, needs_review: orders.length > 1 },
    });
    if (error) console.error("refund loss entry failed", r.id, error.message);
  }
}
