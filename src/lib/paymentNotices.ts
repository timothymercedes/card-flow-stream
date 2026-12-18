// The payment notices PullBid Live acts on, and how a delayed-payment checkout notice is turned into the
// payment step that settles or fails the order. Safe for tests: no provider or database access here.

/** The nine notice types still missing from the real destination (Owner checklist A2). Each has a step in the app. */
export const MISSING_LIVE_PAYMENT_NOTICES = [
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "payment_intent.canceled",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
] as const;

import { paymentState } from "./paymentConfirmation";

type Session = { payment_status?: string | null; payment_intent?: string | { id?: string } | null };
type Intent = { id: string; livemode: boolean; status: string; last_payment_error?: { charge?: string | null } | null };
export type CheckoutNoticeStep =
  | { step: "pass" }
  | { step: "pending" }
  | { step: "mismatch" }
  | { step: "settle"; intent: Intent }
  | { step: "fail"; intent: Intent };

/**
 * A checkout notice never settles or fails an order by itself: the payment is read back from the provider and
 * its own state decides. A "delayed payment failed" notice fails the order only when the payment really did not
 * succeed, so a late or repeated notice can never undo a paid order.
 */
export async function checkoutNoticeStep(type: string, session: Session, live: boolean, readIntent: (id: string) => Promise<Intent>): Promise<CheckoutNoticeStep> {
  const success = type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded";
  const failure = type === "checkout.session.async_payment_failed";
  if (!success && !failure) return { step: "pass" };
  if (success && paymentState(session.payment_status ?? "") === "pending") return { step: "pending" };
  const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intentId) return { step: "pass" };
  const intent = await readIntent(intentId);
  if (intent.livemode !== live) return { step: "mismatch" };
  if (success) return intent.status === "succeeded" ? { step: "settle", intent } : { step: "pending" };
  return intent.status === "succeeded" || intent.status === "processing" ? { step: "pending" } : { step: "fail", intent };
}

/**
 * One key per payment outcome, used as the "already handled" mark. The provider reports one payment through
 * several notices (checkout completed and payment succeeded; delayed payment failed and payment failed); with the
 * same key the second one is recognised as a repeat, so an order is never settled, failed or announced twice.
 */
export function paymentNoticeKey(type: string, payment: { id?: string | null; last_payment_error?: { charge?: string | null } | null }): string | null {
  if (!payment.id) return null;
  if (type === "payment_intent.succeeded") return `payment:${payment.id}:succeeded`;
  // A failure is keyed by the attempt that failed. Without one (for example a failed card authentication, which
  // creates no charge) the notice keeps its own mark, so a genuine later failure is never taken for a repeat.
  if (type === "payment_intent.payment_failed") return payment.last_payment_error?.charge ? `payment:${payment.id}:failed:${payment.last_payment_error.charge}` : null;
  return null;
}
