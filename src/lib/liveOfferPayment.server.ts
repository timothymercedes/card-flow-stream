/**
 * One complete price for a live-show payment (auction win preview or offer): item, the show's shipping under the
 * seller's cap, destination sales tax, and card processing worked out on the WHOLE charge, fixed fee once.
 * The buyer is shown exactly this before a hold or payment, and a hold is never raised afterwards: a different
 * amount always means a new authorization the buyer asked for.
 */
import { calculateFees } from "@/lib/stripe.server";
import { quoteTax } from "@/lib/tax/taxProvider.server";
import { taxAddress, type OrderShipTo } from "@/lib/tax/taxAddress";
import { liveTransactionIndex } from "@/lib/feePolicy.server";
import { liveFeeRules } from "@/lib/processingPolicy";

/** The show's shipping price for this buyer: capped per buyer and seller across the show, so it is charged once. */
export async function liveShippingCentsForBuyer(admin: any, p: { buyerId: string; sellerId: string; streamId: string; requestedCents?: number | null; buyerCountry?: string | null }): Promise<number> {
  let requested = p.requestedCents;
  if (requested == null) {
    const { data: stream } = await admin.from("live_streams").select("shipping_price").eq("id", p.streamId).maybeSingle();
    requested = Math.round(Number((stream as any)?.shipping_price || 0) * 100);
  }
  requested = Math.max(0, Math.round(requested));
  const { data: sellerProfile } = await admin.from("profiles").select("shipping_cap").eq("id", p.sellerId).maybeSingle();
  const country = String(p.buyerCountry || "US").toUpperCase();
  const systemCap = country === "US" || country === "USA" ? 700 : 2000;
  const raw = (sellerProfile as any)?.shipping_cap;
  const cap = raw != null ? Math.min(systemCap, Math.round(Number(raw) * 100)) : systemCap;
  const { data: prior } = await admin.from("orders").select("shipping_amount,payment_status")
    .eq("buyer_id", p.buyerId).eq("seller_id", p.sellerId).eq("stream_id", p.streamId);
  const priorCents = ((prior ?? []) as any[])
    .filter((o) => !["failed", "cancelled", "canceled"].includes(String(o.payment_status)))
    .reduce((s, o) => s + Math.round(Number(o.shipping_amount || 0) * 100), 0);
  return Math.min(requested, Math.max(0, cap - priorCents));
}

export type LivePaymentQuote = {
  itemCents: number; shippingCents: number; taxCents: number; platformFeeCents: number; intlFeeCents: number;
  buyerProcessingFeeCents: number; sellerProcessingFeeCents: number; processingFeeCents: number; companyProcessingFeeCents: number;
  buyerProcessingCapRate: number | null;
  totalCents: number; feeSplitMode: "buyer" | "seller_absorbed"; feeIndex: number; feeReason: string; isInternational: boolean;
  tax: { taxableSubtotalCents: number; taxRateBps: number; jurisdiction: string | null; provider: string; country: string | null; state: string | null };
  /** Only on a price preview: sales tax could not be worked out yet, so it is left out and shown at payment. A charge never has this. */
  taxPending?: true;
};

