// Seller return addresses: the FROM / return address printed on every seller-generated label.
// Pure rules shared by the server and the picker; no network or database access here.

export type ReturnAddress = {
  /** Saved address id, or null for the single address kept on the member's profile. */
  id: string | null;
  source: "saved" | "profile";
  label: string;
  name: string; street1: string; street2?: string | null; city: string; state: string; zip: string; country: string;
  phone?: string | null;
  isDefault: boolean;
  validated: boolean;
};
export type SavedReturnAddressRow = { id: string; label: string; name: string; street1: string; street2: string | null; city: string; state: string; zip: string; country: string; phone: string | null; is_default: boolean; validated_at: string | null; archived_at?: string | null };
export type ProfileAddressRow = { full_name?: string | null; address_line1?: string | null; address_city?: string | null; address_state?: string | null; address_zip?: string | null; address_country?: string | null; phone?: string | null };

export const NO_RETURN_ADDRESS = "Add a return address before generating a label.";
export const RETURN_ADDRESS_GONE = "That return address is no longer available. Pick another one.";

const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Why an address cannot be printed on a label, or null when it is complete. */
export function returnAddressProblem(a: { name?: string | null; street1?: string | null; city?: string | null; state?: string | null; zip?: string | null; country?: string | null } | null | undefined): string | null {
  if (!a) return NO_RETURN_ADDRESS;
  if (!clean(a.name)) return "Enter the name for this return address.";
  if (!clean(a.street1)) return "Enter the street address.";
  if (!clean(a.city)) return "Enter the city.";
  if (!clean(a.state)) return "Enter the state.";
  if (!clean(a.zip)) return "Enter the ZIP code.";
  const country = clean(a.country || "US").toUpperCase();
  if (country.length !== 2) return "Enter a two-letter country code.";
  if (country === "US" && !/^\d{5}(-\d{4})?$/.test(clean(a.zip))) return "Enter a valid ZIP code.";
  return null;
}

export function savedToReturnAddress(r: SavedReturnAddressRow): ReturnAddress {
  return { id: r.id, source: "saved", label: r.label, name: r.name, street1: r.street1, street2: r.street2, city: r.city, state: r.state, zip: r.zip, country: (r.country || "US").toUpperCase(), phone: r.phone, isDefault: r.is_default, validated: !!r.validated_at };
}

/** The single profile address as a return address, or null when it is incomplete. Never a company address. */
export function profileToReturnAddress(p: ProfileAddressRow | null | undefined): ReturnAddress | null {
  if (!p) return null;
  const a: ReturnAddress = { id: null, source: "profile", label: "Profile address", name: clean(p.full_name) || "Seller", street1: clean(p.address_line1), city: clean(p.address_city), state: clean(p.address_state), zip: clean(p.address_zip), country: clean(p.address_country || "US").toUpperCase() || "US", phone: p.phone ?? null, isDefault: true, validated: false };
  return returnAddressProblem(a) ? null : a;
}

/**
 * Which address a label uses: the one the seller picked, else their default saved address, else their only saved
 * address, else their profile address. A picked address that no longer exists is an error, never a silent swap.
 */
export function pickReturnAddress(saved: readonly SavedReturnAddressRow[], profile: ProfileAddressRow | null | undefined, selectedId?: string | null): { address: ReturnAddress | null; problem: string | null } {
  const live = saved.filter((r) => !r.archived_at);
  if (selectedId) {
    const hit = live.find((r) => r.id === selectedId);
    if (!hit) return { address: null, problem: RETURN_ADDRESS_GONE };
    const address = savedToReturnAddress(hit);
    return { address, problem: returnAddressProblem(address) };
  }
  const chosen = live.find((r) => r.is_default) ?? (live.length === 1 ? live[0] : undefined);
  const address = chosen ? savedToReturnAddress(chosen) : live.length ? null : profileToReturnAddress(profile);
  if (!address) return { address: null, problem: live.length ? "Choose which return address to use for this label." : NO_RETURN_ADDRESS };
  return { address, problem: returnAddressProblem(address) };
}

/** What is kept forever on the shipment record: postal lines only, no phone or email. */
export function addressSnapshot(a: { name?: unknown; company?: unknown; street1?: unknown; street2?: unknown; city?: unknown; state?: unknown; zip?: unknown; country?: unknown } | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["name", "street1", "street2", "city", "state", "zip", "country"] as const) { const v = clean(a?.[k]); if (v) out[k] = v; }
  return out;
}

export function oneLine(a: { name?: string | null; street1?: string | null; street2?: string | null; city?: string | null; state?: string | null; zip?: string | null }): string {
  return [a.name, a.street1, a.street2, [a.city, a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
