import { labelPurchaseProblem } from "./labelEligibility";
import { quotedFromSelectedAddress, quoteOlderThanCorrection } from "./shippoRateBinding";
import { resolveReturnAddress, recordShipmentAddresses, recordTradeShipmentAddresses } from "./returnAddresses.server";
import { carrierKey } from "./teamTestEnvironment";
import { createServerFn } from "@tanstack/react-start";
import { carrierToken } from "./carrierTracking";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sortRatesCheapestFirst, pickRecommendedRate } from "@/lib/shippingPresets";
import { getStripe } from "@/lib/paymentClients.server";
import { z } from "zod";
import { rateBoundToOrder } from "@/lib/shippoRateBinding";
import { packageProtection, shippoExtra, labelRefundable, transactionRateDetails } from "@/lib/shippingProtection";
import { verifyBuyerPayment } from "./stripeOwnership";
import { labelChoiceAllowed, buyerServiceRate, liveBuyerService, sellerLabelOptions } from "./shippingMargin";
import { recordLabelPurchase, recordLabelRefund } from "./shippingMargin.server";
import { parseEasyPostRate, providerOfTransaction } from "./shippingProviders";
import { estimateEasyPost, tradeLabelPlan, quoteEasyPostTrade, bindEasyPostTradeRate, purchaseEasyPostTrade, orderLabelPlan, quoteEasyPostOrder, bindEasyPostRate, purchaseEasyPost, refundEasyPost, easyPostEnvironment, recordEasyPostRefundConfirmed, NO_PROVIDER_MESSAGE, SRC as PROVIDER_SRC } from "./shippingProviders.server";
import { minimalQuoteOrigin, quoteContextSchema, resolveQuoteSellerId, sellerAuthorizesQuotes, type QuoteListing, type QuoteOrder, type QuoteSeller } from "./shippingQuoteAccess";

/**
 * Giveaway shipping is paid by the HOST (the seller running the giveaway),
 * not the winner. This helper charges the host's default saved card for the
 * Shippo label cost on `is_giveaway` orders. Called immediately after the
 * label is purchased so the platform never eats the cost.
 *
 * - Idempotent via Stripe idempotency key (orderId + amount).
 * - If the host has no card on file we abort BEFORE buying the label so they
 *   are nudged to add one instead of silently being put in debt.
 * - On charge failure post-label-purchase we log a shipping_adjustment so
 *   finance can reconcile — the label is already paid to the carrier so we
 *   don't unwind it.
 */
async function loadHostDefaultPaymentMethod(hostUserId: string) {
  const { data, error } = await supabaseAdmin
    .from("buyer_payment_methods" as any)
    .select("stripe_customer_id,stripe_payment_method_id")
    .eq("user_id", hostUserId)
    .eq("is_default", true)
    .maybeSingle();
  if (error) throw error;
  return (data as any) || null;
}

async function chargeHostForGiveawayLabel(opts: {
  orderId: string;
  hostUserId: string;
  amountCents: number;
  carrier: string | null;
}) {
  if (opts.amountCents <= 0) return { charged: false as const, reason: "zero_cost" };
  const pm = await loadHostDefaultPaymentMethod(opts.hostUserId);
  if (!pm?.stripe_customer_id || !pm?.stripe_payment_method_id) {
    return { charged: false as const, reason: "no_card_on_file" };
  }
  const stripe = getStripe();
  await verifyBuyerPayment(stripe, pm.stripe_customer_id, pm.stripe_payment_method_id, opts.hostUserId);
  const intent = await stripe.paymentIntents.create(
    {
      amount: opts.amountCents,
      currency: "usd",
      customer: pm.stripe_customer_id,
      payment_method: pm.stripe_payment_method_id,
      off_session: true,
      confirm: true,
      description: `Giveaway shipping label (${opts.carrier || "carrier"})`,
      metadata: {
        kind: "giveaway_host_shipping",
        order_id: opts.orderId,
        host_id: opts.hostUserId,
        carrier: opts.carrier || "",
      },
    },
    { idempotencyKey: `giveaway-ship:${opts.orderId}:${opts.amountCents}` },
  );
  return { charged: true as const, paymentIntentId: intent.id, status: intent.status };
}

const SHIPPO_BASE = "https://api.goshippo.com";

function shippoHeaders() {
  const key = carrierKey(process.env);
  if (!key) throw new Error("SHIPPO_API_KEY not configured");
  return {
    Authorization: `ShippoToken ${key}`,
    "Content-Type": "application/json",
  };
}

