/**
 * Client-safe helpers that route dispute actions through the V7 workflow
 * functions instead of direct table writes. The database re-checks every
 * rule (caller identity, staff role, appeal rights, closure gates).
 */

export const INITIAL_DECISION_OUTCOMES = [
  "buyer_favored",
  "seller_favored",
  "split",
  "dismissed",
  "no_fault_refund",
] as const;
export type InitialDecisionOutcome = (typeof INITIAL_DECISION_OUTCOMES)[number];

// Participant reads intentionally exclude reconciliation notes, staff workflow
// metadata, payment reconciliation data, and every internal-notes table.
export const PARTICIPANT_DISPUTE_LIST_PROJECTION = [
  "id",
  "reason",
  "status",
  "description",
  "resolution_note",
  "created_at",
].join(",");

export const PARTICIPANT_DISPUTE_THREAD_PROJECTION = [
  "status",
  "messages",
  "evidence_urls",
  "reporter_id",
  "reported_user_id",
  "buyer_id",
  "seller_id",
].join(",");

export type DisputeLifecycle =
  | "opened"
  | "evidence_pending"
  | "under_review"
  | "escalated"
  | "resolved_refund"
  | "resolved_rebook"
  | "resolved_partial"
  | "rejected"
  | "closed";

export type LifecyclePlan =
  | { kind: "stage"; stage: Exclude<DisputeLifecycle, "opened" | "closed"> }
  | { kind: "decision"; outcome: InitialDecisionOutcome; stage: "resolved_refund" | "resolved_rebook" | "resolved_partial" | "rejected" }
  | { kind: "close" }
  | { kind: "unsupported"; reason: string };

/** Maps a requested lifecycle to the V7 workflow step that may produce it. */
export function planLifecycleTransition(to: DisputeLifecycle, decisionRecorded: boolean): LifecyclePlan {
  switch (to) {
    case "opened":
      return { kind: "unsupported", reason: "A dispute cannot be moved back to opened." };
    case "evidence_pending":
    case "under_review":
    case "escalated":
      return { kind: "stage", stage: to };
    case "closed":
      return { kind: "close" };
    default: {
      const outcome: InitialDecisionOutcome =
        to === "resolved_partial" ? "split" : to === "rejected" ? "seller_favored" : "buyer_favored";
      if (decisionRecorded) return { kind: "stage", stage: to };
      return { kind: "decision", outcome, stage: to };
    }
  }
}

/** Statuses after which parties can no longer post or attach evidence. */
export function isDisputeClosedForParties(status: string | null | undefined): boolean {
  return ["closed", "dismissed", "resolved", "rejected"].includes(String(status ?? ""));
}

/** Evidence objects must live at <caller id>/<dispute id>/<safe file name>. */
export function buildEvidencePath(userId: string, disputeId: string, fileName: string, now = Date.now()): string {
  const safe = fileName.replace(/[^a-zA-Z0-9.]/g, "_").replace(/\.{2,}/g, "_").slice(-120) || "evidence";
  return `${userId}/${disputeId}/${now}-${safe}`;
}

/** True when the database does not have the V7 workflow function yet (pre-migration). */
export function isMissingRpc(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || /could not find the function/i.test(error.message ?? "");
}
