// Destination tax from Stripe Tax: the one engine every shipped purchase uses.
// Asks Stripe Tax for the tax on one order shipped to one address and turns the answer
// into the per-jurisdiction lines stored by record_order_tax_breakdown. No rate table
// lives in this project: the rate source is always the provider's answer.
import type { Destination } from "./destinationTax";

export type TaxLine = {
  applies_to: "merchandise" | "shipping";
  jurisdiction_level: "country" | "state" | "county" | "city" | "district";
  jurisdiction_name: string;
  rate_ppm: number;
  taxable_cents: number;
  tax_cents: number;
};
export type TaxQuote = {
  calculationId: string;
  destination: Destination;
  merchandiseCents: number;
  shippingCents: number;
  totalTaxCents: number;
  lines: TaxLine[];
  /** Why Stripe charged nothing, when it charged nothing (e.g. "not_collecting"). */
  zeroTaxReasons: string[];
};

type RateDetails = { percentage_decimal?: string | null; tax_type?: string | null } | null;
type Breakdown = {
  amount: number; taxable_amount?: number | null;
  jurisdiction?: { level?: string | null; display_name?: string | null; state?: string | null; country?: string | null } | null;
  tax_rate_details?: RateDetails; taxability_reason?: string | null;
};
export type StripeTaxCalculation = {
  id: string | null; livemode: boolean; currency: string;
  tax_amount_exclusive: number;
  line_items?: { data: { amount: number; amount_tax: number; reference?: string | null; tax_breakdown?: Breakdown[] | null }[] } | null;
  shipping_cost?: { amount: number; amount_tax: number; tax_breakdown?: Breakdown[] | null } | null;
};
/** The single Stripe call this module makes. */
export interface StripeTaxApi {
  calculations: {
    create(p: {
      currency: "usd";
      line_items: { amount: number; reference: string; tax_behavior: "exclusive"; tax_code?: string }[];
      shipping_cost?: { amount: number; tax_behavior: "exclusive" };
      customer_details: { address: { country: string; state: string; postal_code: string; line1?: string; city?: string }; address_source: "shipping" };
      expand: string[];
    }): Promise<StripeTaxCalculation>;
  };
}

const LEVELS = new Set(["country", "state", "county", "city", "district"]);
const cents = (n: number, name: string) => { if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be whole, non-negative cents`); return n; };

/** "8.875" -> 88750 millionths. Exact string maths, no floating point. */
export function percentToPpm(decimal: string | null | undefined): number {
  const m = /^(\d{1,3})(?:\.(\d{1,6}))?$/.exec((decimal ?? "").trim());
  if (!m) throw new Error("Unreadable tax rate");
  const ppm = Number(m[1]) * 10000 + Number((m[2] ?? "").padEnd(4, "0").slice(0, 4));
  if (ppm > 250000) throw new Error("Tax rate out of range");
  return ppm;
}

function toLines(appliesTo: TaxLine["applies_to"], breakdown: Breakdown[] | null | undefined, reasons: string[]): TaxLine[] {
  const out: TaxLine[] = [];
  for (const b of breakdown ?? []) {
    if (b.amount === 0) { if (b.taxability_reason) reasons.push(b.taxability_reason); continue; }
    const level = (b.jurisdiction?.level ?? "").toLowerCase();
    if (!LEVELS.has(level)) throw new Error("Unknown tax jurisdiction level");
    const name = (b.jurisdiction?.display_name ?? "").trim();
    if (!name) throw new Error("Tax jurisdiction has no name");
    out.push({
      applies_to: appliesTo, jurisdiction_level: level as TaxLine["jurisdiction_level"], jurisdiction_name: name.slice(0, 120),
      rate_ppm: percentToPpm(b.tax_rate_details?.percentage_decimal), taxable_cents: cents(b.taxable_amount ?? 0, "taxable"), tax_cents: cents(b.amount, "tax"),
    });
  }
  return out;
}

export async function quoteDestinationTax(api: StripeTaxApi, p: {
  environment: "sandbox" | "live"; orderRef: string; destination: Destination;
  merchandiseCents: number; shippingCents: number;
  /** Stripe product tax code for the merchandise; omitted = the account's default. Must be confirmed by the accountant per department. */
  taxCode?: string;
}): Promise<TaxQuote> {
  cents(p.merchandiseCents, "merchandise"); cents(p.shippingCents, "shipping");
  if (p.merchandiseCents === 0) throw new Error("Nothing to tax");
  if (p.destination.country !== "US") throw new Error("Only United States destinations are supported");
  const calc = await api.calculations.create({
    currency: "usd",
    line_items: [{ amount: p.merchandiseCents, reference: p.orderRef, tax_behavior: "exclusive", ...(p.taxCode ? { tax_code: p.taxCode } : {}) }],
    ...(p.shippingCents > 0 ? { shipping_cost: { amount: p.shippingCents, tax_behavior: "exclusive" as const } } : {}),
    customer_details: { address: { country: p.destination.country, state: p.destination.state, postal_code: p.destination.postalCode, ...(p.destination.line1 && p.destination.city ? { line1: p.destination.line1, city: p.destination.city } : {}) }, address_source: "shipping" },
    expand: ["line_items.data.tax_breakdown", "shipping_cost.tax_breakdown"],
  });
  // A test-mode quote must never be recorded as a real one, or the other way round.
  if (calc.livemode !== (p.environment === "live")) throw new Error("Tax answer does not belong to this environment");
  if (calc.currency !== "usd") throw new Error("Unexpected currency");
  if (!calc.id) throw new Error("Tax answer has no reference");
  const reasons: string[] = [];
  const lines = [
    ...(calc.line_items?.data ?? []).flatMap((li) => toLines("merchandise", li.tax_breakdown, reasons)),
    ...toLines("shipping", calc.shipping_cost?.tax_breakdown, reasons),
  ];
  const total = cents(calc.tax_amount_exclusive, "tax");
  const sum = lines.reduce((s, l) => s + l.tax_cents, 0);
  // Never store or charge a total the jurisdiction lines do not explain.
  if (sum !== total) throw new Error("Tax lines do not add up to the total");
  if (lines.length > 40) throw new Error("Too many tax lines");
  return { calculationId: calc.id, destination: p.destination, merchandiseCents: p.merchandiseCents, shippingCents: p.shippingCents, totalTaxCents: total, lines, zeroTaxReasons: [...new Set(reasons)] };
}
