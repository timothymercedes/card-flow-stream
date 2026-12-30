import { refundedTaxShare, type TaxSale } from "./taxCenter";

export type DatedTaxSale = TaxSale & { paidAtMs: number };
export const TAX_ALL_FROM = "2024-01-01T00:00:00Z";
export const TAX_ALL_TO = "2101-01-01T00:00:00Z";

/**
 * A sale belongs in the tax figures only when a payment was really taken: it carries a payment or charge reference, or
 * money was refunded on it. An order that only has a "paid" time stamp and no payment behind it (an early record that
 * was never charged) is history, not a sale, and never a "sale with no tax".
 */
export const paymentWasTaken = (o: { stripe_payment_intent_id?: string | null; stripe_charge_id?: string | null; refunded_amount?: number | string | null }): boolean =>
  !!o.stripe_payment_intent_id || !!o.stripe_charge_id || Number(o.refunded_amount ?? 0) > 0;

/** Every paid sale of every division with its tax, for the Owner Tax Center. Reads only. `db` is the service client; the caller has already checked the Owner. */
export async function readTaxSales(db: any, from: string, to: string): Promise<{ sales: DatedTaxSale[]; unread: string[]; truncated: boolean }> {
  const cents = (v: unknown) => Math.round(Number(v ?? 0));
  const unread: string[] = [];
  let truncated = false;
  async function pages(label: string, table: string, columns: string, key: string): Promise<any[]> {
    const out: any[] = [];
    for (let page = 0; ; page++) {
      if (page >= 20) { truncated = true; break; }
      const { data: batch, error } = await db.from(table).select(columns).not("paid_at", "is", null).gte("paid_at", from).lt("paid_at", to).order("paid_at").order(key).range(page * 1000, page * 1000 + 999);
      if (error) { unread.push(label); return []; }
      out.push(...(batch ?? []));
      if ((batch ?? []).length < 1000) break;
    }
    return out;
  }
  const [orders, bazaar, pickups] = await Promise.all([
    pages("Marketplace, Live Auctions and PB Store", "orders", "id,amount,tax_cents,refunded_tax_cents,tax_state,tax_jurisdiction,tax_provider,stream_id,company_retail,paid_at,stripe_payment_intent_id,stripe_charge_id,refunded_amount", "id"),
    pages("PB Bazaar", "bazaar_orders", "id,environment,subtotal_cents,shipping_cents,tax_cents,total_cents,tax_state,tax_jurisdiction,tax_provider,paid_at", "id"),
    pages("Local Pickup", "pickup_checkouts", "order_id,environment,merchandise_cents,tax_cents,refunded_tax_cents,tax_jurisdiction,paid_at", "order_id"),
  ]);
  // PB Bazaar keeps one amount per refund; only refunds the payment provider confirmed count.
  const bazaarRefunded = new Map<string, number>();
  let bazaarRefundsRead = true;
  const taxed = bazaar.filter((o) => cents(o.tax_cents) > 0).map((o) => String(o.id));
  for (let i = 0; i < taxed.length && bazaarRefundsRead; i += 100) {
    const { data: refunds, error } = await db.from("bazaar_order_refunds").select("order_id,amount_cents").eq("state", "confirmed").in("order_id", taxed.slice(i, i + 100)).limit(5000);
    if (error) { bazaarRefundsRead = false; unread.push("PB Bazaar refunds"); break; }
    for (const r of refunds ?? []) bazaarRefunded.set(String(r.order_id), (bazaarRefunded.get(String(r.order_id)) ?? 0) + cents(r.amount_cents));
  }
  const at = (v: unknown) => Date.parse(String(v));
  const stateOf = (j: unknown) => /^US-([A-Z]{2})/.exec(String(j ?? ""))?.[1] ?? null;
  const sales: DatedTaxSale[] = [
    ...orders.filter(paymentWasTaken).map((o) => ({ paidAtMs: at(o.paid_at), division: o.company_retail ? "pb_store" as const : o.stream_id ? "live" as const : "marketplace" as const, test: false, saleCents: cents(Number(o.amount) * 100), taxCents: cents(o.tax_cents), refundedTaxCents: cents(o.refunded_tax_cents), state: o.tax_state ?? null, jurisdiction: o.tax_jurisdiction ?? null, provider: o.tax_provider ?? null })),
    ...bazaar.map((o) => ({ paidAtMs: at(o.paid_at), division: "pb_bazaar" as const, test: o.environment !== "live" && o.environment !== "production", saleCents: cents(o.subtotal_cents) + cents(o.shipping_cents), taxCents: cents(o.tax_cents), refundedTaxCents: bazaarRefundsRead ? refundedTaxShare(cents(o.tax_cents), cents(o.total_cents), bazaarRefunded.get(String(o.id)) ?? 0) : null, state: o.tax_state ?? null, jurisdiction: o.tax_jurisdiction ?? null, provider: o.tax_provider ?? null })),
    ...pickups.map((o) => ({ paidAtMs: at(o.paid_at), division: "local_pickup" as const, test: o.environment !== "live" && o.environment !== "production", saleCents: cents(o.merchandise_cents), taxCents: cents(o.tax_cents), refundedTaxCents: cents(o.refunded_tax_cents), state: stateOf(o.tax_jurisdiction), jurisdiction: o.tax_jurisdiction ?? null, provider: "stripe_tax" })),
  ];
  return { sales, unread, truncated };
}
