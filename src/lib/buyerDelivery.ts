import { z } from "zod";

export const deliveryOptionSchema = z.object({
  id: z.string().min(1).max(100), label: z.string().max(160),
  buyerCents: z.number().int().nonnegative(), postageCents: z.number().int().nonnegative(),
  days: z.number().int().positive().nullable(), tracked: z.boolean(),
  carrier: z.string().max(80).nullable(), service: z.string().max(120).nullable(),
});
export type DeliveryOption = z.infer<typeof deliveryOptionSchema>;
/** What the buyer's browser receives: the price the buyer pays, never what the postage costs the seller. */
export type BuyerDeliveryOption = Omit<DeliveryOption, "postageCents">;
export function buyerDeliveryOption(o: DeliveryOption): BuyerDeliveryOption {
  const { postageCents: _private, ...shown } = o;
  return shown;
}
export const deliverySelectionSchema = z.object({ token: z.string().min(1).max(24000), optionId: z.string().min(1).max(100) });
export type DeliverySelection = z.infer<typeof deliverySelectionSchema>;
export const deliveryQuoteSchema = z.object({
  buyerId: z.string().uuid(), sellerId: z.string().uuid(), orderIds: z.array(z.string().uuid()).min(1).max(50),
  fingerprint: z.string(), expiresAt: z.number().int(), options: z.array(deliveryOptionSchema).min(1).max(60),
  /** "orders": prices start from the shipping already on the buyer's orders (real payments). Absent: the test quote. */
  basis: z.enum(["orders"]).optional(),
});
export type DeliveryQuote = z.infer<typeof deliveryQuoteSchema>;

/** An upgrade retains the seller's base shipping contribution, never a downgrade. */
export function upgradedBuyerShippingCents(baseBuyerCents: number, basePostageCents: number, rateCents: number): number {
  for (const cents of [baseBuyerCents, basePostageCents, rateCents]) {
    if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Invalid delivery amount");
  }
  return baseBuyerCents + Math.max(0, rateCents - basePostageCents);
}
export function carrierDeliveryLabel(days: number | null): string {
  if (days === 1) return "Express · estimated 1 business day";
  if (days !== null && days <= 3) return `Expedited · estimated ${days} business days`;
  return days ? `Tracked · estimated ${days} business days` : "Tracked · carrier estimate unavailable";
}
export function verifyDeliveryChoice(quote: DeliveryQuote, input: {
  buyerId: string; sellerId: string; orderIds: string[]; fingerprint: string; nowMs: number; optionId: string;
}): DeliveryOption {
  if (quote.buyerId !== input.buyerId || quote.sellerId !== input.sellerId || quote.fingerprint !== input.fingerprint ||
      quote.orderIds.slice().sort().join(",") !== input.orderIds.slice().sort().join(",") || quote.expiresAt <= input.nowMs) {
    throw new Error("Delivery quote changed or expired. Refresh delivery choices.");
  }
  const option = quote.options.find((o) => o.id === input.optionId);
  if (!option) throw new Error("Delivery option unavailable");
  return option;
}
