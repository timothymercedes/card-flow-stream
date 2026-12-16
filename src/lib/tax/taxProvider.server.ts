/**
 * Tax provider abstraction.
 *
 * The marketplace currently uses a lightweight US state-rate table
 * (`StateTableTaxProvider`). The same `quoteTax()` signature is designed to
 * be swappable for a Stripe Tax (or TaxJar) provider later WITHOUT
 * touching the checkout UI, payout math, order schema, or admin
 * accounting — every caller goes through this module and only stores the
 * normalized fields below on each order.
 *
 * To switch providers in the future:
 *   1. Implement a new `TaxProvider` (e.g. `StripeTaxProvider`) that calls
 *      the external engine inside `quoteTax`.
 *   2. Update `getTaxProvider()` to return it (gate by env var or feature
 *      flag). No other code changes are required.
 *
 * Tax economics: tax cents flow on TOP of the buyer total and are added
 * to `application_fee_amount` so the platform receives the collected tax
 * (marketplace facilitator model). Seller payout (`sellerNet`) is
 * unaffected by tax. Tax never enters processing-fee gross-up or
 * commission math.
 */
import { calculateOrderTaxCents, salesTaxRate } from "@/lib/salesTax";

export type TaxQuoteInput = {
  /** Item subtotal in cents (pre-shipping, pre-tax). */
  itemCents: number;
  /** Shipping in cents — taxable in most US states when part of a taxable sale. */
  shippingCents: number;
  /** Buyer destination country (ISO-2). Non-US → 0 tax (customs handled separately). */
  buyerCountry?: string | null;
  /** Buyer destination state/region. */
  buyerState?: string | null;
  /** Optional seller id — reserved for future origin-based or nexus logic. */
  sellerId?: string | null;
  /** Ship-to ZIP code; needed for destination-based tax. */
  buyerPostalCode?: string | null;
  /** Payment environment of this checkout. Destination tax runs only for "sandbox" until a separate live release. */
  environment?: "sandbox" | "live";
  /** Order reference recorded with the provider's calculation. */
  orderRef?: string;
  /** True only for an owner-approved controlled live test payment: tax then comes from the live provider or checkout stops. */
  controlledLive?: boolean;
};

export type TaxQuote = {
  /** Tax to charge the buyer, in cents. */
  taxCents: number;
  /** Base amount tax was computed on (item + shipping). */
  taxableSubtotalCents: number;
  /** Applied rate in basis points (725 = 7.25%). */
  taxRateBps: number;
  /** Human label of the jurisdiction (e.g. "US-CA"). Null for non-taxed regions. */
  jurisdiction: string | null;
  /** Which engine produced this quote — persisted for audit/reporting. */
  provider: "state_table" | "stripe_tax" | "taxjar" | "none";
  /** Snapshot of buyer destination so orders are auditable later. */
  country: string | null;
  state: string | null;
};

export interface TaxProvider {
  readonly name: TaxQuote["provider"];
  quoteTax(input: TaxQuoteInput): Promise<TaxQuote>;
}

/** Default provider — US state flat-rate table. Used today. */
class StateTableTaxProvider implements TaxProvider {
  readonly name = "state_table" as const;

  async quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
    const country = (input.buyerCountry || "").toUpperCase() || null;
    const state = (input.buyerState || "").toUpperCase() || null;
    const taxableSubtotalCents = Math.max(0, Math.round(input.itemCents + input.shippingCents));
    const rate = salesTaxRate(country, state);
    const taxCents = calculateOrderTaxCents(input.itemCents, input.shippingCents, country, state);
    const taxed = rate > 0 && taxCents > 0;
    return {
      taxCents,
      taxableSubtotalCents,
      taxRateBps: Math.round(rate * 10000),
      jurisdiction: taxed ? `${country}-${state}` : null,
      provider: "state_table",
      country,
      state,
    };
  }
}

/**
 * Destination-based tax from Stripe Tax (Tax Stage 3). The amount is the provider's exact answer,
 * a recorded $0, or checkout stops with a message for the buyer; it never falls back to the flat
 * state estimate. Closed unless TAX_STAGE3_RELEASED is exactly "true", and then only for Test Mode
 * checkouts: real payments keep the state table until a separate live release.
 */
