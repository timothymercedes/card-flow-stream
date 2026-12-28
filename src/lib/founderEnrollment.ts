// Founder enrollment rules shared by screens and tests. Pure: nothing here reads or writes data. The database decides every
// real result (release-candidates/founder-enrollment); these helpers only label and summarize what it returned.
export type FounderClassification = "founder" | "legendary";
export type ApplicationStatus = "pending" | "waitlisted" | "invited" | "approved" | "rejected" | "withdrawn" | "declined";

export const PUBLIC_ORIGIN = "https://pullbidlive.com";
export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  pending: "Waiting for the Owner's decision", waitlisted: "On the waitlist", invited: "Invited", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn", declined: "Invitation declined",
};
export const CLASSIFICATION_LABEL: Record<FounderClassification, string> = { founder: "Founder", legendary: "Legendary Founder" };

/** What a member is told when an enrollment step is refused. Unknown reasons get a neutral sentence, never a raw error. */
export const ENROLL_REASONS: Record<string, string> = {
  closed: "Founder applications are closed right now.", already_founder: "You are already a Founder.", already_applied: "You already have an application waiting for a decision.",
  invited: "You have an invitation waiting. Accept it instead of applying.", no_account: "Your account could not be found.", not_verified: "Confirm your email address first.",
  not_in_good_standing: "Your account cannot apply right now.", recently_rejected: "You can apply again 30 days after the last decision.", duplicate_person: "A Founder place is already held by this person.",
  agreement_required: "Accept the current Founder Program agreement to continue.", full: "The Founder Program has reached its enrollment limit.", owner: "The Owner manages the program and does not apply to it.",
  no_invitation: "There is no invitation for this account.", invitation_expired: "This invitation is no longer valid. Ask for a new one.", none: "There is no open application to withdraw.",
  reason_required: "Write a reason of at least 5 characters.", not_found: "That application could not be found.", already_decided: "That application was already decided.",
  has_application: "This member already has an open application or invitation. Decide that one instead.", not_founder: "That member is not a Founder.", not_suspended: "This Founder is not suspended.", not_removed: "This Founder was not removed.",
};
export const enrollMessage = (reason: string | null | undefined) => ENROLL_REASONS[reason ?? ""] ?? "That could not be completed.";

/** The permanent referral link: built from the code, never from the username, so a rename does not break it. */
export function founderReferralLink(code: string): string {
  return `${PUBLIC_ORIGIN}/?ref=${encodeURIComponent(code.trim().toUpperCase())}`;
}

export type FounderStanding = { status: string; ownerSuspended: boolean; removed: boolean };
/** One bucket per founder for the Owner's totals: removed, then suspended (by the Owner or under review), then active or inactive. */
export function founderBucket(f: FounderStanding): "active" | "inactive" | "suspended" | "removed" {
  if (f.removed) return "removed";
  if (f.ownerSuspended || f.status === "fraud_hold") return "suspended";
  return f.status === "active" || f.status === "grace" ? "active" : "inactive";
}
export function founderTotals(rows: FounderStanding[]) {
  const t = { total: rows.length, active: 0, inactive: 0, suspended: 0, removed: 0 };
  for (const r of rows) t[founderBucket(r)] += 1;
  return t;
}

/** Places left under the Owner's enrollment limit; null means unlimited. Removed founders free their place; numbers are never reused. */
export function placesLeft(limit: number | null, enrolled: number): number | null {
  return limit === null ? null : Math.max(0, Math.floor(limit) - Math.max(0, Math.floor(enrolled)));
}

/** Monthly planning budget against what founders earned this month. The budget is a planning figure: it never blocks or changes an earning. */
export function budgetPosition(budgetCents: number | null, earnedCents: number) {
  const spent = Math.max(0, Math.floor(earnedCents));
  return budgetCents === null ? { budgetCents: null, spentCents: spent, remainingCents: null, over: false } : { budgetCents, spentCents: spent, remainingCents: budgetCents - spent, over: spent > budgetCents };
}

/** A founder's monthly limit: their own when the Owner set one, otherwise the program's. */
export const effectiveCapCents = (ownCents: number | null | undefined, programCents: number) => (ownCents === null || ownCents === undefined ? programCents : ownCents);

/** An application or accepted invitation must carry the current published agreement, even before money opens. */
export function founderAgreementMatches(currentVersion: number | null, acceptedVersion: number | null): boolean {
  return currentVersion !== null && Number.isInteger(currentVersion) && currentVersion > 0 && acceptedVersion === currentVersion;
}
