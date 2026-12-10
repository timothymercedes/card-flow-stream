// What the cart shows before payment (pure, client-safe). The same parts the payment page charges,
// so the total in the cart and the amount charged are the same number.
import { chargeLines, chargeTotalCents, type ChargeLine } from "./checkoutBreakdown";

export type CartQuoteOrder = { amount: number | string; shipping_amount?: number | string | null; insurance_fee_cents?: number | null; insurance_paid_by?: string | null };
export type CartQuote = {
  ready: true; lines: ChargeLine[]; totalCents: number;
  /** null = no shipping address yet, or tax could not be worked out; the total then leaves tax out and says so. */
  taxCents: number | null; taxNote: string | null; taxProvider: string | null;
  /** True when the seller pays card processing, so the buyer's processing line is $0.00. */
  sellerPaysProcessing: boolean; processingFeeCents: number;
} | { ready: false; reason: "live" | "unavailable" };

const cents = (v: unknown) => Math.round(Number(v || 0) * 100);
export function cartOrderSums(orders: CartQuoteOrder[]) {
  const shippingCents = orders.reduce((a, o) => a + cents(o.shipping_amount), 0);
  const itemsCents = orders.reduce((a, o) => a + Math.max(0, cents(o.amount) - cents(o.shipping_amount)), 0);
  const insuranceCents = orders.reduce((a, o) => a + (o.insurance_paid_by === "buyer" ? Math.max(0, Math.round(Number(o.insurance_fee_cents || 0))) : 0), 0);
  return { itemsCents, shippingCents, insuranceCents };
}

/** The itemized cart total from the same fee result checkout uses. */
export function cartQuoteFromFees(p: { itemsCents: number; shippingCents: number; insuranceCents: number; taxCents: number | null; platformFeeCents: number; intlFeeCents: number; buyerProcessingFeeCents: number; sellerPaysProcessing: boolean; taxNote: string | null; taxProvider: string | null }): Extract<CartQuote, { ready: true }> {
  const lines = chargeLines({ itemsCents: p.itemsCents, shippingCents: p.shippingCents, taxCents: p.taxCents ?? 0, insuranceCents: p.insuranceCents, platformFeeCents: p.platformFeeCents, intlFeeCents: p.intlFeeCents, processingFeeCents: p.buyerProcessingFeeCents });
  return { ready: true, lines, totalCents: chargeTotalCents(lines), taxCents: p.taxCents, taxNote: p.taxNote, taxProvider: p.taxProvider, sellerPaysProcessing: p.sellerPaysProcessing, processingFeeCents: p.buyerProcessingFeeCents };
}
