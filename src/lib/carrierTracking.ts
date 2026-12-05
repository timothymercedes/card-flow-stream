// Which carrier a seller-entered tracking number belongs to, in the form Shippo's tracking service expects.
export type CarrierToken = "usps" | "ups" | "fedex" | "dhl_express";

/** Carriers sellers can pick when typing a tracking number by hand ("" = work it out from the number). */
export const MANUAL_CARRIER_OPTIONS = [
  { value: "", label: "Carrier: detect" },
  { value: "USPS", label: "USPS" },
  { value: "UPS", label: "UPS" },
  { value: "FedEx", label: "FedEx" },
  { value: "DHL Express", label: "DHL Express" },
  { value: "Other", label: "Other carrier" },
] as const;

/** Best guess from the number's format; null when it could belong to several carriers or none. */
export function detectCarrierFromTracking(raw: string | null | undefined): CarrierToken | null {
  const s = (raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  if (!s) return null;
  if (/^1Z[0-9A-Z]{16}$/.test(s)) return "ups";
  if (/^9[1-5]\d{18,24}$/.test(s) || /^420\d{5}9[1-5]\d{18,24}$/.test(s) || /^[A-Z]{2}\d{9}US$/.test(s)) return "usps";
  if (/^\d{12}$/.test(s) || /^\d{15}$/.test(s)) return "fedex";
  if (/^\d{10}$/.test(s)) return "dhl_express";
  return null;
}

/** A named carrier wins; with no carrier named, fall back to the number's format. "Other" carriers can't be followed. */
export function carrierToken(carrier: string | null | undefined, tracking?: string | null): CarrierToken | null {
  const c = (carrier ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!c) return detectCarrierFromTracking(tracking);
  if (c.includes("usps") || c.includes("postal")) return "usps";
  if (c.includes("ups")) return "ups";
  if (c.includes("fedex")) return "fedex";
  if (c.includes("dhl")) return "dhl_express";
  return null;
}