async function shippo<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SHIPPO_BASE}${path}`, {
    ...init,
    headers: { ...shippoHeaders(), ...(init?.headers || {}) },
  });
  const text = await res.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`Shippo ${res.status}: ${JSON.stringify(data).slice(0, 500)}`);
  return data as T;
}

const RatesInput = z.object({
  orderId: z.string().uuid(),
  // Defaults sized for a single TCG card in a PWE — never assume a 1lb+ box.
  weightOz: z.number().min(0.1).max(1500).default(1),
  lengthIn: z.number().min(1).max(108).default(6),
  widthIn: z.number().min(1).max(108).default(4),
  heightIn: z.number().min(0.1).max(108).default(0.1),
  /** The seller's saved return address for this label; their default when omitted. */
  returnAddressId: z.string().uuid().optional(),
});

export const getShippoRates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => RatesInput.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context;

    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id, seller_id, title, amount, shipping_amount, quantity, signature_waived, is_giveaway, payment_status, status, ship_name, ship_address, ship_city, ship_state, ship_zip, ship_country, delivery_choice")
      .eq("id", data.orderId)
      .single();
    if (error || !order) throw new Error("Order not found");
    if (order.seller_id !== userId) throw new Error("Only the seller can fetch rates");
    { const problem = labelPurchaseProblem(order as never); if (problem) throw new Error(problem); }

    const { data: seller } = await supabaseAdmin
      .from("profiles")
      .select("full_name, address_line1, address_city, address_state, address_zip, address_country, phone, allow_signature_waiver")
      .eq("id", order.seller_id)
      .single();
    // FROM / return address: the seller's own selected address. There is no company fallback.
    const ret = await resolveReturnAddress(supabaseAdmin, order.seller_id, data.returnAddressId);
    if (!seller) throw new Error("Seller not found");
    Object.assign(seller, { full_name: ret.name, address_line1: ret.street1, address_city: ret.city, address_state: ret.state, address_zip: ret.zip, address_country: ret.country, phone: ret.phone ?? seller.phone });

    // USPS labels need the sender's email (and phone); never shown to the buyer.
    const { data: sellerAuth } = await supabaseAdmin.auth.admin.getUserById(order.seller_id);
    const sellerEmail = sellerAuth?.user?.email || "";
    if (!seller.phone) throw new Error("Add a phone number to your profile — carriers require it on labels");
    if (!sellerEmail) throw new Error("Add an email address to your account — USPS requires the sender's email on labels");
    const addressTo = {
      name: order.ship_name,
      street1: order.ship_address,
      city: order.ship_city,
      state: order.ship_state,
      zip: order.ship_zip,
      country: order.ship_country || "US",
    };
    // EasyPost is asked first; Shippo is the backup for tracked packages (Owner decision, Dec 19 2026).
    const plan = await orderLabelPlan(supabaseAdmin, order.id);
    if (!plan.length) throw new Error(NO_PROVIDER_MESSAGE);
    // Validate the buyer's address with the carrier before quoting.
    let vr: any = null;
    const validateWithShippo = async () => {
      const checked = await shippo<any>("/addresses/", {
        method: "POST",
        body: JSON.stringify({ ...addressTo, validate: true }),
      });
      vr = checked?.validation_results;
      if (vr && vr.is_valid === false) {
        const why = (vr.messages || []).map((m: any) => m.text).filter(Boolean).join("; ");
        throw new Error(`The buyer's address couldn't be verified${why ? `: ${why}` : ""}. Message the buyer to confirm it.`);
      }
    };
    if (plan[0] === "shippo") await validateWithShippo();

    // $100+ packages: insured for full value + signature (unless buyer waived and seller allows).
    const valueCents = Math.max(0, Math.round(Number((order as any).amount ?? 0) * 100) - Math.round(Number((order as any).shipping_amount ?? 0) * 100));
    const protection = packageProtection(valueCents, {
      buyerWaivedSignature: !!(order as any).signature_waived,
      sellerAllowsWaiver: !!(seller as any).allow_signature_waiver,
    });
    const extra = shippoExtra(protection, String((order as any).title || "Collectible"));

    const addressFrom = {
      name: seller.full_name || "Seller",
      street1: seller.address_line1,
      ...(ret.street2 ? { street2: ret.street2 } : {}),
      city: seller.address_city,
      state: seller.address_state,
      zip: seller.address_zip,
      country: seller.address_country || "US",
      phone: seller.phone || "",
      email: sellerEmail,
    };
    let quotedShipmentId: string | null = null;
    let rawRates: any[] | null = null;
    let easyPostVerified = false;
    if (plan[0] === "easypost") {
      const q = await quoteEasyPostOrder({
        orderId: order.id, from: addressFrom as any, to: addressTo as any,
        parcel: { weightOz: data.weightOz, lengthIn: data.lengthIn, widthIn: data.widthIn, heightIn: data.heightIn },
        signature: protection.signature,
      });
      if (q.kind === "address") throw new Error(q.message);
      if (q.kind === "rates") { quotedShipmentId = q.shipmentId; rawRates = q.rates; easyPostVerified = q.addressVerified; }
      // A quote EasyPost could not give goes to the backup; nothing was bought, so nothing can be bought twice.
      // The seller is told what EasyPost actually answered, never a vague notice.
      else if (!plan.includes("shippo")) throw new Error(`EasyPost could not price this package: ${q.reason}. Nothing was bought.`);
    }
    if (!rawRates) {
      if (!vr) await validateWithShippo();
      const shipment = await shippo<any>("/shipments/", {
        method: "POST",
        body: JSON.stringify({
          address_from: addressFrom,
          // Unless the seller later gets a separate return address, carrier returns
          // go back to this seller's own verified origin—not a platform default.
          address_return: addressFrom,
          address_to: addressTo,
          ...(extra ? { extra } : {}),
          parcels: [{
            length: String(data.lengthIn),
            width: String(data.widthIn),
            height: String(data.heightIn),
            distance_unit: "in",
            weight: String(data.weightOz),
            mass_unit: "oz",
          }],
          async: false,
        }),
      });

      rawRates = (shipment.rates || []).map((r: any) => ({
        objectId: r.object_id,
        provider: r.provider,
        service: r.servicelevel?.name,
        amount: r.amount,
        currency: r.currency,
        days: r.estimated_days,
      }));
      quotedShipmentId = shipment.object_id;
    }
    const pricedRates = sortRatesCheapestFirst(rawRates ?? []);
    // PullBid Live picks the label: the seller gets only the cheapest suitable option, as carrier,
    // service and speed with no price. Giveaway hosts are billed the exact label cost on their own
    // card, so they still see every option and its price.
    const hostPaysLabel = !!(order as any).is_giveaway;
    // The buyer paid for a faster service: the label is that service, never the cheapest slower one.
    const buyerService = hostPaysLabel ? null : liveBuyerService((order as any).delivery_choice);
    const buyerRate = buyerService ? buyerServiceRate(pricedRates as any, buyerService) : null;
    if (buyerService && !buyerRate) throw new Error(`The buyer paid for ${buyerService.carrier} ${buyerService.service}, and the carrier is not offering it or anything as fast for this package size. Check the weight and size, or contact support.`);
    const rates: any[] = hostPaysLabel
      ? pricedRates
      : buyerRate ? [(({ amount: _amount, ...rest }: any) => ({ ...rest, buyerPaid: true }))(buyerRate)]
      // The Owner asked (Dec 25 2026) that the seller sees the real postage cost of the chosen label before it is generated.
      : sellerLabelOptions(pricedRates as any).map((o: any) => ({ ...o, amount: (pricedRates as any[]).find((r) => r.objectId === o.objectId)?.amount ?? null }));
    const picked = hostPaysLabel ? (pickRecommendedRate(pricedRates) as any) : null;
    const recommended = rates.find((r) => r.objectId === picked?.objectId) ?? rates[0] ?? null;
    await supabaseAdmin.from("orders").update({
      parcel_weight_oz: data.weightOz,
      parcel_dims: { lengthIn: data.lengthIn, widthIn: data.widthIn, heightIn: data.heightIn },
      signature_required: protection.signature,
      ship_address_validated_at: vr?.is_valid || easyPostVerified ? new Date().toISOString() : null,
    } as any).eq("id", order.id);
    return {
      shipmentId: quotedShipmentId, rates, recommendedRateId: recommended?.objectId ?? null,
      protection: { insuredUsd: protection.insureCents / 100, signature: protection.signature, required: protection.required },
      addressVerified: !!vr?.is_valid || easyPostVerified,
    };
  });

// =====================================================================
// Pre-purchase rate estimate — quotes carrier rates without an order row.
// Used by listing pages, cart, live auction, and seller preview to auto-
// populate the shipping line instead of asking sellers to type it in.
// =====================================================================

const PRESET_PARCEL: Record<string, { weightOz: number; lengthIn: number; widthIn: number; heightIn: number; flatPriceUsd?: number; flatRate?: boolean }> = {
  stamp: { weightOz: 1, lengthIn: 6, widthIn: 4, heightIn: 0.05, flatPriceUsd: 0.78, flatRate: true },
  pwe: { weightOz: 1, lengthIn: 6, widthIn: 4, heightIn: 0.1, flatPriceUsd: 0.99, flatRate: true },
  bubble: { weightOz: 4, lengthIn: 7, widthIn: 5, heightIn: 1 },
  small_box: { weightOz: 10, lengthIn: 8, widthIn: 6, heightIn: 4 },
};

const EstimateInput = z.object({
  // Never a caller-chosen seller: the server derives it from this context.
  quote: quoteContextSchema.optional(),
  presetKey: z.enum(["stamp", "pwe", "bubble", "small_box"]).optional(),
  weightOz: z.number().min(0.1).max(1500).optional(),
  lengthIn: z.number().min(1).max(108).optional(),
  widthIn: z.number().min(1).max(108).optional(),
  heightIn: z.number().min(0.1).max(108).optional(),
  buyerCountry: z.string().length(2).optional(),
  buyerZip: z.string().min(2).max(16).optional(),
});

export const estimateShippoRates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => EstimateInput.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const preset = data.presetKey ? PRESET_PARCEL[data.presetKey] : PRESET_PARCEL.bubble;
    const weightOz = data.weightOz ?? preset.weightOz;
    const lengthIn = data.lengthIn ?? preset.lengthIn;
    const widthIn = data.widthIn ?? preset.widthIn;
    const heightIn = data.heightIn ?? preset.heightIn;

    if (!data.quote) {
      const buyerCountry = (data.buyerCountry || "US").toUpperCase();
      const isInternational = buyerCountry !== "US";
      const shipping = isInternational
        ? 15.5 + Math.max(0, weightOz - 4) * 0.85
        : weightOz <= 2 ? 0.99 : 4.75 + Math.max(0, weightOz - 4) * 0.35;
      return {
        amountUsd: shipping,
        currency: "USD",
        isInternational,
        source: "fallback" as const,
        message: "Using estimated shipping",
      };
    }

    // Derive the seller from a transaction the caller may price; never from caller input.
    const quote = data.quote;
    const rows: { listing?: QuoteListing | null; orders?: QuoteOrder[] | null } = {};
    if (quote.kind === "listing") {
      const { data: listing } = await supabaseAdmin.from("listings")
        .select("id, seller_id, visibility, expires_at, closed_at, is_demo, auction_status")
        .eq("id", quote.listingId).maybeSingle();
      rows.listing = (listing as QuoteListing | null) ?? null;
    } else if (quote.kind === "orders") {
      const { data: orders } = await supabaseAdmin.from("orders")
        .select("id, buyer_id, seller_id").in("id", [...new Set(quote.orderIds)]).eq("buyer_id", userId);
      rows.orders = (orders as QuoteOrder[] | null) ?? [];
    }
    const sellerId = resolveQuoteSellerId(quote, userId, rows);
    if (!sellerId) throw new Error("Shipping estimate unavailable for this item");
    const { data: seller } = await supabaseAdmin
      .from("profiles")
      .select("id, address_line1, address_city, address_state, address_zip, address_country, is_seller, seller_status")
      .eq("id", sellerId)
      .maybeSingle();
    if (!seller || !sellerAuthorizesQuotes(seller as QuoteSeller, quote, userId)) {
      throw new Error("Shipping estimate unavailable for this item");
    }
    // Access log without address contents.
    console.info(JSON.stringify({ event: "shipping_quote_origin_use", requester: userId, seller: sellerId, context: quote.kind,
      ref: quote.kind === "listing" ? quote.listingId : quote.kind === "orders" ? quote.orderIds.length : "self" }));

    const sellerCountry = (seller?.address_country || "US").toUpperCase();

    // Resolve buyer destination — explicit override > buyer profile > seller country (domestic estimate)
    let buyerCountry = (data.buyerCountry || "").toUpperCase();
    let buyerZip = data.buyerZip || "";
    if (!buyerCountry) {
      const { data: buyer } = await supabaseAdmin
        .from("profiles")
        .select("address_country, address_zip")
        .eq("id", userId)
        .single();
      buyerCountry = (buyer?.address_country || sellerCountry).toUpperCase();
      if (!buyerZip) buyerZip = buyer?.address_zip || "";
    }
    const isInternational = buyerCountry !== sellerCountry;

    // Flat-rate untracked presets — don't hit Shippo at all
    if (preset.flatRate && !isInternational) {
      return {
        amountUsd: preset.flatPriceUsd ?? 0.99,
        currency: "USD",
        carrier: "USPS",
        service: data.presetKey === "stamp" ? "Letter (stamp)" : "PWE",
        isInternational: false,
        source: "flat" as const,
        message: "Flat-rate untracked",
      };
    }

    // Fallback when seller hasn't set their address — use offline estimate
    if (!seller?.address_zip || !seller.address_line1) {
      const oz = weightOz;
      const shipping = isInternational
        ? 15.5 + Math.max(0, oz - 4) * 0.85
        : oz <= 2 ? 0.99 : 4.75 + Math.max(0, oz - 4) * 0.35;
      return {
        amountUsd: shipping,
        currency: "USD",
        isInternational,
        source: "fallback" as const,
        message: "Seller hasn't set a return address yet",
      };
    }

    // The primary provider answers first; the backup is asked only when it cannot. Nothing is bought by an estimate.
    try {
      const origin = minimalQuoteOrigin(seller, sellerCountry) as Record<string, string | undefined>;
      const first = await estimateEasyPost(supabaseAdmin, {
        from: { name: "Seller", street1: origin["street1"] || "—", city: origin["city"] ?? "", state: origin["state"] ?? "", zip: origin["zip"] ?? "", country: origin["country"] ?? sellerCountry },
        to: { name: "Buyer", street1: "—", city: buyerCountry === "US" ? "New York" : "London", state: buyerCountry === "US" ? "NY" : "", zip: buyerZip || (buyerCountry === "US" ? "10001" : "SW1A1AA"), country: buyerCountry },
        parcel: { weightOz, lengthIn, widthIn, heightIn },
      });
      if (first) return { amountUsd: first.amountUsd, currency: "USD", carrier: first.carrier, service: first.service, isInternational, source: "easypost" as const };
    } catch (e) { console.error("[easypost] estimate failed", e instanceof Error ? e.message : e); }

    try {
      const shipment = await shippo<any>("/shipments/", {
        method: "POST",
        body: JSON.stringify({
          address_from: minimalQuoteOrigin(seller, sellerCountry),
          address_to: {
            name: "Buyer",
            street1: "—",
            city: buyerCountry === "US" ? "New York" : "London",
            state: buyerCountry === "US" ? "NY" : "",
            zip: buyerZip || (buyerCountry === "US" ? "10001" : "SW1A1AA"),
            country: buyerCountry,
          },
          parcels: [{
            length: String(lengthIn),
            width: String(widthIn),
            height: String(heightIn),
            distance_unit: "in",
            weight: String(weightOz),
            mass_unit: "oz",
          }],
          async: false,
        }),
      });

      const rates = (shipment.rates || []).map((r: any) => ({
        provider: r.provider,
        service: r.servicelevel?.name,
        amount: Number(r.amount),
      })).filter((r: any) => r.amount > 0).sort((a: any, b: any) => a.amount - b.amount);

      if (rates.length === 0) {
        // No carrier rates returned — fall back
        const oz = weightOz;
        const shipping = isInternational
          ? 15.5 + Math.max(0, oz - 4) * 0.85
          : oz <= 2 ? 0.99 : 4.75 + Math.max(0, oz - 4) * 0.35;
        return { amountUsd: shipping, currency: "USD", isInternational, source: "fallback" as const, message: "No carrier rates returned" };
      }

      const cheapest = rates[0];
      return {
        amountUsd: cheapest.amount,
        currency: "USD",
        carrier: cheapest.provider,
        service: cheapest.service,
        isInternational,
        source: "shippo" as const,
      };
    } catch (e: any) {
      const oz = weightOz;
      const shipping = isInternational
        ? 15.5 + Math.max(0, oz - 4) * 0.85
        : oz <= 2 ? 0.99 : 4.75 + Math.max(0, oz - 4) * 0.35;
      return {
        amountUsd: shipping,
        currency: "USD",
        isInternational,
        source: "fallback" as const,
        message: e?.message?.slice(0, 200) || "Carrier API unavailable",
      };
    }
  });

const BuyInput = z.object({
  orderId: z.string().uuid(),
  rateId: z.string().min(1),
  returnAddressId: z.string().uuid().optional(),
});

export const buyShippoLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => BuyInput.parse(data))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id, seller_id, buyer_id, title, amount, shipping_amount, tracking_number, insurance_status, insurance_coverage_cents, is_giveaway, payment_status, status, ship_zip, ship_country, signature_waived, delivery_choice")
      .eq("id", data.orderId)
      .single();
    if (error || !order) throw new Error("Order not found");
    if (order.seller_id !== userId) throw new Error("Only the seller can buy a label");
    // PullBid Live pays for this label: never for an order that is unpaid, cancelled or refunded.
    { const problem = labelPurchaseProblem(order as never); if (problem) throw new Error(problem); }

    // Bind the caller-supplied rate to this order's shipment before paying for
    // it: the quote must run from the seller's address to the buyer's address.
    let shipmentExtra: any = null;
    let sellerAllowsWaiver = false;
    let quotedRate: any = null;
    // A rate quoted by EasyPost is bought from EasyPost; any other rate is Shippo's.
    const ep = parseEasyPostRate(data.rateId);
    // The quote must have been made from the return address the seller selected for this label.
    const ret = await resolveReturnAddress(supabaseAdmin, order.seller_id, data.returnAddressId);
    const origin = { address_zip: ret.zip, address_country: ret.country, street1: ret.street1 };
    let quotedAt: string | null = null;
    let labelAddresses: { from?: unknown; to?: unknown } = {};
    if (ep) {
      const { data: sellerAddr } = await supabaseAdmin.from("profiles").select("address_zip, address_country, allow_signature_waiver").eq("id", order.seller_id).single();
      sellerAllowsWaiver = !!(sellerAddr as any)?.allow_signature_waiver;
      const bound = await bindEasyPostRate(supabaseAdmin, order as any, origin, ep);
      quotedRate = bound.quotedRate;
      quotedAt = bound.quotedAt;
      shipmentExtra = bound.signature ? { signature_confirmation: "STANDARD" } : {};
    } else {
      const rate = await shippo<any>(`/rates/${encodeURIComponent(data.rateId)}`);
      quotedRate = rate;
      const shipmentId = typeof rate?.shipment === "string" ? rate.shipment : rate?.shipment?.object_id;
      const shipment = shipmentId ? await shippo<any>(`/shipments/${encodeURIComponent(shipmentId)}`) : null;
      const resolveAddr = async (a: any) =>
        typeof a === "string" ? await shippo<any>(`/addresses/${encodeURIComponent(a)}`) : a;
      if (shipment) {
        shipment.address_from = await resolveAddr(shipment.address_from);
        shipment.address_to = await resolveAddr(shipment.address_to);
        labelAddresses = { from: shipment.address_from, to: shipment.address_to };
      }
      const { data: sellerAddr } = await supabaseAdmin
        .from("profiles")
        .select("address_zip, address_country, allow_signature_waiver")
        .eq("id", order.seller_id)
        .single();
      sellerAllowsWaiver = !!(sellerAddr as any)?.allow_signature_waiver;
      shipmentExtra = shipment?.extra ?? null;
      const bound = rateBoundToOrder({ rateShipmentId: shipmentId, shipment, order: order as any, seller: origin });
      if (!bound.ok) throw new Error("This shipping rate doesn't match this order. Refresh rates and try again.");
      if (!quotedFromSelectedAddress(shipment?.address_from?.street1, ret.street1)) throw new Error("This shipping rate doesn't match this order. Refresh rates and try again.");
      quotedAt = shipment?.object_created ?? null;
      // PullBid Live picks the label: only the cheapest suitable option may be bought, whatever the
      // browser sends. Giveaway hosts pay the label themselves and may pick any.
      if (!(order as any).is_giveaway) {
        const toCents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
        const all = (Array.isArray(shipment?.rates) ? shipment.rates : []).map((r: any) => toCents(r?.amount)).filter((c: number) => c > 0);
        const rateCents = toCents(rate?.amount);
        const cheapest = all.length ? Math.min(...all) : rateCents;
        // A buyer who paid for a faster service gets that service: the one label allowed is the same one the
        // seller was offered for it, whatever the browser sends.
        const buyerService = liveBuyerService((order as any).delivery_choice);
        if (buyerService) {
          const offered = buyerServiceRate((Array.isArray(shipment?.rates) ? shipment.rates : []).map((r: any) => ({ objectId: r.object_id, provider: r.provider, service: r.servicelevel?.name, amount: r.amount, days: r.estimated_days })), buyerService);
          if (!offered || offered.objectId !== data.rateId) throw new Error(`The buyer paid for ${buyerService.carrier} ${buyerService.service}. Refresh the options and print that label.`);
        } else if (!labelChoiceAllowed(rateCents, cheapest)) {
          throw new Error("That delivery option isn't available for this order. Refresh the options and pick again.");
        }
      }
    }

    // Packages worth $100+ must carry insurance; refuse rates quoted without it.
    const requiredProtection = packageProtection(
      Math.max(0, Math.round(Number((order as any).amount ?? 0) * 100) - Math.round(Number((order as any).shipping_amount ?? 0) * 100)),
      {
        buyerWaivedSignature: !!(order as any).signature_waived,
        sellerAllowsWaiver,
      },
    );
    const insuredUsd = ep ? requiredProtection.insureCents / 100 : Number(shipmentExtra?.insurance?.amount ?? 0);
    if (requiredProtection.required && insuredUsd * 100 < requiredProtection.insureCents) {
      throw new Error("This package needs insurance. Refresh rates and pick one again.");
    }
    if (requiredProtection.signature && !shipmentExtra?.signature_confirmation) {
      throw new Error("This package needs signature confirmation. Refresh rates and pick one again.");
    }

    const isReissue = !!(order as any).tracking_number;
    const isGiveaway = !!(order as any).is_giveaway;

    // Giveaway shipping is charged to the HOST. Refuse to buy the label if
    // they have no saved card — the UI prompts them to add one.
    if (isGiveaway && !isReissue) {
      const pm = await loadHostDefaultPaymentMethod(userId);
      if (!pm?.stripe_customer_id || !pm?.stripe_payment_method_id) {
        throw new Error(
          "Add a payment method before shipping a giveaway. Giveaway shipping is billed to the host's card on file.",
        );
      }
      await verifyBuyerPayment(getStripe(), pm.stripe_customer_id, pm.stripe_payment_method_id, userId);
    }

    // Claim the order atomically before asking the carrier for a label. A second
    // click cannot pass this update while a purchase is pending or after tracking
    // exists. A refunded label clears tracking and returns to pending_shipment,
    // so the existing replacement workflow remains available.
    // The buyer may have corrected the address after these rates were shown: such a quote would print the old address.
    {
      const { data: corrected } = await supabaseAdmin.from("shipment_events").select("created_at").eq("order_id", order.id).eq("source", "buyer_address_correction").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (quoteOlderThanCorrection(quotedAt, (corrected as { created_at?: string } | null)?.created_at)) throw new Error("The buyer updated the delivery address. Refresh rates and try again.");
    }
    const { data: purchaseClaim, error: claimError } = await supabaseAdmin
      .from("orders")
      .update({ label_purchase_started_at: new Date().toISOString() } as any)
      .eq("id", order.id)
      .eq("seller_id", userId)
      .eq("shipping_status", "pending_shipment")
      .is("tracking_number", null)
      .is("label_purchase_started_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) throw new Error("The label purchase could not be locked. Do not retry until the order is checked.");
    if (!purchaseClaim) throw new Error("A label already exists or another purchase is in progress. Do not buy another label.");

    let tx: any;
    if (ep) {
      // One shipment can be bought once; an answer that never arrived is settled by reading the shipment back.
      tx = await purchaseEasyPost(supabaseAdmin, order.id, ep, insuredUsd, quotedRate);
      if (!tx) throw new Error("The carrier did not confirm the label outcome. Do not retry until this order is checked for a purchased label.");
    } else try {
      tx = await shippo<any>("/transactions/", {
        method: "POST",
        body: JSON.stringify({ rate: data.rateId, label_file_type: "PDF", async: false }),
      });
    } catch (providerError) {
      // A timeout can happen after the carrier accepts the request. Keep the
      // claim closed until staff reconcile the provider transaction by rate/order.
      console.error("Label purchase outcome unknown; keeping duplicate guard", { orderId: order.id, rateId: data.rateId, error: providerError });
      throw new Error("The carrier did not confirm the label outcome. Do not retry until this order is checked for a purchased label.");
    }

    if (tx.status !== "SUCCESS") {
      // Shippo confirmed failure: there is no usable label to reconcile, so this
      // order may be quoted and retried after the carrier problem is resolved.
      const { error: releaseError } = await supabaseAdmin
        .from("orders")
        .update({ label_purchase_started_at: null } as any)
        .eq("id", order.id)
        .eq("shipping_status", "pending_shipment")
        .is("tracking_number", null);
      if (releaseError) {
        throw new Error("The carrier declined the label, but the order lock needs reconciliation. Do not retry yet.");
      }
      throw new Error(`Label purchase failed: ${(tx.messages || []).map((m: any) => m.text).join(", ") || "unknown"}`);
    }

    // Shippo may serialize the transaction's rate as an ID. Use the already
    // verified quote for provider, service and exact TEST cost persistence.
    const rateDetails = transactionRateDetails<any>(tx.rate, quotedRate);

    // If this is a reissue, log a manual shipping adjustment.
    // After 3 free adjustments, the label cost is auto-deducted from the seller's balance.
    if (isReissue) {
      const costCents = Math.round(Number(rateDetails?.amount ?? 0) * 100);
      await supabaseAdmin.rpc("record_shipping_adjustment" as any, {
        _order_id: order.id,
        _type: "reissue_label",
        _cost_cents: costCents,
        _notes: `Re-issued label via ${rateDetails?.provider ?? "carrier"}`,
      });
    }

    const labelCostCents = Math.round(Number(rateDetails?.amount ?? 0) * 100);

    // Label purchased — DO NOT mark as shipped. Carrier first-scan webhook
    // (or admin manual override) is what flips us to 'shipped' and starts
    // the 24h payout-eligibility timer.
    // Insurance is "active" only when the carrier label really includes it.
    const insuranceActive = insuredUsd > 0;
    const { error: labelPersistError } = await supabaseAdmin
      .from("orders")
      .update({
        tracking_number: tx.tracking_number,
        tracking_url: tx.tracking_url_provider,
        carrier: rateDetails?.provider || null,
        label_url: tx.label_url || null,
        shipping_status: "label_created",
        label_purchased_at: new Date().toISOString(),
        label_transaction_id: tx.object_id || null,
        label_refund_status: null,
        shipment_insured_cents: insuredUsd > 0 ? Math.round(insuredUsd * 100) : null,
        ...(insuranceActive
          ? {
              insurance_status: "active",
              insurance_purchased_at: new Date().toISOString(),
              insurance_provider_ref: tx.object_id || rateDetails?.object_id || null,
            }
          : {}),
      } as any)
      .eq("id", order.id);
    if (labelPersistError) {
      console.error("Label tracking persistence failed", { orderId: order.id, transactionId: tx.object_id, code: labelPersistError.code });
      let refundRequested = false;
      try {
        if (ep) { if ((await refundEasyPost(ep.shipmentId)).status === "ERROR") throw new Error("refund refused"); }
        else await shippo("/refunds/", { method: "POST", body: JSON.stringify({ transaction: tx.object_id, async: false }) });
        refundRequested = true;
      } catch (refundError) { console.error("Label recovery refund failed", { orderId: order.id, transactionId: tx.object_id, error: refundError }); }
      throw new Error(refundRequested
        ? "The label could not be saved to the order. A refund was requested; do not buy another label until support confirms the refund."
        : "The label could not be saved to the order and its refund needs staff reconciliation. Do not buy another label.");
    }

    // Log lifecycle event
    // Both addresses exactly as printed are kept with the shipment; later profile changes never reach them.
    if (ep) {
      const { getShipment } = await import("./easypost.server");
      const printed = await getShipment(ep.shipmentId).catch(() => null);
      if (printed?.ok && printed.body) labelAddresses = { from: printed.body.from_address, to: printed.body.to_address };
    }
    await recordShipmentAddresses(supabaseAdmin, { orderId: order.id, senderId: order.seller_id, returnAddress: ret, kind: "package", provider: ep ? "easypost" : "shippo", shipmentId: tx.object_id ?? null, ...labelAddresses });

    const { error: lifecycleError } = await supabaseAdmin.from("shipment_events").insert({
      order_id: order.id,
      shipping_status: "label_created",
      source: ep ? PROVIDER_SRC.bought : "shippo_label_purchase",
      message: `Label purchased via ${rateDetails?.provider ?? "carrier"}`,
      // Buyers and sellers can read this history: carrier and service only, never the label price.
      raw: { tracking_number: tx.tracking_number, carrier: rateDetails?.provider ?? null, service: rateDetails?.servicelevel?.name ?? null },
    } as any);
    if (lifecycleError) {
      console.error("Label lifecycle persistence failed", { orderId: order.id, transactionId: tx.object_id, code: lifecycleError.code });
      throw new Error("Tracking was saved, but the shipment history needs reconciliation. Do not buy another label.");
    }

    // Register webhook tracking with Shippo (best-effort) so we get scan updates
    try {
      // EasyPost follows every label it sells on its own; only Shippo labels need registering.
      if (!ep && tx.tracking_number && rateDetails?.provider) {
        await shippo("/tracks/", {
          method: "POST",
          body: JSON.stringify({
            carrier: carrierToken(String(rateDetails.provider)) ?? String(rateDetails.provider).toLowerCase(),
            tracking_number: tx.tracking_number,
            metadata: order.id,
          }),
        });
      }
    } catch (e) {
      console.error("Shippo track registration failed", e);
    }

    // Shipping Margin Revenue: every label PullBid Live pays for is recorded privately (owner/admin
    // only). Giveaway labels are billed to the host's own card below, so they are not part of it.
    if (!isGiveaway && labelCostCents > 0) {
      await recordLabelPurchase(supabaseAdmin as any, {
        orderId: order.id,
        transactionId: tx.object_id || null,
        costCents: labelCostCents,
        carrier: rateDetails?.provider ?? null,
        service: rateDetails?.servicelevel?.name ?? null,
        ...(ep ? { environment: easyPostEnvironment() } : {}),
      });
    }

    // Giveaway shipping → bill the host's saved card for the actual label cost.
    if (isGiveaway && !isReissue && labelCostCents > 0) {
      try {
        const charge = await chargeHostForGiveawayLabel({
          orderId: order.id,
          hostUserId: order.seller_id,
          amountCents: labelCostCents,
          carrier: rateDetails?.provider ?? null,
        });
        if (charge.charged) {
          await supabaseAdmin
            .from("orders")
            .update({ shipping_amount: labelCostCents / 100 } as any)
            .eq("id", order.id);
          await supabaseAdmin.from("shipment_events").insert({
            order_id: order.id,
            shipping_status: "label_created",
            source: "giveaway_host_charge",
            message: `Host charged $${(labelCostCents / 100).toFixed(2)} for giveaway shipping`,
            raw: { payment_intent_id: charge.paymentIntentId, status: charge.status },
          } as any);
        }
      } catch (chargeErr: any) {
        console.error("Giveaway host shipping charge failed", { orderId: order.id, err: chargeErr?.message });
        // Label is already paid — record an adjustment so finance can recover.
        try {
          await supabaseAdmin.rpc("record_shipping_adjustment" as any, {
            _order_id: order.id,
            _type: "giveaway_host_charge_failed",
            _cost_cents: labelCostCents,
            _notes: `Auto-charge to host failed: ${chargeErr?.message?.slice(0, 200) || "unknown"}`,
          });
        } catch {}
        await supabaseAdmin.from("notifications").insert({
          user_id: order.seller_id,
          type: "order",
          body: `We couldn't charge your card for giveaway shipping on "${order.title}". Please update your payment method — we'll retry.`,
          link: "/settings",
        } as any);
      }
    }



    // Notify buyer in-app — label created, awaiting carrier scan
    await supabaseAdmin.from("notifications").insert({
      user_id: order.buyer_id,
      type: "shipping",
      body: `Label created for "${order.title}" — tracking ${tx.tracking_number}. Status will update once the carrier scans it.`,
      link: "/orders",
    });


    // Email buyer (best-effort)
    try {
      const { data: buyer } = await supabaseAdmin.auth.admin.getUserById(order.buyer_id);
      const email = buyer?.user?.email;
      if (email) {
        const carrier = rateDetails?.provider || "carrier";
        const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
        await sendTemplateEmail("activity-notice", email, {
          templateData: { headline: `📦 Your shipping label was created — ${order.title}`, detail: `Carrier: ${carrier}. Tracking: ${tx.tracking_number}. We'll let you know when the carrier scans the package.`, path: "/orders" },
          idempotencyKey: `label-created-${order.id}-${tx.tracking_number}`,
        });
      }
    } catch (e) {
      console.error("Buyer email failed", e);
    }

    return {
      trackingNumber: tx.tracking_number,
      trackingUrl: tx.tracking_url_provider,
      labelUrl: tx.label_url,
      carrier: rateDetails?.provider,
    };
  });

