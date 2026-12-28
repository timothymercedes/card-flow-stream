
/**
 * Shipping address utilities.
 *
 * Reuses the existing `profiles` columns (address_line1/city/state/zip/country)
 * — no parallel "saved_addresses" table. A single source of truth keeps RLS
 * simple and matches what `get_winner_shipping` and the orders snapshot
 * (`ship_*`) already read from.
 *
 * Validation is pragmatic: enough to catch obviously broken/stale addresses
 * before the strict server-side US carrier verification at save and payment.
 */

export type ShippingAddress = {
  full_name?: string | null;
  address_line1?: string | null;
  address_city?: string | null;
  address_state?: string | null;
  address_zip?: string | null;
  address_country?: string | null;
  phone?: string | null;
};

export type AddressValidation = {
  ok: boolean;
  missing: string[];
  warnings: string[];
};

const REQUIRED: { key: keyof ShippingAddress; label: string }[] = [
  { key: "full_name", label: "Full name" },
  { key: "address_line1", label: "Street address" },
  { key: "address_city", label: "City" },
  { key: "address_zip", label: "Postal / ZIP code" },
  { key: "address_country", label: "Country" },
];

const STATE_REQUIRED_COUNTRIES = new Set(["US", "CA", "AU", "BR", "MX"]);

const PO_BOX_RE = /\b(p\.?\s*o\.?\s*box|post\s*office\s*box)\b/i;

export function validateAddress(a: ShippingAddress | null | undefined): AddressValidation {
  const missing: string[] = [];
  const warnings: string[] = [];
  if (!a) return { ok: false, missing: REQUIRED.map((r) => r.label), warnings };

  for (const r of REQUIRED) {
    const v = (a[r.key] ?? "").toString().trim();
    if (!v) missing.push(r.label);
  }

  const country = (a.address_country ?? "").toString().trim().toUpperCase();
  if (country && STATE_REQUIRED_COUNTRIES.has(country) && !(a.address_state ?? "").toString().trim()) {
    missing.push("State / Province");
  }

  if ((a.address_line1 ?? "").toString().match(PO_BOX_RE)) {
    warnings.push("PO Boxes can't accept tracked carrier shipments — use a street address.");
  }

  if (country === "US" && a.address_zip) {
    if (!/^\d{5}(-\d{4})?$/.test(a.address_zip.toString().trim())) {
      warnings.push("US ZIP code looks invalid (expected 5 or 9 digits).");
    }
  }

  if (country && country !== "US" && country.length !== 2) {
    warnings.push(`Country should be a 2-letter code (got "${country}").`);
  }

  return { ok: missing.length === 0, missing, warnings };
}

export function isValidShippingAddress(a: ShippingAddress | null | undefined): boolean {
  return validateAddress(a).ok;
}
