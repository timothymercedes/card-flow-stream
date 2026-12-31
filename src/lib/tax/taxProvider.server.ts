/**
 * Sales tax for every shipped purchase (Marketplace, Live auctions and offers, PB Store, accepted offers, Smart Checkout).
 *
 * One rule (Owner, Dec 17 2026): the tax is Stripe Tax's own answer for the delivery address — state, county, city and
 * special districts — or the payment does not start. There is no rate table in this project and no fallback estimate.
 * What happens in each state is the Owner's state register (tax_state_register): registered collects, registration
 * required or not yet reviewed stops the payment, no obligation / no sales tax sells without tax with the reason recorded.
 * Local Pickup uses the pickup place instead (pickupTax.server.ts); PB Bazaar asks Stripe Tax in its own checkout.
 *
 * Tax is added on top of the buyer's total and is held for the tax authorities: it is never part of seller earnings,
 * commission, processing gross-up thresholds or PullBid Live revenue.
 */
import type { StripeTaxApi, TaxLine } from "./stage3/stripeTaxRates";
import { providerCollecting, readRegisterDecision, type TaxRegisterDecision } from "./taxRegister";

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
  /** A price shown before payment (cart, offer screens): decided the same way, but not written to the Owner's decision record. */
  preview?: boolean;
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
  /** Whether Stripe Tax is collecting at this address (see providerCollecting); the state register decides with it. */
  providerCollecting?: boolean;
  /** Set when the Owner's register allows this sale without tax: the recorded reason, never an assumption. */
  noTaxReason?: string;
};

export interface TaxProvider {
  readonly name: TaxQuote["provider"];
  quoteTax(input: TaxQuoteInput): Promise<TaxQuote>;
}

export const TAX_NOT_SET_UP_MESSAGE = "Sales tax is not set up for this delivery address yet, so this payment cannot start. No charge was made.";
export const TAX_UNAVAILABLE_MESSAGE = "Tax could not be worked out right now. Please try again in a moment; you have not been charged.";
/** Stripe's general code for physical goods; used until the accountant confirms a code per department. */
export const TANGIBLE_GOODS_TAX_CODE = "txcd_99999999";
export function jurisdictionLabel(state: string, lines: readonly TaxLine[]): string {
  const names = [...new Set(lines.filter((l) => l.tax_cents > 0).map((l) => l.jurisdiction_name))];
  return `US-${state}${names.length ? ` (${names.join(", ").slice(0, 160)})` : ""}`;
}

export class DestinationTaxProvider implements TaxProvider {
  readonly name = "stripe_tax" as const;
  constructor(
    private readonly api: () => Promise<StripeTaxApi>,
    private readonly opts: { environment?: "sandbox" | "live"; taxCode?: string } = {},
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
    // What a $0 answer means (no sales tax there, or not registered) is decided by the Owner's state register in quoteTax.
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
      providerCollecting: providerCollecting(plan.taxCents, plan.kind === "no_tax_due" ? plan.reasons : []),
    };
  }
}

/** Territories on the Owner's register; an address saved with one of these as its country is decided by the register. */
export const US_TERRITORY_CODES: ReadonlySet<string> = new Set(["PR", "GU", "VI", "AS", "MP"]);

const providers: Partial<Record<"sandbox" | "live", TaxProvider>> = {};

/** The engine for one payment environment. Test payments ask Stripe's test account, real payments the real account. */
export function getTaxProvider(input?: Pick<TaxQuoteInput, "environment">): TaxProvider {
  const environment = input?.environment ?? "sandbox";
  return (providers[environment] ??= new DestinationTaxProvider(async () => {
    const clients = await import("@/lib/paymentClients.server");
    const stripe = environment === "live" ? clients.createStripeClient("live") : clients.getTestStripe();
    return stripe.tax as unknown as StripeTaxApi;
  }, { environment, taxCode: TANGIBLE_GOODS_TAX_CODE }));
}

/** Applies the register's answer to Stripe's quote: collect it, sell without tax for a recorded reason, or stop. */
export function applyRegisterDecision(quote: TaxQuote, decision: TaxRegisterDecision): TaxQuote {
  if (decision.action === "collect") return quote;
  if (decision.action === "allow_no_tax" && quote.taxCents === 0) return { ...quote, taxRateBps: 0, jurisdiction: null, noTaxReason: decision.reason };
  throw new Error(TAX_NOT_SET_UP_MESSAGE);
}

