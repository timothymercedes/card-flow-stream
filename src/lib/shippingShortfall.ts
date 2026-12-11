/** A seller's own shipping cost differences, as the database reports them. Client-safe. */
export type ShippingShortfallRow = {
  orderId: string; shortfallCents: number; yourShareCents: number; underReviewCents: number; settledCents: number;
  buyerShippingCents: number; labelChargeCents: number; origin: string; state: string; reasonCode: string | null;
  explanation: string | null; canDispute: boolean; openedAt: string;
};
export type ShippingShortfallView = { installed: boolean; rows: ShippingShortfallRow[] };

/** What the seller still owes for one difference: only their confirmed share, less what was settled. Amounts under review or disputed are never owed. */
export function shortfallOwedCents(row: Pick<ShippingShortfallRow, "yourShareCents" | "settledCents">): number {
  return Math.max(0, row.yourShareCents - row.settledCents);
}

export function shortfallStatus(row: Pick<ShippingShortfallRow, "state" | "yourShareCents" | "settledCents">): string {
  if (row.state === "cleared") return "Cleared";
  if (row.state === "disputed") return "Disputed — nothing is charged during review";
  if (row.state === "under_review") return "Under review — nothing is charged";
  if (shortfallOwedCents(row) === 0 && row.settledCents > 0) return "Settled";
  return row.state === "decided" ? "Reviewed — your share" : "Your responsibility";
}

export const SHORTFALL_ORIGIN: Record<string, string> = {
  label_purchase: "Label cost more than the buyer paid", carrier_adjustment: "Carrier changed the charge after shipping",
  order_refund: "Shipping refunded to the buyer", cancelled_order: "Order cancelled after the label was bought",
};
