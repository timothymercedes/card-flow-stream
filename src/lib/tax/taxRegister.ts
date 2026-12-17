/**
 * State tax register rules shared by checkout and the Owner Tax Center (pure, client-safe).
 * The register itself lives in the database (tax_state_register); the payment decision is made there by
 * tax_checkout_decision so one rule serves every payment path. This file only prepares its inputs and names things.
 */
export const TAX_REGISTER_STATUSES = ["registered", "registration_required", "no_obligation", "no_sales_tax", "unknown"] as const;
export type TaxRegisterStatus = (typeof TAX_REGISTER_STATUSES)[number];
export const TAX_REGISTER_STATUS_LABEL: Record<TaxRegisterStatus, string> = {
  registered: "Registered — collecting", registration_required: "Registration required — sales blocked",
  no_obligation: "No current obligation — selling without tax", no_sales_tax: "No sales tax", unknown: "Not reviewed — sales blocked",
};
export const TAX_NEXUS_ALERT_LABEL: Record<string, string> = { none: "", approaching: "Approaching threshold", reached: "Threshold reached", threshold_not_set: "Threshold not set" };

/** Stripe's reasons for a $0 line that mean "nothing is collected in this place", as opposed to "this item is exempt here". */
const NOT_COLLECTED_THERE = new Set(["not_collecting", "not_subject_to_tax", "not_supported"]);

/**
 * Whether Stripe Tax is collecting at this address: any tax amount, or a $0 answer explained by the item itself
 * (an exemption or zero rate in a place where PullBid Live is registered). An unexplained $0 is never "collecting".
 */
export function providerCollecting(taxCents: number, zeroReasons: readonly string[]): boolean {
  if (taxCents > 0) return true;
  return zeroReasons.length > 0 && zeroReasons.some((r) => !NOT_COLLECTED_THERE.has(r));
}

export type TaxRegisterDecision = { action: "collect" | "allow_no_tax" | "block"; reason: string };

/** Reads the database's answer strictly: anything that is not a clear collect or allow is a block. */
export function readRegisterDecision(raw: unknown): TaxRegisterDecision {
  const o = (raw && typeof raw === "object" ? raw : {}) as { action?: unknown; reason?: unknown };
  const reason = typeof o.reason === "string" && o.reason ? o.reason : "calculation_failed";
  return o.action === "collect" || o.action === "allow_no_tax" ? { action: o.action, reason } : { action: "block", reason: o.action === "block" ? reason : "calculation_failed" };
}