// =====================================================================
// Unused-label refund — only before the carrier's first scan.
// =====================================================================
export const refundShippoLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ orderId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, seller_id, label_transaction_id, shipping_status, first_scan_at, label_refund_status, tracking_number")
      .eq("id", data.orderId)
      .maybeSingle();
    if (!order) throw new Error("Order not found");
    if ((order as any).seller_id !== context.userId) throw new Error("Only the seller can refund this label");
    if (!labelRefundable(order as any)) throw new Error("This label can't be refunded (already scanned by the carrier or already refunded).");

    // The refund goes to the provider that sold this label; labels bought before EasyPost stay with Shippo.
    const viaEasyPost = providerOfTransaction((order as any).label_transaction_id) === "easypost";
    const refund = viaEasyPost
      ? await refundEasyPost(String((order as any).label_transaction_id)).then((r) => ({ status: r.status, object_id: r.refundId, reason: r.reason }))
      : await shippo<any>("/refunds/", {
        method: "POST",
        body: JSON.stringify({ transaction: (order as any).label_transaction_id, async: false }),
      });
    const status = String(refund?.status || "QUEUED").toUpperCase();
    if (status === "ERROR") throw new Error(refund?.reason ?? "The carrier declined this refund.");
    // The label cost only comes back once the carrier confirms; until then it still counts.
    await recordLabelRefund(supabaseAdmin as any, {
      orderId: (order as any).id, transactionId: String((order as any).label_transaction_id),
      refundId: refund?.object_id ? String(refund.object_id) : null, status,
    });

    const { error: refundPersistError } = await supabaseAdmin.from("orders").update({
      label_refund_status: status,
      label_refund_requested_at: new Date().toISOString(),
      tracking_number: null, tracking_url: null, label_url: null, carrier: null,
      label_purchase_started_at: null,
      shipping_status: "pending_shipment",
    } as any).eq("id", (order as any).id);
    if (refundPersistError) throw new Error(`Label refund ${status.toLowerCase()}, but the order needs reconciliation. Do not buy another label.`);
    const { error: refundEventError } = await supabaseAdmin.from("shipment_events").insert({
      order_id: (order as any).id,
      shipping_status: "pending_shipment",
      source: viaEasyPost ? "easypost_label_refund" : "shippo_label_refund",
      message: `Unused label refund ${status.toLowerCase()}`,
      raw: { refund_id: refund?.object_id, tracking_number: (order as any).tracking_number },
    } as any);
    if (refundEventError) throw new Error(`Label refund ${status.toLowerCase()}, but the shipment history needs reconciliation.`);
    return { status };
  });

