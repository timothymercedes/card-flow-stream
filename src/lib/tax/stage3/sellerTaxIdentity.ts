// Seller tax identity (W-9 style) input rules (held: used only behind the closed TAX_STAGE3_RELEASED switch).
// The full tax ID number is passed straight to the payment provider and is never stored,
// logged or returned by this module: only its type and last four digits are kept.
export type TaxClassification =
  | "individual" | "sole_proprietor" | "single_member_llc" | "c_corporation" | "s_corporation"
  | "partnership" | "trust_estate" | "llc_c" | "llc_s" | "llc_p" | "other";
export type TinType = "ssn" | "ein" | "itin";
export type TaxIdentityInput = {
  legalName: string; businessName?: string | null; taxClassification: TaxClassification; tinType: TinType;
  /** As typed by the seller; digits with optional dashes or spaces. */
  tin: string; addressState: string; addressPostalCode: string;
  /** The seller ticked the "under penalties of perjury" certification. */
  certified: boolean;
};
export type TaxIdentityRecord = {
  legalName: string; businessName: string | null; taxClassification: TaxClassification; tinType: TinType;
  tinLast4: string; addressState: string; addressPostalCode: string;
};
export type TaxIdentityResult =
  | { ok: true; record: TaxIdentityRecord; /** For the provider call only. Never store or log. */ tinForProvider: string }
  | { ok: false; errors: string[] };

const CLASSES: readonly TaxClassification[] = ["individual", "sole_proprietor", "single_member_llc", "c_corporation", "s_corporation", "partnership", "trust_estate", "llc_c", "llc_s", "llc_p", "other"];
const ENTITY_ONLY: readonly TaxClassification[] = ["c_corporation", "s_corporation", "partnership", "trust_estate", "llc_c", "llc_s", "llc_p"];

export function validateTaxIdentity(input: TaxIdentityInput): TaxIdentityResult {
  const errors: string[] = [];
  const legalName = input.legalName.trim().replace(/\s+/g, " ");
  if (legalName.length < 2 || legalName.length > 200) errors.push("Enter the legal name exactly as it appears on tax returns.");
  if (!CLASSES.includes(input.taxClassification)) errors.push("Choose a tax classification.");
  const digits = input.tin.replace(/[\s-]/g, "");
  if (!/^\d{9}$/.test(digits)) errors.push("The tax ID number must have 9 digits.");
  else {
    if (/^(\d)\1{8}$/.test(digits) || digits === "123456789") errors.push("That tax ID number is not valid.");
    if (input.tinType === "ssn" && (/^(000|666|9)/.test(digits) || digits.slice(3, 5) === "00" || digits.slice(5) === "0000")) errors.push("That Social Security number is not valid.");
    if (input.tinType === "itin" && !/^9/.test(digits)) errors.push("An ITIN starts with 9.");
    if (input.tinType === "ein" && /^00/.test(digits)) errors.push("That EIN is not valid.");
  }
  if (!["ssn", "ein", "itin"].includes(input.tinType)) errors.push("Choose the type of tax ID number.");
  // Corporations, partnerships and trusts file under an EIN.
  if (ENTITY_ONLY.includes(input.taxClassification) && input.tinType !== "ein") errors.push("This classification needs an EIN.");
  const state = input.addressState.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) errors.push("Enter the two-letter state.");
  const zip = input.addressPostalCode.trim();
  if (!/^\d{5}(-\d{4})?$/.test(zip)) errors.push("Enter a valid ZIP code.");
  if (input.certified !== true) errors.push("The certification must be accepted.");
  if (errors.length) return { ok: false, errors };
  return {
    ok: true, tinForProvider: digits,
    record: { legalName, businessName: input.businessName?.trim() || null, taxClassification: input.taxClassification, tinType: input.tinType, tinLast4: digits.slice(-4), addressState: state, addressPostalCode: zip },
  };
}