/** Asks the database's one payment rule. Any failure to get a clear answer stops the payment. */
async function registerDecision(quote: TaxQuote, input: TaxQuoteInput, environment: "sandbox" | "live"): Promise<TaxRegisterDecision> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).rpc("tax_checkout_decision", {
      _code: quote.state ?? "", _provider_collecting: quote.providerCollecting ?? null, _tax_cents: quote.taxCents,
      // A price preview has no order yet; only real payment attempts are written to the Owner's decision record.
      _order_ref: input.orderRef ?? null, _environment: environment, _record: !!input.orderRef && !input.preview,
    });
    if (error) throw new Error(TAX_UNAVAILABLE_MESSAGE);
    return readRegisterDecision(data);
  } catch { throw new Error(TAX_UNAVAILABLE_MESSAGE); }
}

/**
 * The Owner's state register applied to a tax answer a checkout obtained itself (PB Bazaar asks per product line).
 * Same database rule as quoteTax: collect, sell without tax for a recorded reason, or stop. Never a guess.
 */
export async function taxRegisterDecision(p: { state: string; providerCollecting: boolean; taxCents: number; orderRef: string; environment: "sandbox" | "live" }): Promise<TaxRegisterDecision> {
  const quote: TaxQuote = { taxCents: p.taxCents, taxableSubtotalCents: 0, taxRateBps: 0, jurisdiction: null, provider: "stripe_tax", country: "US", state: p.state.trim().toUpperCase(), providerCollecting: p.providerCollecting };
  const decision = await registerDecision(quote, { itemCents: 0, shippingCents: 0, orderRef: p.orderRef }, p.environment);
  // Tax worked out for a place the register says is not collected in is a disagreement, never a sale.
  if (decision.action === "allow_no_tax" && p.taxCents !== 0) return { action: "block", reason: "register_and_provider_disagree" };
  return decision;
}

/** How long Stripe's answer for exactly the same address and amounts is reused for a price shown before payment. */
export const TAX_PREVIEW_REUSE_MS = 10 * 60 * 1000;
const recentQuotes = new Map<string, { at: number; quote: Promise<TaxQuote> }>();
export function taxQuoteKey(input: TaxQuoteInput, environment: "sandbox" | "live"): string {
  const t = (v: string | null | undefined) => (v ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  return [environment, Math.max(0, Math.round(input.itemCents)), Math.max(0, Math.round(input.shippingCents)), t(input.buyerCountry), t(input.buyerState), t(input.buyerPostalCode), t(input.buyerLine1), t(input.buyerCity)].join("|");
}
/**
 * Stripe bills every tax calculation. A price shown before payment (cart, bidding and offer screens) for exactly the
 * same address and amounts reuses Stripe's own recent answer instead of asking again. A real payment attempt always
 * asks Stripe afresh, and the Owner's state register is consulted every time, so no tax amount or obligation changes.
 */
async function providerQuote(input: TaxQuoteInput, environment: "sandbox" | "live", now = Date.now()): Promise<TaxQuote> {
  const key = taxQuoteKey(input, environment);
  if (input.preview) {
    const hit = recentQuotes.get(key);
    if (hit && now - hit.at < TAX_PREVIEW_REUSE_MS) { try { return { ...(await hit.quote) }; } catch { recentQuotes.delete(key); } }
  }
  const quote = getTaxProvider({ environment }).quoteTax(input);
  recentQuotes.set(key, { at: now, quote });
  quote.catch(() => { if (recentQuotes.get(key)?.quote === quote) recentQuotes.delete(key); });
  if (recentQuotes.size > 500) for (const [k, v] of recentQuotes) { if (now - v.at >= TAX_PREVIEW_REUSE_MS || recentQuotes.size > 400) recentQuotes.delete(k); else break; }
  return quote;
}

/** Used by every shipped-goods payment path. Throws the buyer's message when tax cannot be worked out; never returns a guess. */
export async function quoteTax(input: TaxQuoteInput): Promise<TaxQuote> {
  let country = (input.buyerCountry || "").trim().toUpperCase();
  // A US territory saved as its own country is still a line on the Owner's state register, never "abroad".
  if (US_TERRITORY_CODES.has(country)) { input = { ...input, buyerCountry: "US", buyerState: country }; country = "US"; }
  // Goods exported from the United States carry no US sales tax; duties are the buyer's and are disclosed separately.
  if (country && country !== "US") {
    return { taxCents: 0, taxableSubtotalCents: Math.max(0, Math.round(input.itemCents + input.shippingCents)), taxRateBps: 0, jurisdiction: null, provider: "none", country, state: (input.buyerState || "").toUpperCase() || null };
  }
  let environment = input.environment;
  if (!environment) {
    const { currentPaymentMode } = await import("@/lib/paymentClients.server");
    environment = currentPaymentMode() === "live" ? "live" : "sandbox";
  }
  const quote = await providerQuote(input, environment);
  return applyRegisterDecision(quote, await registerDecision(quote, input, environment));
}
