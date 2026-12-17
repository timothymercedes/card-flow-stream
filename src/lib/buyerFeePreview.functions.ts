/**
 * buyerFeePreview — returns the exact live-auction buyer fee preview for the
 * NEXT order in a stream, including grouped shipping and fee-threshold rules.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { LIVE_BUYER_FEE_THRESHOLD, calculateFees } from "@/lib/stripe.server";


export const previewBuyerFee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { streamId?: string | null; currentBidCents?: number; shippingCents?: number }) => data || {})
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    const streamId = data.streamId || null;
    const threshold = LIVE_BUYER_FEE_THRESHOLD;
    if (!streamId) {
      const fees = calculateFees(0, { feeSplitMode: "buyer", platformFeeCentsOverride: 0, sellerAbsorbedFeeCentsOverride: 0 });
      return {
        ...fees,
        itemCents: 0,
        shippingCents: 0,
        taxCents: 0,
        taxableSubtotalCents: 0,
        taxRateBps: 0,
        taxJurisdiction: null as string | null,
        taxProvider: "none" as string,
        taxPending: false,
        nextItemIndex: 1,
        threshold,
        bundleDiscountActive: false,
      };
    }
    // Read as the caller so private-show audience rules apply; an unseen
    // stream returns nothing and no pricing is revealed.
    const { data: stream } = await context.supabase
      .from("live_streams")
      .select("seller_id,current_bid,shipping_price")
      .eq("id", streamId)
      .maybeSingle();
    if (!stream) throw new Error("Show not found");
    const sellerId = (stream as any)?.seller_id;
    const itemCents = Math.max(0, Math.round(Number(data.currentBidCents ?? Math.round(Number((stream as any)?.current_bid || 0) * 100))));
    const requestedShippingCents = Math.max(0, Math.round(Number(data.shippingCents ?? Math.round(Number((stream as any)?.shipping_price || 0) * 100))));
    const { liveTransactionIndex } = await import("@/lib/feePolicy.server");
    const nextItemIndex = await liveTransactionIndex(supabaseAdmin, userId, streamId);
    const { quoteLivePayment, liveShippingCentsForBuyer, liveFeeRulesReleasedHere } = await import("@/lib/liveOfferPayment.server");
    const liveThreshold = liveFeeRulesReleasedHere() ? 0 : threshold;
    const { data: buyerProfile } = await supabaseAdmin.from("profiles").select("address_country,address_state").eq("id", userId).maybeSingle();
    const buyerCountry = ((buyerProfile as any)?.address_country ?? null) as string | null;
    const shippingCents = sellerId
      ? await liveShippingCentsForBuyer(supabaseAdmin, { buyerId: userId, sellerId, streamId, requestedCents: requestedShippingCents, buyerCountry })
      : requestedShippingCents;
    // Same calculation as the charge itself: processing on the whole charge (item, shipping, sales tax), fixed fee once.
    // The card type is only known at payment; a card that may not be asked to pay processing lowers this total, never raises it.
    const quote = await quoteLivePayment(supabaseAdmin, { buyerId: userId, sellerId: sellerId ?? userId, streamId, itemCents, shippingCents, cardFunding: "credit", preview: true });
    const bundleDiscountActive = quote.feeSplitMode === "seller_absorbed";
    const fees = calculateFees(itemCents, {
      feeSplitMode: quote.feeSplitMode, platformFeeCentsOverride: quote.platformFeeCents, sellerAbsorbedFeeCentsOverride: 0,
      isInternational: quote.isInternational, extraChargeCents: shippingCents + quote.taxCents,
      ...(quote.buyerProcessingCapRate != null ? { buyerProcessingCapRate: quote.buyerProcessingCapRate } : {}),
    });
    const tax = { taxCents: quote.taxCents, taxableSubtotalCents: quote.tax.taxableSubtotalCents, taxRateBps: quote.tax.taxRateBps, jurisdiction: quote.tax.jurisdiction, provider: quote.tax.provider };
    return {
      ...fees,
      itemCents,
      shippingCents,
      taxCents: tax.taxCents,
      taxableSubtotalCents: tax.taxableSubtotalCents,
      taxRateBps: tax.taxRateBps,
      taxJurisdiction: tax.jurisdiction,
      taxProvider: tax.provider as string,
      taxPending: quote.taxPending === true,
      totalCents: quote.totalCents,
      nextItemIndex,
      threshold: liveThreshold,
      bundleDiscountActive,
    };
  });

