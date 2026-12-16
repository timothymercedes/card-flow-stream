// Turns Stripe's requirement codes into plain words for the seller. Codes are matched by their start, so a new
// code from Stripe falls under "Other information Stripe asks for" instead of showing a raw code.
const GROUPS: readonly [RegExp, string][] = [
  [/^external_account/, "A bank account for payouts"],
  [/verification\.(document|additional_document)|\.verification\.proof/, "A photo of your ID document"],
  [/(id_number|ssn_last_4)/, "Your Social Security number (or its last four digits)"],
  [/\.dob\./, "Your date of birth"],
  [/^(individual|representative|person_[^.]*)\.(first_name|last_name)/, "Your legal name"],
  [/^(individual|representative|person_[^.]*)\.address/, "Your home address"],
  [/^(individual|representative|person_[^.]*)\.(email|phone)/, "Your email or phone number"],
  [/^business_profile\./, "What you sell (business details)"],
  [/^business_type/, "Whether you sell as an individual or a company"],
  [/^company\./, "Company details"],
  [/^(owners|directors|executives|representative|relationship)/, "Company owners and representative"],
  [/^tos_acceptance/, "Accepting Stripe's terms"],
];
export function sellerRequirementLabels(codes: readonly (string | null | undefined)[] | null | undefined): string[] {
  const out: string[] = [];
  for (const code of codes ?? []) {
    if (!code) continue;
    const label = GROUPS.find(([re]) => re.test(code))?.[1] ?? "Other information Stripe asks for";
    if (!out.includes(label)) out.push(label);
  }
  return out;
}
/** One sentence on where the application stands, from what Stripe has actually enabled. */
export function sellerProgressText(s: { details_submitted?: boolean; charges_enabled?: boolean; payouts_enabled?: boolean; transfers_active?: boolean | undefined; environment?: string; outstanding?: readonly string[] }): string {
  if (!s.details_submitted) return "Not finished: the Stripe form has not been submitted yet.";
  if (s.outstanding?.length) return "Stripe needs more information before it can finish.";
  const ready = s.charges_enabled && s.payouts_enabled && (s.environment === "test" ? s.transfers_active === true : true);
  return ready ? "Complete: Stripe has enabled payments and payouts." : "Submitted: Stripe is reviewing your information.";
}