export async function quoteLivePayment(admin: any, p: {
  buyerId: string; sellerId: string; streamId: string; itemCents: number;
  /** Omit to use the show's shipping price under the cap. */
  shippingCents?: number | null;
  /** Card type decides whether the buyer may be asked to pay processing under the released rules. */
  cardFunding?: string | null;
  /** The won order's own delivery address, when an order exists; tax follows it. Without one, the saved address is used. */
  shipTo?: OrderShipTo | null;
  /** A price preview while bidding. Never set for a charge: a charge stops when tax cannot be worked out. */
  preview?: boolean;
  /** The order or offer this payment is for. Given on a real payment attempt so a stopped payment or a sale without tax reaches the Owner's tax record. */
  orderRef?: string;
}): Promise<LivePaymentQuote> {
  const itemCents = Math.max(0, Math.round(p.itemCents));
  const [{ data: buyer }, { data: sellerAcct }] = await Promise.all([
    admin.from("profiles").select("address_country,address_state,address_zip,address_line1,address_city").eq("id", p.buyerId).maybeSingle(),
    admin.from("stripe_accounts").select("country").eq("user_id", p.sellerId).maybeSingle(),
  ]);
  const buyerCountry = String((buyer as any)?.address_country || "US").toUpperCase().trim();
  const buyerState = String((buyer as any)?.address_state || "").toUpperCase().trim() || null;
  const sellerCountry = String((sellerAcct as any)?.country || "US").toUpperCase().trim();
  const isInternational = buyerCountry !== sellerCountry && (buyerCountry !== "US" || sellerCountry !== "US");
  const shippingCents = p.shippingCents != null
    ? Math.max(0, Math.round(p.shippingCents))
    : await liveShippingCentsForBuyer(admin, { buyerId: p.buyerId, sellerId: p.sellerId, streamId: p.streamId, buyerCountry });
  const feeIndex = await liveTransactionIndex(admin, p.buyerId, p.streamId);
  const rules = liveFeeRules({ card: { funding: p.cardFunding ?? null, buyerCountry, buyerState } });
  if (!p.preview) {
    const { requireVerifiedOrderDelivery } = await import("./addressCheck.server");
    await requireVerifiedOrderDelivery(p.shipTo, buyer);
  }
  let taxPending = false;
  const tax = await quoteTax({ itemCents, shippingCents, ...taxAddress(p.shipTo ?? null, buyer as any), sellerId: p.sellerId, preview: !!p.preview, ...(p.orderRef && !p.preview ? { orderRef: p.orderRef } : {}) }).catch((e) => {
    if (!p.preview) throw e;
    taxPending = true;
    return { taxCents: 0, taxableSubtotalCents: itemCents + shippingCents, taxRateBps: 0, jurisdiction: null, provider: "none" as const, country: buyerCountry, state: buyerState };
  });
  const fees = calculateFees(itemCents, {
    isInternational, platformFeeCentsOverride: rules.platformFeeCents, sellerAbsorbedFeeCentsOverride: 0,
    commissionCentsOverride: 0, feeSplitMode: rules.mode, extraChargeCents: shippingCents + tax.taxCents,
    ...(rules.buyerProcessingCapRate != null ? { buyerProcessingCapRate: rules.buyerProcessingCapRate } : {}),
  });
  return {
    itemCents, shippingCents, taxCents: tax.taxCents, platformFeeCents: fees.platformFee, intlFeeCents: fees.intlFee,
    buyerProcessingFeeCents: fees.buyerProcessingFee, sellerProcessingFeeCents: fees.sellerProcessingFee, processingFeeCents: fees.processingFee, companyProcessingFeeCents: fees.companyProcessingFee,
    buyerProcessingCapRate: rules.buyerProcessingCapRate ?? null,
    totalCents: fees.buyerTotal + shippingCents + tax.taxCents, feeSplitMode: rules.mode, feeIndex, feeReason: rules.reason, isInternational,
    tax: { taxableSubtotalCents: tax.taxableSubtotalCents, taxRateBps: tax.taxRateBps, jurisdiction: tax.jurisdiction, provider: tax.provider, country: tax.country, state: tax.state },
    ...(taxPending ? { taxPending: true as const } : {}),
  };
}

/** What is stamped on the payment so the accepted order records exactly what the buyer authorized. */
export function liveQuoteMetadata(q: LivePaymentQuote): Record<string, string> {
  return {
    subtotal_cents: String(q.itemCents), shipping_cents: String(q.shippingCents), tax_cents: String(q.taxCents),
    platform_fee_cents: String(q.platformFeeCents), intl_fee_cents: String(q.intlFeeCents),
    buyer_processing_fee_cents: String(q.buyerProcessingFeeCents), seller_processing_fee_cents: String(q.sellerProcessingFeeCents),
    processing_fee_cents: String(q.processingFeeCents), company_processing_fee_cents: String(q.companyProcessingFeeCents), fee_split_mode: q.feeSplitMode, fee_index: String(q.feeIndex),
    total_cents: String(q.totalCents), taxable_subtotal_cents: String(q.tax.taxableSubtotalCents), tax_rate_bps: String(q.tax.taxRateBps),
    tax_jurisdiction: q.tax.jurisdiction ?? "", tax_provider: q.tax.provider, tax_country: q.tax.country ?? "", tax_state: q.tax.state ?? "",
  };
}

