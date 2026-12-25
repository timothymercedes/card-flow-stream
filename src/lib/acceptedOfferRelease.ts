/**
 * Pure rules for giving up an accepted Marketplace offer: the buyer cancelling it, or the
 * 3-hour payment window running out. Nothing here talks to the database or to Stripe.
 */
export const OFFER_PAY_WINDOW_HOURS = 3;
export const OFFER_PAY_WINDOW_MINUTES = OFFER_PAY_WINDOW_HOURS * 60;
export type ReleaseReason = "buyer_cancelled" | "expired";
/** The buyer is reminded once when this many minutes of the payment window are left. */
export const OFFER_REMINDER_MINUTES = 5;

/** True while an unpaid accepted offer is inside its last five minutes (never before, never after the window). */
export function offerReminderDue(acceptedAtMs: number, nowMs: number): boolean {
  if (!Number.isFinite(acceptedAtMs)) return false;
  const left = acceptedAtMs + OFFER_PAY_WINDOW_MINUTES * 60_000 - nowMs;
  return left > 0 && left <= OFFER_REMINDER_MINUTES * 60_000;
}

/** Where the reminder opens: the buyer's own offer row on My Offers. Also the key that stops a second reminder. */
export const offerReminderLink = (offerId: string) => `/offers#my-offer-${offerId}`;

/** The moment the payment window was switched on (server setting), or null when it is off or unreadable. */
export function parseExpiryStart(setting: string | null | undefined): number | null {
  const raw = (setting ?? "").trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * When an accepted offer must be paid by. Null means no deadline applies: the window is switched off,
 * or the offer was accepted before it was switched on (older offers are never expired automatically).
 */
export function offerPayDeadline(acceptedAt: string | null | undefined, expiryStartSetting: string | null | undefined): Date | null {
  const start = parseExpiryStart(expiryStartSetting);
  const accepted = acceptedAt ? Date.parse(acceptedAt) : NaN;
  if (start === null || !Number.isFinite(accepted) || accepted < start) return null;
  return new Date(accepted + OFFER_PAY_WINDOW_MINUTES * 60_000);
}

export function offerPastDeadline(acceptedAt: string | null | undefined, expiryStartSetting: string | null | undefined, nowMs: number): boolean {
  const deadline = offerPayDeadline(acceptedAt, expiryStartSetting);
  return deadline !== null && nowMs >= deadline.getTime();
}

export type CheckoutSessionLike = { id: string; status?: string | null; payment_status?: string | null; metadata?: Record<string, string> | null };

/** The payment pages that were opened for any of these orders. */
export function sessionsForOrders<T extends CheckoutSessionLike>(sessions: T[], orderIds: string[]): T[] {
  const wanted = new Set(orderIds);
  return sessions.filter((s) => String(s.metadata?.["order_ids"] ?? "").split(",").some((id) => wanted.has(id.trim())));
}

/**
 * What to do with those payment pages before an offer is released.
 * A finished page blocks the release (the money has moved, or is on its way); an open one must be closed first.
 */
export function checkoutVerdict(sessions: CheckoutSessionLike[]): { block: "paid" | "processing" | null; toExpire: string[] } {
  let block: "paid" | "processing" | null = null;
  const toExpire: string[] = [];
  for (const s of sessions) {
    if (s.status === "complete") {
      if (s.payment_status === "unpaid") { if (block === null) block = "processing"; }
      else block = "paid";
    } else if (s.status === "open") toExpire.push(s.id);
  }
  return { block, toExpire };
}

/** A payment that has been taken, is being taken, or is waiting to be captured can no longer be cancelled here. */
export function intentBlocksRelease(status: string | null | undefined): "paid" | "processing" | null {
  if (status === "succeeded" || status === "requires_capture") return "paid";
  if (status === "processing") return "processing";
  return null;
}

export type ReleaseFailure = "not_found" | "not_yours" | "not_accepted" | "not_reserved" | "already_paid" | "payment_started" | "payment_processing" | "not_due" | "not_enabled" | "error";

const MESSAGES: Record<ReleaseFailure, string> = {
  not_found: "This offer could not be found.",
  not_yours: "Only the buyer can cancel this offer.",
  not_accepted: "This offer is no longer waiting for payment.",
  not_reserved: "This item is no longer held for this offer.",
  already_paid: "This offer has already been paid, so it cannot be cancelled here. Open your orders for help.",
  payment_started: "A payment for this offer is in progress. Close the payment page and try again in a moment.",
  payment_processing: "Your payment for this offer is being processed, so it cannot be cancelled right now.",
  not_due: "This offer's payment time has not run out yet.",
  not_enabled: "Cancelling an accepted offer is not switched on yet. Nothing was changed.",
  error: "The offer could not be cancelled. Nothing was changed; please try again.",
};
export const releaseFailureMessage = (code: ReleaseFailure) => MESSAGES[code];

/** Turns the database function's answer into one of the reasons above. */
export function releaseFailureFromDb(reason: unknown): ReleaseFailure {
  const known: ReleaseFailure[] = ["not_found", "not_accepted", "not_reserved", "already_paid", "payment_started", "not_due"];
  return known.includes(reason as ReleaseFailure) ? (reason as ReleaseFailure) : "error";
}
