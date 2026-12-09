/**
 * Marketplace counteroffer rules (pure, client-safe). The database decides every outcome; this file only
 * checks an amount before it is sent and turns the database's answer into a sentence for the member.
 * A counteroffer keeps the response length the buyer chose (1, 2, 6, 12 or 24 hours) and must be higher
 * than the buyer's offer. When the buyer accepts it the item is held and the 30-minute payment window starts.
 */
import { OFFER_PAY_WINDOW_MINUTES } from "./acceptedOfferRelease";

/** One window for the whole negotiation, started by the seller's first counteroffer; later counteroffers never restart it. */
export const NEGOTIATION_MINUTES = 30;
/** Counteroffers the buyer may send after the seller's first counteroffer. The buyer's original offer is not one of them. */
export const BUYER_COUNTER_LIMIT = 3;

export const OFFER_LENGTH_HOURS = [1, 2, 6, 12, 24] as const;
export const COUNTER_MAX_CENTS = 100_000_000;

export type CounterCheck = { ok: true; cents: number } | { ok: false; message: string };

/** Is this a counter the seller may send for an offer of `offeredCents`? */
export function counterCheck(offeredCents: number, input: string | number): CounterCheck {
  const text = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, message: "Enter a price in dollars and cents, for example 45.00." };
  const cents = Math.round(Number(text) * 100);
  if (cents <= offeredCents) return { ok: false, message: `A counteroffer must be higher than the buyer's offer of $${(offeredCents / 100).toFixed(2)}. To take their price, accept the offer instead.` };
  if (cents > COUNTER_MAX_CENTS) return { ok: false, message: "That price is too high." };
  return { ok: true, cents };
}

/** The response length the buyer chose, which a counteroffer restarts. */
export function counterWindowHours(createdAt: string, expiresAt: string | null | undefined): number {
  const span = (Date.parse(expiresAt ?? "") - Date.parse(createdAt)) / 3_600_000;
  if (!Number.isFinite(span) || span <= 0) return 24;
  return [...OFFER_LENGTH_HOURS].sort((a, b) => Math.abs(span - a) - Math.abs(span - b) || a - b)[0] ?? 24;
}

export type CounterResult = { ok: boolean; message: string; notInstalled?: boolean };

const REFUSED: Record<string, string> = {
  sign_in: "Please sign in again.",
  not_found: "This offer was not found.",
  closed: "This offer is no longer open. Nothing was changed.",
  expired: "This offer has expired. Nothing was changed.",
  listing_closed: "This item is no longer available. Nothing was changed.",
  being_purchased: "Another buyer is paying for this item right now. Nothing was changed.",
  counter_must_be_higher: "A counteroffer must be higher than the buyer's offer.",
  not_allowed: "This offer cannot be completed. Nothing was changed.",
  counter_out_of_range: "Your new offer must be higher than your last offer and lower than the seller's price. To take the seller's price, accept it instead.",
  no_counters_left: "You have used all three counteroffers. You can accept or decline the seller's latest price.",
  bidding_started: "Bidding has started on this item, so it can only end through the auction. Nothing was changed.",
};
export const COUNTER_NOT_ON = "Counteroffers are not switched on yet. Nothing was changed.";

type StepReply = { ok?: unknown; reason?: unknown; counter_amount?: unknown } | null | undefined;

/** The seller's counter, as the database answered it. Only a reply with ok === true counts as sent. */
export function sellerCounterResult(reply: StepReply): CounterResult {
  if (reply?.ok === true) return { ok: true, message: "Counteroffer sent. You and the buyer have until the countdown ends to agree on a price." };
  return { ok: false, message: REFUSED[String(reply?.reason ?? "")] ?? "The counteroffer could not be sent. Nothing was changed." };
}

/** The buyer's answer to a counter, as the database answered it. */
export function buyerAnswerResult(reply: StepReply, agree: boolean): CounterResult {
  if (reply?.ok === true) {
    return agree
      ? { ok: true, message: `Counteroffer accepted. The item is held for you — please pay within ${OFFER_PAY_WINDOW_MINUTES} minutes.` }
      : { ok: true, message: "Counteroffer declined." };
  }
  if (reply?.reason === "amount_changed") return { ok: false, message: "The seller's price changed while you were looking. Review the new price before accepting. You were not charged." };
  return { ok: false, message: REFUSED[String(reply?.reason ?? "")] ?? "That did not go through. Nothing was changed and you were not charged." };
}

