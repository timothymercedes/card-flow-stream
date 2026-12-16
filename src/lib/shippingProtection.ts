// Buyer & Seller Protection rules for one physical package (pure, client-safe).
export const PROTECTION_THRESHOLD_CENTS = 10_000; // $100

export type PackageProtection = { insureCents: number; signature: boolean; required: boolean };

/** Packages worth $100+ must be insured for their value and default to signature
 *  confirmation; the buyer may skip the signature only when the seller allows it. */
export function packageProtection(valueCents: number, opts: { buyerWaivedSignature?: boolean; sellerAllowsWaiver?: boolean } = {}): PackageProtection {
  const v = Math.max(0, Math.round(valueCents || 0));
  if (v < PROTECTION_THRESHOLD_CENTS) return { insureCents: 0, signature: false, required: false };
  const waived = !!opts.buyerWaivedSignature && !!opts.sellerAllowsWaiver;
  return { insureCents: v, signature: !waived, required: true };
}

/** Shippo shipment "extra" block for these protections, or undefined when none apply. */
export function shippoExtra(p: PackageProtection, content: string): Record<string, unknown> | undefined {
  if (!p.required) return undefined;
  const extra: Record<string, unknown> = {
    insurance: { amount: (p.insureCents / 100).toFixed(2), currency: "USD", content: content.slice(0, 100) || "Collectible" },
  };
  if (p.signature) extra["signature_confirmation"] = "STANDARD";
  return extra;
}

/** Shippo transactions may embed the rate or return only its ID. In the latter
 * case, retain the already validated quote so carrier/service/cost never disappear. */
export function transactionRateDetails<T>(transactionRate: unknown, quotedRate: T): T {
  return transactionRate && typeof transactionRate === "object" ? transactionRate as T : quotedRate;
}

/** Carrier label refunds are only allowed before the first carrier scan. */
export function labelRefundable(o: { label_transaction_id?: string | null; shipping_status?: string | null; first_scan_at?: string | null; label_refund_status?: string | null }): boolean {
  return !!o.label_transaction_id && o.shipping_status === "label_created" && !o.first_scan_at
    && !["QUEUED", "PENDING", "SUCCESS"].includes(String(o.label_refund_status || "").toUpperCase());
}
