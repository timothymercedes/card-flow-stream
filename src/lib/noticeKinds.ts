/**
 * The notice kinds the database accepts (notifications_validate_insert). A bell notice with any other kind is refused
 * and never arrives, so every server sender passes its kind through acceptedNoticeKind before saving.
 */
export const ACCEPTED_NOTICE_KINDS = [
  "won", "sale", "order", "payment", "payment_failed", "payment_pending",
  "follow", "new_follower", "like", "comment", "mention", "reply", "dm", "message",
  "collab_invite", "collab_join", "collab_request", "collab_accepted",
  "giveaway", "giveaway_win", "tip", "shoutout", "ko_request", "ko_accepted",
  "verification", "verification_request", "seller_agreement_reaccept", "dispute", "dispute_update",
  "dispute_opened", "dispute_evidence_submitted", "dispute_status_changed", "dispute_escalated", "dispute_resolved",
  "report_filed", "report_resolved", "admin_warning_issued", "admin_note",
  "shipping", "shipped", "delivered", "listing", "listing_sold", "offer",
  "system", "announcement", "warning", "support",
  "seller_live", "order_packed", "order_ready_for_dropoff", "order_shipped", "order_delivered", "order_cancelled",
] as const;
const ACCEPTED = new Set<string>(ACCEPTED_NOTICE_KINDS);
/** The kind to save: itself when accepted, otherwise the general kind, so the notice still arrives with its own wording and link. */
const NEAREST: Record<string, string> = {
  bid: "offer", outbid: "offer",
  live_started: "seller_live", show_reminder_24h: "seller_live", show_reminder_1h: "seller_live",
  share_live: "seller_live", collab_response: "collab_accepted", shipment_overdue: "shipping", shipment_due_soon: "shipping",
};
export function acceptedNoticeKind(kind: string): string {
  if (ACCEPTED.has(kind)) return kind;
  return NEAREST[kind] ?? "system";
}
