import { canPreferRecoveryCard } from "./paymentRecovery";
import { trustedCommissionRate } from "@/lib/marketplaceCommission";
import { liveFeeRules } from "@/lib/processingPolicy";
/**
 * Auction-win auto-charge (Phase 3 + 3.1 stabilization).
 *
 * Off-session PaymentIntent confirmation using the buyer's default saved
 * card. Called automatically when a buyer wins an auction so they never
 * leave the livestream to check out.
 *
 * Phase 3.1 fixes (do NOT regress):
 *  - 5% seller commission is included in `application_fee_amount` (was
 *    leaking revenue; sellers were receiving 100% of subtotal).
 *  - `commission_amount` and `seller_payout_amount` are persisted on every
 *    auto-charged order so payout dashboards stay correct.
 *  - `requires_action` is surfaced as `failed` to the UI so FixPaymentModal
 *    opens instead of silently parking the order in `processing` (off-session
 *    SCA challenges can't be completed without the buyer picking a new card).
 *  - `payment_failure_count` is incremented + `payment_failed_at` set so the
 *    cross-stream restriction thresholds in Phase 6 trigger correctly.
 *  - Failure path also stamps `payment_retry_deadline` (24h) for parity with
 *    the legacy webhook flow, so any pre-existing UI showing "retry within
 *    24h" continues to work.
 *
 * The fallback Stripe webhook at /api/public/stripe/webhook is INTACT and
 * remains the source of truth for reconciliation if this in-stream path
 * ever fails. Do not remove it.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getStripe } from "@/lib/paymentClients.server";
import { calculateFees } from "@/lib/stripe.server";
import { quoteTax } from "@/lib/tax/taxProvider.server";
import { taxAddress } from "@/lib/tax/taxAddress";
import { verifyBuyerPayment, verifyConnectOwner } from "./stripeOwnership";
import { LIVE_SALES_CLOSED_MESSAGE, liveSalesAccess } from "./paymentConfirmation";
import { sellerAccountTable, sellerSalesOpenHere } from "./sellerSalesGate.server";
import { currentPaymentMode } from "./paymentClients.server";
import { cardDeclineReason } from "./cardDecline";

type ChargeResult =
  | { status: "paid"; paymentIntentId: string }
  | { status: "authorized"; paymentIntentId: string }
  | { status: "processing"; paymentIntentId: string }
  | { status: "requires_action"; clientSecret: string; paymentIntentId: string }
  | { status: "failed"; message: string };

async function loadOrderForCharge(orderId: string, userId: string) {
  const { data: order, error } = await supabaseAdmin
    .from("orders")
    .select(
      "id,buyer_id,seller_id,amount,shipping_amount,title,payment_status,status,stream_id,stripe_payment_intent_id,commission_rate,payment_failure_count,quantity,ship_country"
    )
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw error;
  if (!order) throw new Error("Order not found");
  if ((order as any).buyer_id !== userId) throw new Error("Not your order");
  return order as any;
}

async function loadDefaultPaymentMethod(userId: string, overrideId?: string) {
  if (overrideId) {
    const { data, error } = await supabaseAdmin
      .from("buyer_payment_methods" as any)
      .select("stripe_customer_id,stripe_payment_method_id")
      .eq("user_id", userId)
      .eq("id", overrideId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Payment method not found");
    return data as any;
  }
  const { data, error } = await supabaseAdmin
    .from("buyer_payment_methods" as any)
    .select("stripe_customer_id,stripe_payment_method_id")
    .eq("user_id", userId)
    .eq("is_default", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("No card on file");
  return data as any;
}

async function loadSellerStripe(sellerId: string) {
  const { data, error } = await supabaseAdmin
    .from(sellerAccountTable())
    .select("stripe_account_id,charges_enabled,country")
    .eq("seller_id", sellerId)
    .maybeSingle();
  if (error) throw error;
  if (!data || !(data as any).charges_enabled) {
    throw new Error("Seller is not ready to accept payments");
  }
  return data as any;
}

async function markFailed(opts: {
  orderId: string;
  userId: string;
  prevFailureCount: number;
  message: string;
  title: string;
  streamId: string | null;
}) {
  const nowIso = new Date().toISOString();
  const retryDeadline = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const failed = await supabaseAdmin
    .from("orders")
    .update({
      payment_status: "failed",
      payment_failure_count: (opts.prevFailureCount || 0) + 1,
      payment_failed_at: nowIso,
      payment_retry_deadline: retryDeadline,
    })
    .eq("id", opts.orderId).in("payment_status", ["awaiting_payment", "failed"]).not("status", "in", "(cancelled,canceled,refunded)").select("id");
  if (failed.error || !failed.data?.length) return;

  // Insert/refresh a bid block so the buyer is restricted in this stream
  // until they pay or the host cancels.
  if (opts.streamId) {
    await supabaseAdmin
      .from("live_bid_blocks")
      .upsert(
        {
          stream_id: opts.streamId,
          user_id: opts.userId,
          reason: "payment_failed",
          expires_at: retryDeadline,
        },
        { onConflict: "stream_id,user_id" },
      );
  }

  await supabaseAdmin.from("notifications").insert({
    user_id: opts.userId,
    type: "payment_failed",
    body: `❗ Payment for "${opts.title}" failed (${opts.message}). Tap to fix.`,
    link: opts.streamId ? `/live/${opts.streamId}` : "/orders",
  });
}

async function performCharge(opts: {
  orderId: string;
  userId: string;
  paymentMethodOverrideId?: string;
}): Promise<ChargeResult> {
  const { orderId, userId, paymentMethodOverrideId } = opts;
  const hubOrder = await supabaseAdmin.from("orders").select("listing_id,company_retail").eq("id", orderId).eq("buyer_id", userId).maybeSingle();
  if (hubOrder.error || !hubOrder.data) throw new Error("Order not found");
  const { assertPbHubOrdersOpen } = await import("./pbHubLaunch.server");
  await assertPbHubOrdersOpen(supabaseAdmin, [hubOrder.data]);
  // Smart Checkout on: a win gets a card hold captured at the end of the show. The direct charge below is never used then.
  {
    const smart = await import("./liveSmartCheckout.server");
    if (await smart.smartCheckoutOn()) {
      const { data: row } = await supabaseAdmin.from("orders").select("stream_id").eq("id", orderId).maybeSingle();
      if (row?.stream_id) return smart.authorizeWin({ orderId, userId, paymentMethodRowId: paymentMethodOverrideId ?? null });
    }
  }
  const order = await loadOrderForCharge(orderId, userId);
  // Stage 1: real live-show charges stay closed until the owner releases them. The one exception is the Owner's
  // production testing: both people are on the Owner's test list, the switch is on, and the database's limits
  // admit this exact payment further down. Anything unreadable means closed.
  let controlledLive = false;
  if (!sellerSalesOpenHere()) {
    const { controlledSalesSettings, liveSalesClosedMessage } = await import("./liveTestAccounts.server");
    const parties = { buyerId: userId, sellerId: String(order.seller_id) };
    let access: "open" | "controlled" | "closed" = "closed";
    try { if (currentPaymentMode() === "live") access = liveSalesAccess(await controlledSalesSettings(process.env), parties); } catch { access = "closed"; }
    if (access !== "controlled") return { status: "failed", message: access === "open" ? LIVE_SALES_CLOSED_MESSAGE : await liveSalesClosedMessage(parties) };
    controlledLive = true;
  }
  const stripe = getStripe();

  // If already paid, no-op.
  if (order.payment_status === "paid") {
    return { status: "paid", paymentIntentId: order.stripe_payment_intent_id ?? "" };
  }

  // Never charge a cancelled or refunded order — prevents firing a fresh
  // off-session charge against a buyer whose order was already closed out.
  if (order.status === "cancelled" || ["cancelled", "refunded"].includes(order.payment_status || "")) {
    return { status: "failed", message: "Order is cancelled or refunded — charge blocked." };
  }

  // A prior charge that already went through is awaiting its signed payment
  // notification; never start a second charge for the same order.
  if (order.stripe_payment_intent_id) {
    const prior = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id).catch(() => null);
    if (prior && (prior.status === "succeeded" || prior.status === "processing") && prior.metadata?.order_id === orderId) {
      return { status: "processing", paymentIntentId: prior.id };
    }
  }

  // Claim locks the show and order together. An uninstalled or unreachable guard never permits a charge.
  const { claimLiveWinPayment } = await import('./liveWinPayment.server');
  if (!await claimLiveWinPayment(supabaseAdmin, orderId, userId)) return { status: 'failed', message: 'This win cannot be paid now. Payment is only available during the live show; please try again there if it is still active.' };

  const pm = await loadDefaultPaymentMethod(userId, paymentMethodOverrideId);
  const seller = await loadSellerStripe(order.seller_id);
  // Payout control: once released, only a seller whose account pays out on PullBid Live's request can take the sale.
  try { const { assertSellerPayoutControlled } = await import("./payoutControl.server"); await assertSellerPayoutControlled(order.seller_id); }
  catch (e) { return { status: "failed", message: (e as Error).message }; }
  await verifyBuyerPayment(stripe, pm.stripe_customer_id, pm.stripe_payment_method_id, userId);
  await verifyConnectOwner(stripe, seller.stripe_account_id, order.seller_id);

  // `orders.amount` is the buyer-facing item+shipping total; seller fees and
  // payout must be based on the item subtotal only. Shipping stays on the
  // platform side to buy labels / cover shipping margin.
  // Trading-card shipping rules: live card wins combine into one package per buyer.
  {
    const { applyLiveCardShipping } = await import("./shippingEnforce.server");
    await applyLiveCardShipping(supabaseAdmin, order);
  }
  const orderTotalCents = Math.round(Number(order.amount) * 100);
  const shippingCents = Math.round(Number(order.shipping_amount || 0) * 100);
  const itemCents = Math.max(0, orderTotalCents - shippingCents);

  // Phase 11: buyer risk restrictions — block frozen/blocked accounts and
  // enforce admin-applied bid_limit (cents_limit).
  {
    const { data: canBuy } = await (supabaseAdmin.rpc as any)(
      "buyer_can_purchase",
      { _user_id: userId, _amount_cents: orderTotalCents },
    );
    if (canBuy === false) {
      await markFailed({
        orderId,
        userId,
        prevFailureCount: order.payment_failure_count ?? 0,
        message: "Account restricted",
        title: order.title,
        streamId: order.stream_id ?? null,
      });
      return { status: "failed", message: "Your account is currently restricted from bidding/purchases." };
    }
  }

  // Buyer country + state (intl fee + sales tax destination).
  const { data: buyerProfile } = await supabaseAdmin
    .from("profiles")
    .select("address_country,address_state,address_zip,address_line1,address_city")
    .eq("id", userId)
    .maybeSingle();
  const buyerCountry = ((buyerProfile as any)?.address_country || "US").toString().toUpperCase().trim();
  const buyerState = ((buyerProfile as any)?.address_state || "").toString().toUpperCase().trim() || null;
  const sellerCountry = (seller.country || "US").toString().toUpperCase().trim();
  const isInternational = buyerCountry !== sellerCountry && (buyerCountry !== "US" || sellerCountry !== "US");

  // Live fees: no payment counter and no buyer platform fee. The payment number is kept on the order as a record only.
  let platformFeeOverride = 0;
  let feeIndex: number | null = null;
  if (order.stream_id) {
    const { liveTransactionIndex } = await import("@/lib/feePolicy.server");
    feeIndex = await liveTransactionIndex(supabaseAdmin, userId, order.stream_id);
  }
  let feeSplitMode: "buyer" | "seller_absorbed" = "buyer";
  let buyerProcessingCapRate: number | undefined;
  if (order.stream_id && feeIndex != null) {
    // No payment counter and no platform fee on any Live payment: buyer-paid processing only where the buyer's card
    // and location allow it, otherwise the seller pays (Owner, Dec 17 2026).
    const funding = await stripe.paymentMethods.retrieve(pm.stripe_payment_method_id).then((m) => m.card?.funding ?? null).catch(() => null);
    const rules = liveFeeRules({ card: { funding, buyerCountry, buyerState } });
    feeSplitMode = rules.mode;
    platformFeeOverride = rules.platformFeeCents;
    buyerProcessingCapRate = rules.buyerProcessingCapRate;
  }

  // Tax: Stripe Tax's answer for this order's delivery address, or the charge does not start.
  const { data: shipTo } = await supabaseAdmin.from("orders").select("ship_address, ship_city, ship_state, ship_zip, ship_country").eq("id", order.id).maybeSingle();
  const { requireVerifiedOrderDelivery } = await import("./addressCheck.server");
  await requireVerifiedOrderDelivery(shipTo as any, buyerProfile as any);
  const tax = await quoteTax({ itemCents, shippingCents, ...taxAddress(shipTo as any, buyerProfile as any), sellerId: order.seller_id, orderRef: String(order.id) });
  const taxCents = tax.taxCents;

  const { allocateOrderCommissions } = await import("@/lib/feePolicy.server");
  const rateByOrder = new Map<string, number>();
  const commissionByOrder = await allocateOrderCommissions(supabaseAdmin, order.seller_id, [{ id: order.id, itemCents }], true, undefined, rateByOrder);
  const commissionRate = rateByOrder.get(order.id) ?? trustedCommissionRate(order.commission_rate);
  const fees = calculateFees(itemCents, {
    isInternational,
    platformFeeCentsOverride: platformFeeOverride,
    sellerAbsorbedFeeCentsOverride: 0,
    commissionRate,
    commissionCentsOverride: commissionByOrder.get(order.id) ?? 0,
    feeSplitMode,
    // Processing is worked out on the whole charge (item, shipping and sales tax), fixed fee once.
    extraChargeCents: shippingCents + taxCents,
    ...(buyerProcessingCapRate != null ? { buyerProcessingCapRate } : {}),
  });
  const feeAbsorbedBy: "buyer" | "seller" = fees.buyerProcessingFee > 0 ? "buyer" : "seller";
  const commissionCents = fees.commissionCents;
  const sellerPayoutCents = fees.sellerNet;

  // Tax flows on TOP of buyerTotal and into application_fee_amount —
  // platform collects it (marketplace facilitator) and remits separately.
  // Seller payout is unaffected by tax.
  const buyerChargeTotal = fees.buyerTotal + shippingCents + taxCents;
  const applicationFeeWithTax = fees.applicationFee + shippingCents + taxCents;

  const idemKey = `auction-charge:${orderId}:${buyerChargeTotal}:${pm.stripe_payment_method_id}`;

  // Production testing: the database decides, one request at a time, whether this real payment fits the Owner's
  // limits and records it. A refusal charges nothing and is not a card failure, so the buyer is not blocked for it.
  let productionTestKey: string | null = null;
  if (controlledLive) {
    const { reserveProductionTest } = await import("./productionTesting.server");
    const key = `ptest-live:${userId}:${orderId}:${buyerChargeTotal}`;
    const reserved = await reserveProductionTest({ buyerId: userId, sellerId: String(order.seller_id), kind: "live_auction", orderIds: [orderId], merchCents: itemCents, totalCents: buyerChargeTotal, key });
    if (!reserved.ok) return { status: "failed", message: reserved.message };
    productionTestKey = key;
  }
  const releaseTest = async (why: string) => {
    if (!productionTestKey) return;
    const { releaseProductionTest } = await import("./productionTesting.server");
    await releaseProductionTest(productionTestKey, why);
  };

  try {
    const intent = await stripe.paymentIntents.create({
      amount: buyerChargeTotal,
      currency: "usd",
      customer: pm.stripe_customer_id,
      payment_method: pm.stripe_payment_method_id,
      off_session: true,
      confirm: true,
      application_fee_amount: applicationFeeWithTax,
      transfer_data: { destination: seller.stripe_account_id },
      metadata: {
        kind: "auction_auto_charge",
        order_id: orderId,
        buyer_id: userId,
        seller_id: order.seller_id,
        stream_id: order.stream_id ?? "",
        subtotal_cents: String(fees.subtotalCents),
        shipping_cents: String(shippingCents),
        platform_fee_cents: String(fees.platformFee),
        seller_absorbed_fee_cents: String(fees.sellerAbsorbedFee),
        commission_cents: String(commissionCents),
        processing_fee_cents: String(fees.processingFee),
        buyer_processing_fee_cents: String(fees.buyerProcessingFee),
        seller_processing_fee_cents: String(fees.sellerProcessingFee),
        company_processing_fee_cents: String(fees.companyProcessingFee),
        fee_split_mode: fees.feeSplitMode,
        intl_fee_cents: String(fees.intlFee),
        seller_payout_cents: String(sellerPayoutCents),
        is_international: String(isInternational),
        buyer_country: buyerCountry,
        seller_country: sellerCountry,
        fee_index: feeIndex != null ? String(feeIndex) : "",
        fee_absorbed_by: feeAbsorbedBy,
        tax_cents: String(taxCents),
        taxable_subtotal_cents: String(tax.taxableSubtotalCents),
        tax_rate_bps: String(tax.taxRateBps),
        tax_jurisdiction: tax.jurisdiction ?? "",
        tax_provider: tax.provider,
        ...(controlledLive ? { controlled_live_test: "true" } : {}),
      },
    }, { idempotencyKey: idemKey });

    // CRITICAL: persist the PaymentIntent ID FIRST in its own minimal
    // update so a downstream column error (schema drift, type mismatch,
    // missing column) can never leave Stripe charged with no PI on the
    // order — that was the root cause of the lost-$35 refund incident.
    try {
      await supabaseAdmin
        .from("orders")
        .update({ stripe_payment_intent_id: intent.id })
        .eq("id", orderId);
    } catch (persistErr) {
      console.error("CRITICAL: failed to persist PI after charge", { orderId, intentId: intent.id, persistErr });
    }

    await supabaseAdmin
      .from("orders")
      .update({
        stripe_payment_intent_id: intent.id,
        seller_stripe_account_id: seller.stripe_account_id,
        commission_amount: commissionCents / 100,
        commission_rate: commissionRate,
        seller_payout_amount: sellerPayoutCents / 100,
        final_charged_total_cents: buyerChargeTotal,
        platform_fee_cents: fees.platformFee,
        processing_fee_cents: fees.processingFee,
        buyer_processing_fee_cents: fees.buyerProcessingFee,
        seller_processing_fee_cents: fees.sellerProcessingFee,
        fee_split_mode: fees.feeSplitMode,
        fee_index: feeIndex,
        fee_absorbed_by: feeAbsorbedBy,
        tax_cents: taxCents,
        taxable_subtotal_cents: tax.taxableSubtotalCents,
        tax_rate_bps: tax.taxRateBps,
        tax_jurisdiction: tax.jurisdiction,
        tax_provider: tax.provider,
        tax_country: tax.country,
        tax_state: tax.state,
        // Settlement is confirmed only by the signed payment notification.
        tax_reconciliation_status: "pending",
        tax_reconciliation_details: {
          stripe_payment_intent_amount: buyerChargeTotal,
          payment_intent_total_cents: buyerChargeTotal,
          item_cents: itemCents,
          shipping_cents: shippingCents,
          tax_cents: taxCents,
        },
      })
      .eq("id", orderId);


    if (intent.status === "succeeded" || intent.status === "processing") {
      // Never mark paid here: the verified payment notification settles the order.
      return { status: "processing" as const, paymentIntentId: intent.id };
    }

    // Off-session 3DS / SCA can't be completed in the background — the
    // buyer needs to pick a different card. Surface as failed so the
    // in-stream FixPaymentModal opens.
    if (intent.status === "requires_action" && intent.client_secret) {
      // The amount keeps counting toward the test limits while the buyer answers the bank's check.
      await markFailed({
        orderId,
        userId,
        prevFailureCount: order.payment_failure_count ?? 0,
        message: "Your bank requires extra verification",
        title: order.title,
        streamId: order.stream_id ?? null,
      });
      return {
        status: "requires_action",
        clientSecret: intent.client_secret,
        paymentIntentId: intent.id,
      };
    }

    // Any other non-terminal status — treat as failed so buyer can retry.
    await releaseTest(`payment ${intent.status}`);
    await markFailed({
      orderId,
      userId,
      prevFailureCount: order.payment_failure_count ?? 0,
      message: `Payment ${intent.status}`,
      title: order.title,
      streamId: order.stream_id ?? null,
    });
    return { status: "failed", message: `Payment ${intent.status}` };
  } catch (err: any) {
    // Stripe card errors include rich code/decline reason.
    const message: string =
      cardDeclineReason(err) ??
      err?.raw?.message ??
      err?.message ??
      "Payment failed";

    await releaseTest("card refused");
    await markFailed({
      orderId,
      userId,
      prevFailureCount: order.payment_failure_count ?? 0,
      message,
      title: order.title,
      streamId: order.stream_id ?? null,
    });

    return { status: "failed", message };
  }
}

export const chargeAuctionWinner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { orderId: string }) => {
    if (!data?.orderId) throw new Error("orderId required");
    return data;
  })
  .handler(async ({ data, context }) => {
    return performCharge({ orderId: data.orderId, userId: context.userId });
  });

export const retryAuctionCharge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { orderId: string; paymentMethodId?: string }) => {
    if (!data?.orderId) throw new Error("orderId required");
    return data;
  })
  .handler(async ({ data, context }) => {
    const result = await performCharge({
      orderId: data.orderId,
      userId: context.userId,
      ...(data.paymentMethodId ? { paymentMethodOverrideId: data.paymentMethodId } : {}),
    });
    // A successful or accepted charge can make this the preferred card; an unfinished bank challenge cannot.
    // The next win
    // in this show is not sent to the card that was just refused.
    if (data.paymentMethodId && canPreferRecoveryCard(result.status)) {
      try {
        const owned = await supabaseAdmin.from("buyer_payment_methods" as any).select("id,is_default").eq("id", data.paymentMethodId).eq("user_id", context.userId).maybeSingle();
        if (owned.data && !(owned.data as any).is_default) {
          await supabaseAdmin.from("buyer_payment_methods" as any).update({ is_default: false }).eq("user_id", context.userId).eq("is_default", true);
          await supabaseAdmin.from("buyer_payment_methods" as any).update({ is_default: true }).eq("user_id", context.userId).eq("id", data.paymentMethodId);
        }
      } catch (e) { console.error("preferred card not updated", (e as Error).message); }
    }
    return result;
  });
