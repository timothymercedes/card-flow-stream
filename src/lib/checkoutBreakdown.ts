// The itemized parts of one buyer charge (pure, client-safe). The payment page, the cart and the
// order records all read these same parts, so what the buyer is shown always adds up to what is charged.
export type ChargeParts = {
  itemsCents: number;
  shippingCents: number;
  taxCents: number;
  insuranceCents: number;
  platformFeeCents: number;
  intlFeeCents: number;
  processingFeeCents: number;
};
export type ChargeLineKey = "items" | "shipping" | "tax" | "insurance" | "platform_fee" | "intl_fee" | "processing";
export type ChargeLine = { key: ChargeLineKey; label: string; cents: number };

const LABELS: Record<ChargeLineKey, string> = {
  items: "Items",
  shipping: "Shipping",
  tax: "Sales tax",
  insurance: "Shipping insurance",
  platform_fee: "Platform fee",
  intl_fee: "International processing (4%)",
  processing: "Card processing fee",
};

const whole = (v: number) => Math.max(0, Math.round(Number(v) || 0));

/** One line per part that is charged. Items always appear; a part that costs nothing is left out. */
export function chargeLines(parts: ChargeParts): ChargeLine[] {
  const all: Array<[ChargeLineKey, number]> = [
    ["items", parts.itemsCents], ["shipping", parts.shippingCents], ["tax", parts.taxCents], ["insurance", parts.insuranceCents],
    ["platform_fee", parts.platformFeeCents], ["intl_fee", parts.intlFeeCents], ["processing", parts.processingFeeCents],
  ];
  return all.map(([key, cents]) => ({ key, label: LABELS[key], cents: whole(cents) })).filter((l) => l.key === "items" || l.cents > 0);
}

export const chargeTotalCents = (lines: ChargeLine[]) => lines.reduce((a, l) => a + l.cents, 0);

/** The lines for a charge of exactly `expectedTotalCents`; throws when the parts do not add up to it. */
export function itemizedCharge(parts: ChargeParts, expectedTotalCents: number): ChargeLine[] {
  const lines = chargeLines(parts);
  if (chargeTotalCents(lines) !== Math.round(expectedTotalCents)) throw new Error("This order's total could not be itemized. Nothing was charged; please try again.");
  return lines;
}

/** The payment page's lines: one per charged part, named after the items for the item line. The same lines the buyer is shown. */
export function stripeLineItems(lines: ChargeLine[], itemsName: string) {
  return lines.filter((l) => l.cents > 0).map((l) => ({
    price_data: { currency: "usd", product_data: { name: l.key === "items" ? (itemsName.slice(0, 250) || l.label) : l.label }, unit_amount: l.cents },
    quantity: 1,
  }));
}
