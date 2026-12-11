// Dispute case rules for staff (pure, client-safe). The dispute workflow in the database still decides response
// periods, evidence deadlines, appeals and the Owner's final authority; this only stops a staff member from acting
// on a case they are part of, from deciding a closed case again, and from deciding without a written reason.
export type DisputeCase = { id: string; reporter_id?: string | null; reported_user_id?: string | null; buyer_id?: string | null; seller_id?: string | null; lifecycle_status: string; closed_at?: string | null };
export const DISPUTE_REASON_REQUIRED = ["escalated", "resolved_refund", "resolved_rebook", "resolved_partial", "rejected", "closed"] as const;
export const MIN_DISPUTE_REASON = 10;
export const disputeNumber = (id: string) => `D-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
export const appealNumber = (id: string) => `A-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
export const DISPUTE_STAGE_LABEL: Record<string, string> = { opened: "New", evidence_pending: "Waiting for response", under_review: "Under review", escalated: "Escalated", resolved_refund: "Resolved · refund", resolved_rebook: "Resolved · replacement order", resolved_partial: "Resolved · partial refund", rejected: "Resolved · claim rejected", closed: "Closed" };
export const disputeParties = (d: DisputeCase) => [d.reporter_id, d.reported_user_id, d.buyer_id, d.seller_id].filter((id): id is string => !!id);

export function disputeActionProblem(actorId: string, dispute: DisputeCase, next: string, notes?: string | null): string | null {
  if (disputeParties(dispute).includes(actorId)) return "You are part of this dispute, so another staff member must handle it.";
  if (dispute.lifecycle_status === "closed" || dispute.closed_at) return "This dispute is closed. It can only change through the reopening and appeal steps.";
  if (next === dispute.lifecycle_status) return "The dispute is already in that state.";
  if ((DISPUTE_REASON_REQUIRED as readonly string[]).includes(next) && (notes ?? "").trim().length < MIN_DISPUTE_REASON) return `Write the reason (at least ${MIN_DISPUTE_REASON} characters).`;
  return null;
}