export type BuyerOfferState = "waiting_seller" | "counter" | "accepted" | "paid" | "declined" | "expired" | "cancelled";
/** What a buyer sees for one of their Marketplace offers. An open offer past its time is shown as expired. */
export function buyerOfferState(o: { status: string; expires_at?: string | null }, paid: boolean, nowMs: number): BuyerOfferState | null {
  const exp = Date.parse(o.expires_at ?? "");
  const over = Number.isFinite(exp) && exp <= nowMs;
  switch (o.status) {
    case "pending": return over ? "expired" : "waiting_seller";
    case "countered": return over ? "expired" : "counter";
    case "accepted": return paid ? "paid" : "accepted";
    case "rejected": return "declined";
    case "expired": return "expired";
    case "cancelled": return "cancelled";
    default: return null;
  }
}

export type HistoryEntry = { id: number; event: string; byRole: string; amountCents: number | null; previousCents: number | null; at: string };
const EVENT: Record<string, string> = {
  offered: "Offer sent", seller_countered: "Seller countered", buyer_countered: "Buyer countered", accepted: "Accepted", declined: "Declined",
  withdrawn: "Withdrawn", expired: "Expired", released: "Hold released — sale not completed", paid: "Paid",
};
/** Why a hold ended is kept on the offer itself (cancelled by the buyer, or expired unpaid), so the label names it when known. */
export function historyLabel(event: string, outcome?: string | null): string {
  if (event === "released" && outcome === "cancelled") return "Buyer cancelled — hold released";
  if (event === "released" && outcome === "expired") return "Not paid in time — hold released";
  return EVENT[event] ?? "Updated";
}

export type BuyerOfferRow = {
  offerId: string; listingId: string; title: string; imageUrl: string | null; state: BuyerOfferState;
  offeredCents: number; counterCents: number | null; agreedCents: number | null; listedCents: number | null;
  createdAt: string; expiresAt: string | null; payBy: string | null; windowHours: number;
};

/** The buyer's answer to a seller's counter with a new price: above their own last offer, below the seller's price. */
export function buyerCounterCheck(offeredCents: number, counterCents: number | null, input: string | number): CounterCheck {
  const text = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, message: "Enter a price in dollars and cents, for example 45.00." };
  const cents = Math.round(Number(text) * 100);
  if (cents > COUNTER_MAX_CENTS) return { ok: false, message: "That price is too high." };
  if (cents <= offeredCents) return { ok: false, message: `Your new offer must be higher than your last offer of $${(offeredCents / 100).toFixed(2)}.` };
  if (counterCents != null && cents >= counterCents) return { ok: false, message: `Your new offer must be lower than the seller's price of $${(counterCents / 100).toFixed(2)}. To take that price, accept it instead.` };
  return { ok: true, cents };
}

/** The buyer's new price, as the database answered it. */
export function buyerCounterResult(reply: StepReply): CounterResult {
  if (reply?.ok === true) return { ok: true, message: "Counteroffer sent. The seller can accept it, decline it or answer with another price before the countdown ends." };
  return { ok: false, message: REFUSED[String(reply?.reason ?? "")] ?? "Your new offer could not be sent. Nothing was changed." };
}

export type Negotiation = { started: boolean; startedAt: string | null; offeredAt: string | null; originalCents: number | null; buyerCountersUsed: number; countersLeft: number };
/** What the permanent record says about one negotiation: when the 30-minute window began, the buyer's original offer and the counteroffers the buyer has left. */
export function negotiationFacts(entries: Pick<HistoryEntry, "event" | "amountCents" | "previousCents" | "at">[]): Negotiation {
  const first = entries.find((e) => e.event === "seller_countered"), offered = entries.find((e) => e.event === "offered");
  const used = entries.filter((e) => e.event === "buyer_countered").length;
  return { started: !!first, startedAt: first?.at ?? null, offeredAt: offered?.at ?? null, originalCents: offered?.amountCents ?? first?.previousCents ?? null,
    buyerCountersUsed: used, countersLeft: Math.max(0, BUYER_COUNTER_LIMIT - used) };
}

/** Time left until a deadline, as text and as the share of the whole window still remaining (for the progress bar). */
export function timeLeft(deadline: string | null | undefined, start: string | null | undefined, nowMs: number): { leftMs: number; fraction: number; label: string } {
  const end = Date.parse(deadline ?? ""), begin = Date.parse(start ?? "");
  if (!Number.isFinite(end)) return { leftMs: 0, fraction: 0, label: "—" };
  const leftMs = Math.max(0, end - nowMs), total = Number.isFinite(begin) && end > begin ? end - begin : 0;
  const s = Math.ceil(leftMs / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const label = leftMs <= 0 ? "Time is up" : h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : m > 0 ? `${m}m ${String(sec).padStart(2, "0")}s` : `${sec}s`;
  return { leftMs, fraction: total > 0 ? Math.min(1, leftMs / total) : leftMs > 0 ? 1 : 0, label };
}

export type OfferSummary = { ready: false } | { ready: true; itemCents: number; shippingCents: number; feeCents: number; taxCents: number | null; totalCents: number };
