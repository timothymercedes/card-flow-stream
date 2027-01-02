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

/** The carrier's name as it is saved on an order. */
export const CARRIER_NAME: Record<CarrierToken, string> = { usps: "USPS", ups: "UPS", fedex: "FedEx", dhl_express: "DHL Express" };

const mod10 = (digits: string) => {
  // GS1 check digit: from the right, every other digit counts three times.
  let sum = 0;
  for (let i = digits.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(digits[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
};
function upsValid(s: string): boolean {
  if (!/^1Z[0-9A-Z]{15}\d$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) { const ch = s.charCodeAt(i + 2); const v = ch >= 65 ? (ch - 63) % 10 : ch - 48; sum += i % 2 === 0 ? v : v * 2; }
  return (10 - (sum % 10)) % 10 === Number(s[17]);
}
function uspsValid(s: string): boolean {
  if (/^[A-Z]{2}\d{9}US$/.test(s)) {
    const d = s.slice(2, 11); const w = [8, 6, 4, 2, 3, 5, 9, 7];
    const sum = w.reduce((a, x, i) => a + x * Number(d[i]), 0);
    const c = 11 - (sum % 11);
    return (c === 10 ? 0 : c === 11 ? 5 : c) === Number(d[8]);
  }
  if (!/^\d+$/.test(s)) return false;
  const bodies = [s, ...(s.startsWith("420") ? [s.slice(8), s.slice(12)] : [])];
  return bodies.some((b) => /^9[1-5]\d+$/.test(b) && [20, 22, 26].includes(b.length) && mod10(b));
}

/**
 * The carrier a tracking number certainly belongs to: only numbers whose own layout and check digit name one carrier
 * (UPS "1Z" numbers and USPS numbers). All-digit numbers that several carriers use return null: nobody guesses.
 */
export function validatedCarrierFromTracking(raw: string | null | undefined): CarrierToken | null {
  const s = (raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  const found: CarrierToken[] = [];
  if (upsValid(s)) found.push("ups");
  if (uspsValid(s)) found.push("usps");
  return found.length === 1 ? found[0]! : null;
}

export type ManualCarrier = { ok: true; carrier: string; source: "seller_selected" | "tracking_number_format" } | { ok: false; message: string };
export const CARRIER_NEEDED_MESSAGE = "We couldn't tell which carrier this tracking number belongs to. Choose the carrier from the list, then tap Mark as Shipped again.";

/** The carrier saved with a hand-typed tracking number: the seller's own choice, or the one the number itself names. Never a blank. */
export function resolveManualCarrier(tracking: string | null | undefined, chosen: string | null | undefined): ManualCarrier {
  const pick = (chosen ?? "").trim();
  if (pick) return MANUAL_CARRIER_OPTIONS.some((c) => c.value === pick) ? { ok: true, carrier: pick, source: "seller_selected" } : { ok: false, message: "Choose a carrier from the list." };
  const found = validatedCarrierFromTracking(tracking);
  return found ? { ok: true, carrier: CARRIER_NAME[found], source: "tracking_number_format" } : { ok: false, message: CARRIER_NEEDED_MESSAGE };
}
