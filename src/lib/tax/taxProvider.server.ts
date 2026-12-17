/**
 * Sales tax for every shipped purchase (Marketplace, Live auctions and offers, PB Store, accepted offers, Smart Checkout).
 *
 * One rule (Owner, Dec 17 2026): the tax is Stripe Tax's own answer for the delivery address — state, county, city and
 * special districts — or the payment does not start. There is no rate table in this project and no fallback estimate.
 * Local Pickup uses the pickup place instead (pickupTax.server.ts); PB Bazaar asks Stripe Tax in its own checkout.
 *
 * Tax is added on top of the buyer's total and is held for the tax authorities: it is never part of seller earnings,
 * commission, processing gross-up thresholds or PullBid Live revenue.
 */
import type { StripeTaxApi, TaxLine } from "./stage3/stripeTaxRates";

export type TaxQuoteInput = {
  /** Item subtotal in cents (pre-shipping, pre-tax), after any discount the buyer received. */
  itemCents: number;
  /** Shipping in cents; Stripe Tax decides whether shipping is taxable at the destination. */
  shippingCents: number;
  /** Delivery country (ISO-2). */
  buyerCountry?: string | null;
  buyerState?: string | null;
  buyerPostalCode?: string | null;
  /** Street and city of the delivery address; sent so local and district tax is exact for the address. */
  buyerLine1?: string | null;
  buyerCity?: string | null;
  /** Kept for callers; tax never depends on the seller's location. */
  sellerId?: string | null;
  /** Payment environment of this checkout; when absent, the server's current payment mode. */
  environment?: "sandbox" | "live";
  /** Order reference recorded with the provider's calculation. */
  orderRef?: string;
  /** Kept for callers of controlled test payments; every payment is now taxed the same strict way. */
  controlledLive?: boolean;
};

export type TaxQuote = {
  taxCents: number;
  /** Item + shipping the tax was asked for. */
  taxableSubtotalCents: number;
  /** Effective rate in basis points (tax / subtotal). */
  taxRateBps: number;
  /** "US-NY (New York, New York County, …)"; null when no tax is charged. */
  jurisdiction: string | null;
  provider: "stripe_tax" | "none";
  country: string | null;
  state: string | null;
  /** The provider's calculation reference and its per-jurisdiction lines. */
  reference?: string;
  lines?: TaxLine[];
};

export interface TaxProvider {
  readonly name: TaxQuote["provider"];
  quoteTax(input: TaxQuoteInput): Promise<TaxQuote>;
}

export const TAX_NOT_SET_UP_MESSAGE = "Sales tax is not set up for this delivery address yet, so this payment cannot start. No charge was made.";
export const TAX_UNAVAILABLE_MESSAGE = "Tax could not be worked out right now. Please try again in a moment; you have not been charged.";
/** Stripe's general code for physical goods; used until the accountant confirms a code per department. */
export const TANGIBLE_GOODS_TAX_CODE = "txcd_99999999";
/**
 * When Stripe Tax answers "not registered to collect there" (or gives an unexplained $0), the payment stops instead of
 * being treated as tax-free. A $0 answer is accepted only with a real reason, such as a state with no sales tax on the item.
 */
export const UNREGISTERED_DESTINATION_STOPS_PAYMENT = true;

export function jurisdictionLabel(state: string, lines: readonly TaxLine[]): string {
  const names = [...new Set(lines.filter((l) => l.tax_cents > 0).map((l) => l.jurisdiction_name))];
  return `US-${state}${names.length ? ` (${names.join(", ").slice(0, 160)})` : ""}`;
}

export class DestinationTaxProvider implements TaxProvider {
  readonly name = "stripe_tax" as const;
  constructor(
    private readonly api: () => Promise<StripeTaxApi>,
    private readonly opts: { environment?: "sandbox" | "live"; strict?: boolean; taxCode?: string } = {},
  ) {}

  async quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
    const { planCheckoutTax } = await import("./stage3/checkoutTaxPlan");
    const itemCents = Math.max(0, Math.round(input.itemCents)), shippingCents = Math.max(0, Math.round(input.shippingCents));
    let api: StripeTaxApi;
    try { api = await this.api(); } catch { throw new Error(TAX_UNAVAILABLE_MESSAGE); }
    const plan = await planCheckoutTax(api, {
      environment: this.opts.environment ?? "sandbox", orderRef: input.orderRef ?? "checkout",
      ...(this.opts.taxCode ? { taxCode: this.opts.taxCode } : {}),
      shipTo: { country: input.buyerCountry ?? null, state: input.buyerState ?? null, postalCode: input.buyerPostalCode ?? null, line1: input.buyerLine1 ?? null, city: input.buyerCity ?? null },
      merchandiseCents: itemCents, shippingCents,
    });
    if (plan.kind === "stop") throw new Error(plan.buyerMessage);
    // Never treat "no tax registration there" (or an unexplained $0) as tax-exempt.
    if (this.opts.strict && plan.kind === "no_tax_due" && (plan.reasons.length === 0 || plan.reasons.includes("not_collecting"))) {
      throw new Error(TAX_NOT_SET_UP_MESSAGE);
    }
    const taxable = itemCents + shippingCents;
    return {
      taxCents: plan.taxCents,
      taxableSubtotalCents: taxable,
      taxRateBps: taxable > 0 ? Math.round((plan.taxCents * 10000) / taxable) : 0,
      jurisdiction: plan.taxCents > 0 ? jurisdictionLabel(plan.quote.destination.state, plan.quote.lines) : null,
      provider: "stripe_tax",
      country: plan.quote.destination.country,
      state: plan.quote.destination.state,
      reference: plan.quote.calculationId,
      lines: plan.quote.lines,
    };
  }
}

const providers: Partial<Record<"sandbox" | "live", TaxProvider>> = {};

/** The engine for one payment environment. Test payments ask Stripe's test account, real payments the real account. */
export function getTaxProvider(input?: Pick<TaxQuoteInput, "environment">): TaxProvider {
  const environment = input?.environment ?? "sandbox";
  return (providers[environment] ??= new DestinationTaxProvider(async () => {
    const clients = await import("@/lib/paymentClients.server");
    const stripe = environment === "live" ? clients.createStripeClient("live") : clients.getTestStripe();
    return stripe.tax as unknown as StripeTaxApi;
  }, { environment, strict: UNREGISTERED_DESTINATION_STOPS_PAYMENT, taxCode: TANGIBLE_GOODS_TAX_CODE }));
}

/** Used by every shipped-goods payment path. Throws the buyer's message when tax cannot be worked out; never returns a guess. */
export async function quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
  const country = (input.buyerCountry || "").trim().toUpperCase();
  // Goods exported from the United States carry no US sales tax; duties are the buyer's and are disclosed separately.
  if (country && country !== "US") {
    return { taxCents: 0, taxableSubtotalCents: Math.max(0, Math.round(input.itemCents + input.shippingCents)), taxRateBps: 0, jurisdiction: null, provider: "none", country, state: (input.buyerState || "").toUpperCase() || null };
  }
  let environment = input.environment;
  if (!environment) {
    const { currentPaymentMode } = await import("@/lib/paymentClients.server");
    environment = currentPaymentMode() === "live" ? "live" : "sandbox";
  }
  return getTaxProvider({ environment }).quoteTax(input);
}