// Seller setting: let buyers skip signature on $100+ packages.
export const setSignatureWaiverPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ allow: z.boolean() }).parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await supabaseAdmin.from("profiles").update({ allow_signature_waiver: data.allow } as any).eq("id", context.userId);
    if (error) throw new Error("Couldn't save setting");
    return { allow: data.allow };
  });

// Shippo connection status for admins (no secrets returned).
export const getShippoStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: roles } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId);
    if (!(roles || []).some((r: any) => r.role === "owner" || r.role === "admin")) throw new Error("Not allowed");
    const key = process.env.SHIPPO_API_KEY || "";
    const mode = key.startsWith("shippo_test_") ? "test" : key.startsWith("shippo_live_") ? "live" : key ? "unknown" : "missing";
    let reachable = false; let carriers: string[] = [];
    try {
      const r = await shippo<any>("/carrier_accounts/?results=50");
      reachable = true;
      carriers = [...new Set<string>((r.results || []).filter((a: any) => a.active).map((a: any) => String(a.carrier)))].sort();
    } catch { reachable = false; }
    const { data: last } = await supabaseAdmin.from("shippo_webhook_events" as any).select("received_at").order("received_at", { ascending: false }).limit(1).maybeSingle();
    // Tracking recovery and delays, for the Owner's shipping page. A figure that could not be read is null, never zero.
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const overdue = new Date(Date.now() - 10 * 86_400_000).toISOString();
    const [rec, lastRec, stuck, inFlight, delayed] = await Promise.all([
      supabaseAdmin.from("shipment_events").select("id", { count: "exact", head: true }).eq("source", "shippo_recovery").gte("created_at", dayAgo),
      supabaseAdmin.from("shipment_events").select("created_at").eq("source", "shippo_recovery").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabaseAdmin.from("shippo_webhook_events" as any).select("event_key", { count: "exact", head: true }).is("processed_at", null).not("last_error", "is", null),
      supabaseAdmin.from("orders").select("id", { count: "exact", head: true }).not("tracking_number", "is", null).in("shipping_status", ["label_created", "shipped", "in_transit"]).eq("payment_status", "paid"),
      supabaseAdmin.from("orders").select("id", { count: "exact", head: true }).not("tracking_number", "is", null).in("shipping_status", ["shipped", "in_transit"]).eq("payment_status", "paid").lt("shipped_at", overdue),
    ]);
    const n = (r: { count: number | null; error: unknown }) => (r.error ? null : r.count ?? 0);
    const tracking = { recoveredLastDay: n(rec), lastRecoveredAt: (lastRec.data as any)?.created_at ?? null, unfinishedUpdates: n(stuck), parcelsOnTheWay: n(inFlight), parcelsOverdue: n(delayed), recoveryActive: mode === "live" };
    return { mode, reachable, carriers, webhookSecretSet: !!(process.env.SHIPPO_WEBHOOK_SECRET || process.env.SHIPPO_WEBHOOK_TOKEN), lastWebhookAt: (last as any)?.received_at ?? null, tracking };
  });

