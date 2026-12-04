/**
 * Recovery for buyer refunds that Stripe first accepts and later fails (pure rules).
 * Stripe reports such a refund as "succeeded" and, minutes to days later, as "failed";
 * the money returns to the platform and the buyer has NOT been refunded.
 * Rules: never count a refund Stripe failed; never send a second refund while one is
 * succeeded or still in progress; re-send automatically only for causes that can clear
 * on their own; otherwise staff must refund another way.
 */
import { buyerRefundIdempotencyKey, type RefundEnvironment } from "@/lib/refundOrder";

/** Buyer refunds ever sent for one case, the first one included. */
export const REFUND_MAX_ATTEMPTS = 3;
/** Wait before automatic attempt 2 and 3, counted from the failed refund. */
export const REFUND_AUTO_RETRY_WAIT_MINUTES = [30, 360] as const;
/** Failure causes that can clear without the buyer doing anything. */
const AUTO_RETRY_REASONS = new Set(["insufficient_funds", "unknown"]);
/** A confirmed refund is re-read at these ages (hours), because Stripe can fail it later. */
export const REFUND_RECHECK_HOURS = [1, 6, 24, 72, 168, 336, 720] as const;

export type CaseRefund = { id: string; status: string | null; amountCents: number; created: number; failureReason: string | null };
export type RecoveryDecision =
  | { action: "none" }
  | { action: "confirmed"; refund: CaseRefund; duplicates: CaseRefund[] }
  | { action: "in_progress"; refund: CaseRefund }
  | { action: "retry"; attempt: number; failed: CaseRefund }
  | { action: "retry_later"; attempt: number; retryAtMs: number; failed: CaseRefund }
  | { action: "manual"; failed: CaseRefund; reason: string };

const dead = (s: string | null) => s === "failed" || s === "canceled";

export function decideRefundRecovery(p: { refunds: CaseRefund[]; nowMs: number; staffRetry?: boolean }): RecoveryDecision {
  const all = [...p.refunds].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  const newest = all.at(-1);
  if (!newest) return { action: "none" };
  const ok = all.filter((r) => r.status === "succeeded");
  const first = ok[0];
  if (first) return { action: "confirmed", refund: first, duplicates: ok.slice(1) };
  const open = all.filter((r) => !dead(r.status)).at(-1);
  if (open) return { action: "in_progress", refund: open };
  const attempt = all.length + 1;
  const cause = newest.failureReason ?? "unknown";
  if (attempt > REFUND_MAX_ATTEMPTS) return { action: "manual", failed: newest, reason: `Stripe failed the buyer refund ${all.length} times (${cause}); it must be refunded another way` };
  if (p.staffRetry) return { action: "retry", attempt, failed: newest };
  if (!AUTO_RETRY_REASONS.has(cause)) return { action: "manual", failed: newest, reason: `Stripe could not return the money to the buyer's card (${cause}); it must be refunded another way or re-sent by staff` };
  const wait = REFUND_AUTO_RETRY_WAIT_MINUTES[all.length - 1] ?? REFUND_AUTO_RETRY_WAIT_MINUTES[REFUND_AUTO_RETRY_WAIT_MINUTES.length - 1]!;
  const retryAtMs = newest.created * 1000 + wait * 60_000;
  return p.nowMs >= retryAtMs ? { action: "retry", attempt, failed: newest } : { action: "retry_later", attempt, retryAtMs, failed: newest };
}

/** Attempt 1 keeps the original key, so the first refund can never be sent twice by either flow. */
export function refundAttemptIdempotencyKey(env: RefundEnvironment, caseKey: string, attempt: number): string {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > REFUND_MAX_ATTEMPTS) throw new Error("Invalid refund attempt");
  const base = buyerRefundIdempotencyKey(env, caseKey);
  return attempt === 1 ? base : `${base}:retry${attempt}`;
}

/** When a case is next re-read; null means nothing is scheduled (finished watching, or waiting on staff). */
export function nextRefundCheckAt(p: { status: string; recheckCount: number; nowMs: number; retryAtMs?: number | null }): string | null {
  if (p.status === "refunded") {
    const h = REFUND_RECHECK_HOURS[p.recheckCount];
    return h == null ? null : new Date(p.nowMs + h * 3_600_000).toISOString();
  }
  if (p.status === "refund_pending") return new Date(p.nowMs + 3_600_000).toISOString();
  if (p.status === "refund_failed" && p.retryAtMs) return new Date(p.retryAtMs).toISOString();
  return null;
}

/** What the buyer really received and is still owed, from Stripe's refunds for the case. */
export function refundCaseBalances(p: { refundCents: number; reversedCents: number; refunds: CaseRefund[] }) {
  const buyerRefundedCents = p.refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amountCents, 0);
  return {
    buyerRefundedCents,
    buyerStillOwedCents: Math.max(0, p.refundCents - buyerRefundedCents),
    /** Stays with the platform while the buyer refund is outstanding; never returned to the seller. */
    sellerShareRecoveredCents: p.reversedCents,
  };
}

/** The case a signed Stripe refund notification is about; the notification's own status is never trusted. */
export function refundCaseFromEvent(event: { type?: string; data?: { object?: { metadata?: Record<string, string> | null } } }): string | null {
  if (!["refund.failed", "refund.updated", "charge.refund.updated"].includes(String(event.type))) return null;
  const key = event.data?.object?.metadata?.["refund_case"];
  return typeof key === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(key) ? key : null;
}