export class DestinationTaxProvider implements TaxProvider {
  readonly name = "stripe_tax" as const;
  constructor(
    private readonly api: () => Promise<import("./stage3/stripeTaxRates").StripeTaxApi>,
    /** strict: a $0 answer is accepted only when the provider gives a reason other than "not collecting there". */
    private readonly opts: { environment?: "sandbox" | "live"; strict?: boolean; taxCode?: string } = {},
  ) {}

  async quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
    const { planCheckoutTax } = await import("./stage3/checkoutTaxPlan");
    const itemCents = Math.max(0, Math.round(input.itemCents)), shippingCents = Math.max(0, Math.round(input.shippingCents));
    const plan = await planCheckoutTax(await this.api(), {
      environment: this.opts.environment ?? "sandbox", orderRef: input.orderRef ?? "checkout",
      ...(this.opts.taxCode ? { taxCode: this.opts.taxCode } : {}),
      shipTo: { country: input.buyerCountry ?? null, state: input.buyerState ?? null, postalCode: input.buyerPostalCode ?? null },
      merchandiseCents: itemCents, shippingCents,
    });
    if (plan.kind === "stop") throw new Error(plan.buyerMessage);
    // Never treat "no tax registration there" (or an unexplained $0) as tax-exempt on a real payment.
    if (this.opts.strict && plan.kind === "no_tax_due" && (plan.reasons.length === 0 || plan.reasons.includes("not_collecting"))) {
      throw new Error(TAX_NOT_SET_UP_MESSAGE);
    }
    const taxable = itemCents + shippingCents;
    return {
      taxCents: plan.taxCents,
      taxableSubtotalCents: taxable,
      taxRateBps: taxable > 0 ? Math.round((plan.taxCents * 10000) / taxable) : 0,
      jurisdiction: plan.taxCents > 0 ? `${plan.quote.destination.country}-${plan.quote.destination.state}` : null,
      provider: "stripe_tax",
      country: plan.quote.destination.country,
      state: plan.quote.destination.state,
    };
  }
}

export const TAX_NOT_SET_UP_MESSAGE = "Sales tax is not set up for this delivery address yet, so this payment cannot start. No charge was made.";
/** Stripe's general code for physical goods; used for controlled live tests until the accountant confirms a code per department. */
export const TANGIBLE_GOODS_TAX_CODE = "txcd_99999999";

/** True only when the owner has released destination tax AND this checkout is a Test Mode one. */
export function destinationTaxApplies(flag: string | undefined, input: Pick<TaxQuoteInput, "environment">): boolean {
  return flag === "true" && input.environment === "sandbox";
}

let _provider: TaxProvider | null = null;
let _destination: TaxProvider | null = null;
let _controlledLive: TaxProvider | null = null;

export function getTaxProvider(input?: Pick<TaxQuoteInput, "environment" | "controlledLive">): TaxProvider {
  if (input?.controlledLive === true && input.environment === "live") {
    _controlledLive ??= new DestinationTaxProvider(async () => {
      const { createStripeClient } = await import("@/lib/paymentClients.server");
      return createStripeClient("live").tax as unknown as import("./stage3/stripeTaxRates").StripeTaxApi;
    }, { environment: "live", strict: true, taxCode: TANGIBLE_GOODS_TAX_CODE });
    return _controlledLive;
  }
  if (input && destinationTaxApplies(process.env["TAX_STAGE3_RELEASED"], input)) {
    _destination ??= new DestinationTaxProvider(async () => {
      const { getTestStripe } = await import("@/lib/paymentClients.server");
      return getTestStripe().tax as unknown as import("./stage3/stripeTaxRates").StripeTaxApi;
    });
    return _destination;
  }
  _provider ??= new StateTableTaxProvider();
  return _provider;
}

/** Convenience wrapper used by checkout / auction / preview code paths. */
export async function quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
  return getTaxProvider(input).quoteTax(input);
}
