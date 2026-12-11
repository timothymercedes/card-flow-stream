// Sales tax for a Local Pickup, worked out on the server from the seller's exact pickup address before payment.
// The buyer only ever receives the amount. One rule: the tax service's own answer for the full street address, or checkout stops.
// Never a state table, never a ZIP estimate (Owner rule, Dec 10 2026).

export type PickupTaxPlace = { address: string; city: string; state: string; postalCode: string; country: string };
export type PickupTaxApi = {
  calculations: {
    create(p: {
      currency: "usd";
      line_items: { amount: number; reference: string; tax_behavior: "exclusive"; tax_code?: string }[];
      customer_details: { address: { line1: string; city: string; state: string; postal_code: string; country: string }; address_source: "shipping" };
      expand: string[];
    }): Promise<{
      id: string | null; livemode: boolean; currency: string; tax_amount_exclusive: number;
      line_items?: { data: { amount_tax: number; tax_breakdown?: { amount: number; taxability_reason?: string | null; jurisdiction?: { display_name?: string | null; level?: string | null } | null }[] | null }[] } | null;
    }>;
  };
};
export type PickupTaxAnswer =
  | { ok: true; taxCents: number; reference: string; jurisdiction: string }
  | { ok: false; reason: "bad_place" | "tax_unavailable" | "not_set_up"; buyerMessage: string };

const MESSAGES = {
  bad_place: "This seller's pickup place is incomplete, so sales tax can't be worked out. No charge was made.",
  tax_unavailable: "Sales tax could not be worked out right now. Please try again in a moment; you have not been charged.",
  not_set_up: "Sales tax is not set up for this pickup area yet, so this payment cannot start. No charge was made.",
} as const;
const stop = (reason: keyof typeof MESSAGES): PickupTaxAnswer => ({ ok: false, reason, buyerMessage: MESSAGES[reason] });

/** In-person sale: the tax place is where the buyer takes the item, so the full pickup address is sent, never the buyer's home. */
export async function quotePickupTax(api: PickupTaxApi, p: {
  environment: "sandbox" | "live"; orderRef: string; place: PickupTaxPlace; merchandiseCents: number; taxCode?: string;
}): Promise<PickupTaxAnswer> {
  const line1 = p.place.address.trim(), city = p.place.city.trim(), state = p.place.state.trim().toUpperCase(), zip = p.place.postalCode.trim();
  if (p.place.country.trim().toUpperCase() !== "US" || line1.length < 3 || !city || !/^[A-Z]{2}$/.test(state) || !/^\d{5}(-\d{4})?$/.test(zip)) return stop("bad_place");
  if (!Number.isInteger(p.merchandiseCents) || p.merchandiseCents <= 0) return stop("tax_unavailable");
  try {
    const calc = await api.calculations.create({
      currency: "usd",
      line_items: [{ amount: p.merchandiseCents, reference: p.orderRef, tax_behavior: "exclusive", ...(p.taxCode ? { tax_code: p.taxCode } : {}) }],
      customer_details: { address: { line1, city, state, postal_code: zip, country: "US" }, address_source: "shipping" },
      expand: ["line_items.data.tax_breakdown"],
    });
    // A test answer must never be recorded for a real payment, or the other way round.
    if (calc.livemode !== (p.environment === "live") || calc.currency !== "usd" || !calc.id) return stop("tax_unavailable");
    const total = calc.tax_amount_exclusive;
    const lines = (calc.line_items?.data ?? []).flatMap((l) => l.tax_breakdown ?? []);
    if (!Number.isInteger(total) || total < 0 || lines.length === 0 || lines.reduce((s, l) => s + l.amount, 0) !== total) return stop("tax_unavailable");
    // "We don't collect there" or an unexplained $0 is not the same as "no tax is due".
    const reasons = new Set(lines.map((l) => l.taxability_reason ?? ""));
    if (total === 0 && (reasons.has("not_collecting") || reasons.has("") || reasons.has("not_supported"))) return stop("not_set_up");
    const names = [...new Set(lines.filter((l) => l.amount > 0).map((l) => l.jurisdiction?.display_name ?? "").filter(Boolean))];
    return { ok: true, taxCents: total, reference: calc.id, jurisdiction: `US-${state}${names.length ? ` (${names.join(", ").slice(0, 120)})` : ""}` };
  } catch {
    return stop("tax_unavailable");
  }
}