// =====================================================================
// Trade labels — each sender pays for their own label with their saved card.
// =====================================================================
async function tradeSideFor(tradeId: string, userId: string) {
  const { data: t } = await supabaseAdmin.from("trades")
    .select("id, from_user, to_user, status, from_tracking, to_tracking").eq("id", tradeId).maybeSingle();
  if (!t) throw new Error("Trade not found");
  const side = (t as any).from_user === userId ? "from" : (t as any).to_user === userId ? "to" : null;
  if (!side) throw new Error("Only a trader can ship this trade");
  const recipientId = side === "from" ? (t as any).to_user : (t as any).from_user;
  return { trade: t as any, side: side as "from" | "to", recipientId: recipientId as string };
}

const TradeQuoteInput = z.object({
  tradeId: z.string().uuid(),
  weightOz: z.number().min(0.1).max(1500),
  lengthIn: z.number().min(1).max(108),
  widthIn: z.number().min(1).max(108),
  heightIn: z.number().min(0.1).max(108),
});

export const quoteTradeLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => TradeQuoteInput.parse(d))
  .handler(async ({ data, context }) => {
    const { side, recipientId } = await tradeSideFor(data.tradeId, context.userId);
    const cols = "full_name, address_line1, address_city, address_state, address_zip, address_country, phone";
    const [{ data: me }, { data: them }] = await Promise.all([
      supabaseAdmin.from("profiles").select(cols).eq("id", context.userId).single(),
      supabaseAdmin.from("profiles").select(cols).eq("id", recipientId).single(),
    ]);
    // The sender's own return address: their default saved address, else their profile address.
    const myReturn = await resolveReturnAddress(supabaseAdmin, context.userId).catch(() => null);
    if (!myReturn) throw new Error("Add your shipping address in your profile first");
    const mine = { name: myReturn.name, street1: myReturn.street1, ...(myReturn.street2 ? { street2: myReturn.street2 } : {}), city: myReturn.city, state: myReturn.state, zip: myReturn.zip, country: myReturn.country, phone: myReturn.phone || me?.phone || "" };
    if (!them?.address_line1 || !them.address_zip) throw new Error("Your trade partner hasn't added a shipping address yet");
    const addr = (p: any) => ({ name: p.full_name || "Trader", street1: p.address_line1, city: p.address_city, state: p.address_state, zip: p.address_zip, country: p.address_country || "US", phone: p.phone || "" });
    if (!mine.phone) throw new Error("Add a phone number to your profile — carriers require it on labels");
    const { data: meAuth } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    if (!meAuth?.user?.email) throw new Error("Add an email address to your account — USPS requires the sender's email on labels");
    // A trade always ships tracked. The primary provider quotes first; the backup only when it cannot or already refused this shipment.
    const plan = await tradeLabelPlan(supabaseAdmin, data.tradeId, side);
    if (!plan.length) throw new Error(NO_PROVIDER_MESSAGE);
    if (plan[0] === "easypost") {
      const ep = await quoteEasyPostTrade({ tradeId: data.tradeId, side, from: { ...mine, email: meAuth?.user?.email || "" }, to: addr(them), parcel: { weightOz: data.weightOz, lengthIn: data.lengthIn, widthIn: data.widthIn, heightIn: data.heightIn } });
      if (ep) return { rates: sortRatesCheapestFirst(ep) };
      if (!plan.includes("shippo")) throw new Error("EasyPost returned no rates for this package. Check both addresses, the weight and the size, then try again. Nothing was bought.");
    }
    const shipment = await shippo<any>("/shipments/", {
      method: "POST",
      body: JSON.stringify({
        address_from: { ...mine, email: meAuth?.user?.email || "" }, address_to: addr(them),
        parcels: [{ length: String(data.lengthIn), width: String(data.widthIn), height: String(data.heightIn), distance_unit: "in", weight: String(data.weightOz), mass_unit: "oz" }],
        metadata: `trade:${data.tradeId}:${side}`,
        async: false,
      }),
    });
    const rates = sortRatesCheapestFirst((shipment.rates || []).map((r: any) => ({
      objectId: r.object_id, provider: r.provider, service: r.servicelevel?.name, amount: r.amount, currency: r.currency, days: r.estimated_days,
    })));
    return { rates }; // recipient's address is never returned to the sender
  });

