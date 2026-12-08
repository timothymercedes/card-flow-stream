/**
 * What a payment receipt shows for one paid order (pure). Every figure comes from the order record the
 * payment confirmation wrote, so the receipt, the order and the charge always show the same amounts.
 */
export type ReceiptOrder = {
  amount: number | string | null; shipping_amount?: number | string | null; tax_cents?: number | null;
  platform_fee_cents?: number | null; buyer_processing_fee_cents?: number | null; final_charged_total_cents?: number | null;
};
export type ReceiptPart = { label: string; cents: number };

const whole = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

export function receiptBreakdown(o: ReceiptOrder): { parts: ReceiptPart[]; totalCents: number } {
  const orderCents = whole(Number(o.amount ?? 0) * 100);
  const shipping = Math.min(orderCents, whole(Number(o.shipping_amount ?? 0) * 100));
  const item = orderCents - shipping;
  const tax = whole(o.tax_cents), platform = whole(o.platform_fee_cents), processing = whole(o.buyer_processing_fee_cents);
  const charged = whole(o.final_charged_total_cents);
  const known = item + shipping + tax + platform + processing;
  // No recorded charge total (older orders): show the order amount only, never a guessed fee.
  if (charged <= 0) return { parts: [{ label: "Item", cents: item }, { label: "Shipping", cents: shipping }], totalCents: orderCents };
  // The recorded parts must not add up to more than was charged; if they do, show the charged total alone.
  if (known > charged) return { parts: [], totalCents: charged };
  const parts: ReceiptPart[] = [{ label: "Item", cents: item }, { label: "Shipping", cents: shipping }];
  if (tax > 0) parts.push({ label: "Sales tax", cents: tax });
  if (platform > 0) parts.push({ label: "Platform fee", cents: platform });
  if (charged - known > 0) parts.push({ label: "Other charges", cents: charged - known });
  if (processing > 0) parts.push({ label: "Card processing fee", cents: processing });
  return { parts, totalCents: charged };
}
