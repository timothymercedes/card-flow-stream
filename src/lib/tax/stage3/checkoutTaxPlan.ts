// What checkout would charge and record for tax (held: used only behind the closed TAX_STAGE3_RELEASED switch).
// One rule: tax is either explained line by line by the provider's answer, or checkout stops.
// It never falls back to a flat estimate, and tax is never part of what a seller earns.
import { resolveTaxDestination, type ShipTo } from "./destinationTax";
import { quoteDestinationTax, type StripeTaxApi, type TaxQuote } from "./stripeTaxRates";

export type TaxPlan =
  | { kind: "charge"; taxCents: number; quote: TaxQuote }
  /** The provider says no tax is due here (e.g. no registration in that state). Recorded, charged $0. */
  | { kind: "no_tax_due"; taxCents: 0; quote: TaxQuote; reasons: string[] }
  /** Checkout must not continue; the buyer is asked to fix the address or try again. */
  | { kind: "stop"; reason: "missing_destination" | "unsupported_country" | "tax_unavailable"; buyerMessage: string };

const MESSAGES = {
  missing_destination: "Add a complete shipping address so tax can be worked out.",
  unsupported_country: "We can't work out tax for this shipping country yet.",
  tax_unavailable: "Tax could not be worked out right now. Please try again in a moment; you have not been charged.",
} as const;

export async function planCheckoutTax(api: StripeTaxApi, p: {
  environment: "sandbox" | "live"; orderRef: string; shipTo: ShipTo | null | undefined;
  merchandiseCents: number; shippingCents: number; taxCode?: string;
}): Promise<TaxPlan> {
  const dest = resolveTaxDestination(p.shipTo);
  if (!dest.ok) return { kind: "stop", reason: dest.reason, buyerMessage: MESSAGES[dest.reason] };
  let quote: TaxQuote;
  try {
    quote = await quoteDestinationTax(api, { environment: p.environment, orderRef: p.orderRef, destination: dest.destination, merchandiseCents: p.merchandiseCents, shippingCents: p.shippingCents, ...(p.taxCode ? { taxCode: p.taxCode } : {}) });
  } catch {
    // Provider down, wrong environment, or lines that do not add up: never guess a tax amount.
    return { kind: "stop", reason: "tax_unavailable", buyerMessage: MESSAGES.tax_unavailable };
  }
  if (quote.totalTaxCents === 0) return { kind: "no_tax_due", taxCents: 0, quote, reasons: quote.zeroTaxReasons };
  return { kind: "charge", taxCents: quote.totalTaxCents, quote };
}

/** The buyer's total and the seller's earnings base for one order. Tax is in the first and never in the second. */
export function orderMoney(p: { merchandiseCents: number; shippingCents: number; buyerFeeCents: number; plan: Extract<TaxPlan, { kind: "charge" | "no_tax_due" }> }) {
  for (const [k, v] of Object.entries({ merchandise: p.merchandiseCents, shipping: p.shippingCents, fee: p.buyerFeeCents })) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`${k} must be whole, non-negative cents`);
  }
  if (p.plan.quote.merchandiseCents !== p.merchandiseCents || p.plan.quote.shippingCents !== p.shippingCents) throw new Error("Tax was worked out for different amounts");
  return {
    buyerTotalCents: p.merchandiseCents + p.shippingCents + p.buyerFeeCents + p.plan.taxCents,
    taxHeldForAuthoritiesCents: p.plan.taxCents,
    sellerEarningsBaseCents: p.merchandiseCents,
  };
}