/** Order fields for an accepted offer, read back from the payment the buyer authorized (never recomputed). */
export function orderFieldsFromQuoteMetadata(md: Record<string, string | undefined> | null | undefined, intentAmount: number, commissionCents: number) {
  const n = (k: string) => Math.max(0, Math.round(Number(md?.[k] ?? 0)) || 0);
  const item = n("subtotal_cents"), shipping = n("shipping_cents"), tax = n("tax_cents"), sellerProc = n("seller_processing_fee_cents");
  if (!md?.["total_cents"] || n("total_cents") !== intentAmount || item <= 0) return null;
  const mode = md?.["fee_split_mode"] === "seller_absorbed" ? "seller_absorbed" : "buyer";
  return {
    amount: (item + shipping) / 100, shipping_amount: shipping / 100,
    commission_amount: commissionCents / 100, seller_payout_amount: Math.max(0, item - commissionCents - sellerProc) / 100,
    final_charged_total_cents: intentAmount, platform_fee_cents: n("platform_fee_cents"), processing_fee_cents: n("processing_fee_cents"),
    buyer_processing_fee_cents: n("buyer_processing_fee_cents"), seller_processing_fee_cents: sellerProc, fee_split_mode: mode,
    fee_index: n("fee_index") || null, fee_absorbed_by: n("buyer_processing_fee_cents") > 0 ? "buyer" : "seller",
    tax_cents: tax, taxable_subtotal_cents: n("taxable_subtotal_cents"), tax_rate_bps: n("tax_rate_bps"),
    tax_jurisdiction: md?.["tax_jurisdiction"] || null, tax_provider: md?.["tax_provider"] || "none",
    tax_country: md?.["tax_country"] || null, tax_state: md?.["tax_state"] || null,
    tax_reconciliation_status: "pending",
    tax_reconciliation_details: { company_processing_fee_cents: n("company_processing_fee_cents"), stripe_payment_intent_amount: intentAmount, payment_intent_total_cents: intentAmount, item_cents: item, shipping_cents: shipping, tax_cents: tax },
  };
}

export const OFFER_PRICE_NOT_REVIEWED = "Review the complete price before authorizing your card.";
export const offerPriceChangedMessage = (totalCents: number) =>
  `The complete price is now $${(totalCents / 100).toFixed(2)}. Review it and submit again.`;

/**
 * The quote an offer hold is created for. The buyer must have seen this exact total (expectedTotalCents);
 * if it differs, nothing is held and the buyer is asked to review the new total.
 */
export async function quoteOfferForBuyer(admin: any, stripe: any, p: {
  buyerId: string; sellerId: string; streamId: string; itemCents: number; paymentMethodId: string; expectedTotalCents?: number | null;
  /** The listing, queue item or offer the hold is for; recorded with the tax decision. */
  orderRef?: string;
}): Promise<LivePaymentQuote> {
  const cardFunding = await stripe.paymentMethods.retrieve(p.paymentMethodId).then((m: any) => m?.card?.funding ?? null).catch(() => null);
  const q = await quoteLivePayment(admin, { buyerId: p.buyerId, sellerId: p.sellerId, streamId: p.streamId, itemCents: p.itemCents, cardFunding, orderRef: p.orderRef ?? `live-offer:${p.streamId}:${p.buyerId}` });
  if (p.expectedTotalCents == null) throw new Error(OFFER_PRICE_NOT_REVIEWED);
  if (Math.round(p.expectedTotalCents) !== q.totalCents) throw new Error(offerPriceChangedMessage(q.totalCents));
  return q;
}

/** Highest selling fee rate (8%), used only while an offer is a hold; the exact fee is set when the payment is taken. */
export const OFFER_HOLD_COMMISSION_BPS = 800;

/**
 * What PullBid Live keeps from an offer payment, so the seller is credited exactly like an auction win:
 * the seller receives item - selling fee - seller-paid processing; shipping, sales tax and buyer-paid
 * processing stay with PullBid Live. `commissionCents` null = hold stage (highest rate, never overpays the seller).
 */
export function offerApplicationFeeCents(md: Record<string, string | undefined> | null | undefined, intentAmount: number, commissionCents: number | null): number {
  const n = (k: string) => Math.max(0, Math.round(Number(md?.[k] ?? 0)) || 0);
  const item = n("subtotal_cents");
  if (!md?.["total_cents"] || n("total_cents") !== intentAmount || item <= 0) throw new Error("Offer payment could not be split for the seller.");
  const commission = commissionCents == null ? Math.ceil((item * OFFER_HOLD_COMMISSION_BPS) / 10_000) : Math.max(0, Math.round(commissionCents));
  const sellerShare = Math.max(0, item - commission - n("seller_processing_fee_cents"));
  return Math.max(0, intentAmount - sellerShare);
}

/** Routes an offer payment to the seller's payment account (same account record an auction win uses), or refuses. */
export async function offerSellerRouting(admin: any, sellerId: string): Promise<{ transfer_data: { destination: string } }> {
  const { sellerAccountTable } = await import("./sellerSalesGate.server");
  const { data, error } = await admin.from(sellerAccountTable()).select("stripe_account_id,charges_enabled").eq("seller_id", sellerId).maybeSingle();
  if (error) throw new Error("Seller payment account could not be read.");
  if (!data?.stripe_account_id || !data?.charges_enabled) throw new Error("Seller is not ready to accept payments");
  return { transfer_data: { destination: String(data.stripe_account_id) } };
}
