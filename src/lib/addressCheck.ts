// Reading the carrier's answer about a delivery address before a member saves it.
// US saves and shipped payments require a positive carrier answer. An outage is not verification.

export type AddressInput = { street: string; city: string; state: string; zip: string; country: string };
export type SuggestedAddress = { street: string; city: string; state: string; zip: string };
export type CarrierCheck = {
  status: "verified" | "unconfirmed" | "unavailable";
  reasons: string[];
  suggestion: SuggestedAddress | null;
};

export const UNAVAILABLE: CarrierCheck = { status: "unavailable", reasons: [], suggestion: null };

export function addressCheckProblem(country: string | null | undefined, check: CarrierCheck): string | null {
  if (!carrierCheckApplies(country)) return null;
  if (check.status === "unavailable") return "Address verification is unavailable right now. Try again; no address was saved and no payment was taken.";
  if (check.status !== "verified") return "The carrier could not verify this delivery address. Check the street, apartment, city and ZIP before continuing.";
  return null;
}

/** Only United States addresses are checked; elsewhere the carrier answer is unreliable. */
export function carrierCheckApplies(country: string | null | undefined): boolean {
  return (country ?? "").trim().toUpperCase() === "US";
}

const norm = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const zip5 = (s: unknown) => String(s ?? "").trim().slice(0, 5);

export function interpretCarrierCheck(input: AddressInput, raw: unknown): CarrierCheck {
  const r = raw as { validation_results?: { is_valid?: unknown; messages?: { text?: unknown }[] }; street1?: unknown; street2?: unknown; city?: unknown; state?: unknown; zip?: unknown } | null;
  const vr = r?.validation_results;
  if (!vr || typeof vr.is_valid !== "boolean") return UNAVAILABLE;
  const reasons = (Array.isArray(vr.messages) ? vr.messages : [])
    .map((m) => String(m?.text ?? "").trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!vr.is_valid) return { status: "unconfirmed", reasons, suggestion: null };
  const street = [r?.street1, r?.street2].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
  const suggested: SuggestedAddress = {
    street, city: String(r?.city ?? "").trim(), state: String(r?.state ?? "").trim(), zip: String(r?.zip ?? "").trim(),
  };
  const complete = !!(suggested.street && suggested.city && suggested.zip);
  const differs = complete && (
    norm(suggested.street) !== norm(input.street) || norm(suggested.city) !== norm(input.city) ||
    norm(suggested.state) !== norm(input.state) || zip5(suggested.zip) !== zip5(input.zip)
  );
  return { status: "verified", reasons: [], suggestion: differs ? suggested : null };
}