export const buyTradeLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ tradeId: z.string().uuid(), rateId: z.string().min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const { trade, side } = await tradeSideFor(data.tradeId, context.userId);
    if (trade[`${side}_tracking`]) throw new Error("You've already added a shipment for this trade");
    const ep = parseEasyPostRate(data.rateId);
    let rate: any;
    if (ep) {
      const bound = await bindEasyPostTradeRate(data.tradeId, side, ep);
      // The option must still be allowed now (provider on, not a test key beside a live one, not refused for this side),
      // unless its label already exists and this press only finishes recording it.
      if (!bound.alreadyBought && !(await tradeLabelPlan(supabaseAdmin, data.tradeId, side)).includes("easypost")) throw new Error("That option is no longer available. Get rates again.");
      rate = { amount: (bound.costCents / 100).toFixed(2), provider: bound.carrier };
    } else {
      rate = await shippo<any>(`/rates/${encodeURIComponent(data.rateId)}`);
      const shipmentId = typeof rate?.shipment === "string" ? rate.shipment : rate?.shipment?.object_id;
      const shipment = shipmentId ? await shippo<any>(`/shipments/${encodeURIComponent(shipmentId)}`) : null;
      if (shipment?.metadata !== `trade:${data.tradeId}:${side}`) throw new Error("This rate doesn't match this trade. Get rates again.");
      if (!(await tradeLabelPlan(supabaseAdmin, data.tradeId, side)).includes("shippo")) throw new Error("That option is no longer available. Get rates again.");
    }
    const costCents = Math.round(Number(rate.amount ?? 0) * 100);
    if (!(costCents > 0)) throw new Error("This rate doesn't match this trade. Get rates again.");

    // Sender pays: require a saved card before buying anything.
    const pm = await loadHostDefaultPaymentMethod(context.userId);
    if (!pm?.stripe_customer_id || !pm?.stripe_payment_method_id) throw new Error("Add a saved card in Settings to buy a trade label.");
    const stripe = getStripe();
    await verifyBuyerPayment(stripe, pm.stripe_customer_id, pm.stripe_payment_method_id, context.userId);
    const intent = await stripe.paymentIntents.create({
      amount: costCents, currency: "usd", customer: pm.stripe_customer_id, payment_method: pm.stripe_payment_method_id,
      off_session: true, confirm: true, description: `Trade shipping label (${rate.provider ?? "carrier"})`,
      metadata: { kind: "trade_shipping_label", trade_id: data.tradeId, side, user_id: context.userId },
    }, { idempotencyKey: `trade-label:${data.tradeId}:${side}:${data.rateId}` });
    if (intent.status !== "succeeded") throw new Error("Your card couldn't be charged for this label.");
    // A repeated press returns the earlier charge. If that charge was refunded after a failed attempt, nothing has
    // been paid for this option, so no label may be bought on it.
    const chargeId = typeof intent.latest_charge === "string" ? intent.latest_charge : intent.latest_charge?.id;
    const charge = chargeId ? await stripe.charges.retrieve(chargeId) : null;
    if (!charge || charge.refunded || (charge.amount_refunded ?? 0) > 0) throw new Error("That option was refunded after an earlier attempt. Get rates again to buy a label.");

    let tx: any;
    if (ep) {
      const bought = await purchaseEasyPostTrade(supabaseAdmin, data.tradeId, side, ep);
      // The label may exist: the card is not refunded and no other label is bought. Buying the same option again is safe,
      // because the card charge is keyed to this option and the provider sells one shipment only once.
      if (bought.outcome === "unknown") throw new Error("The label wasn't confirmed yet. Wait a minute, then press Buy on the same option again. You will not be charged twice.");
      tx = bought.outcome === "bought" ? { status: "SUCCESS", tracking_number: bought.tracking, label_url: bought.labelUrl, object_id: bought.shipmentId } : { status: "ERROR" };
    } else {
      tx = await shippo<any>("/transactions/", { method: "POST", body: JSON.stringify({ rate: data.rateId, label_file_type: "PDF", async: false, metadata: `trade:${data.tradeId}:${side}` }) });
    }
    if (tx.status !== "SUCCESS") {
      await stripe.refunds.create({ payment_intent: intent.id }, { idempotencyKey: `trade-label-refund:${intent.id}` });
      throw new Error(ep ? "The carrier couldn't create this label. Your card was refunded. Get rates again to use another carrier." : "The carrier couldn't create this label. Your card was refunded.");
    }
    const { error } = await context.supabase.rpc("trade_action", {
      p_trade: data.tradeId, p_action: "ship", p_carrier: String(rate.provider ?? "Carrier"),
      p_tracking: tx.tracking_number, p_body: undefined as any, p_issue: undefined as any,
    });
    if (error) console.error("trade_action ship after label failed", error.message);
    await supabaseAdmin.from("trades").update({ [`${side}_label_url`]: tx.label_url, [`${side}_label_transaction_id`]: tx.object_id } as any).eq("id", data.tradeId);
    await recordTradeShipmentAddresses(supabaseAdmin, { tradeId: data.tradeId, side, senderId: context.userId, provider: ep ? "easypost" : "shippo", shipmentId: tx.object_id ?? null, easyPostShipmentId: ep?.shipmentId ?? null });
    // EasyPost follows its own labels and reports them through its signed notices; only Shippo labels are registered here.
    if (!ep) try {
      await shippo("/tracks/", { method: "POST", body: JSON.stringify({ carrier: carrierToken(String(rate.provider)) ?? String(rate.provider).toLowerCase(), tracking_number: tx.tracking_number, metadata: `trade:${data.tradeId}:${side}` }) });
    } catch (e) { console.error("trade track registration failed", e); }
    return { labelUrl: tx.label_url as string, trackingNumber: tx.tracking_number as string, carrier: rate.provider as string, costUsd: costCents / 100 };
  });

// Admin: every shipment (orders + trades) with status, carrier and protection. No street addresses.
export const listAllShipmentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ filter: z.enum(["all", "problems", "delayed"]).default("all") }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { data: roles } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", context.userId);
    if (!(roles || []).some((r: any) => r.role === "owner" || r.role === "admin")) throw new Error("Not allowed");
    let q = supabaseAdmin.from("orders")
      .select("id, title, buyer_id, seller_id, carrier, tracking_number, shipping_status, label_purchased_at, first_scan_at, carrier_delivered_at, signature_required, shipment_insured_cents, insurance_status, label_refund_status, payment_status")
      .not("tracking_number", "is", null)
      .order("label_purchased_at", { ascending: false, nullsFirst: false })
      .limit(200);
    if (data.filter === "problems") q = q.in("shipping_status", ["delivery_failed", "returned", "lost_package"]);
    if (data.filter === "delayed") q = q.eq("shipping_status", "label_created").lt("label_purchased_at", new Date(Date.now() - 48 * 3600_000).toISOString());
    const { data: orders, error } = await q;
    if (error) throw new Error("Couldn't load shipments");
    const { data: trades } = await supabaseAdmin.from("trades")
      .select("id, from_user, to_user, status, from_carrier, from_tracking, from_carrier_status, from_carrier_delivered_at, to_carrier, to_tracking, to_carrier_status, to_carrier_delivered_at")
      .or("from_tracking.not.is.null,to_tracking.not.is.null").order("updated_at", { ascending: false }).limit(100);
    const ids = [...new Set([...(orders || []).flatMap((o: any) => [o.buyer_id, o.seller_id]), ...(trades || []).flatMap((t: any) => [t.from_user, t.to_user])])];
    const { data: profs } = ids.length ? await supabaseAdmin.from("profiles").select("id, username").in("id", ids) : { data: [] as any[] };
    const name = new Map((profs || []).map((p: any) => [p.id, p.username || String(p.id).slice(0, 8)]));
    const { data: disputes } = (orders || []).length ? await supabaseAdmin.from("disputes").select("order_id").in("order_id", (orders || []).map((o: any) => o.id)).is("closed_at", null) : { data: [] as any[] };
    const disputed = new Set((disputes || []).map((d: any) => d.order_id));
    return {
      orders: (orders || []).map((o: any) => ({ ...o, buyer: name.get(o.buyer_id), seller: name.get(o.seller_id), disputed: disputed.has(o.id) })),
      trades: (trades || []).map((t: any) => ({ ...t, fromName: name.get(t.from_user), toName: name.get(t.to_user) })),
    };
  });

// Buyer: skip signature on a $100+ package, only when that seller allows it.
export const setSignatureWaiver = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ orderId: z.string().uuid(), waived: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: o } = await supabaseAdmin.from("orders").select("id, buyer_id, seller_id, label_purchased_at").eq("id", data.orderId).maybeSingle();
    if (!o || (o as any).buyer_id !== context.userId) throw new Error("Order not found");
    if ((o as any).label_purchased_at) throw new Error("The label is already printed");
    if (data.waived) {
      const { data: s } = await supabaseAdmin.from("profiles").select("allow_signature_waiver").eq("id", (o as any).seller_id).maybeSingle();
      if (!(s as any)?.allow_signature_waiver) throw new Error("This seller requires a signature");
    }
    await supabaseAdmin.from("orders").update({ signature_waived: data.waived } as any).eq("id", data.orderId);
    return { waived: data.waived };
  });
