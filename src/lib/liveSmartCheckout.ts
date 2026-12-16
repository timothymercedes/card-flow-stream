/**
 * PullBid Live Smart Checkout rules (pure, client-safe). Owner request Dec 8 2026.
 * One running card authorization per buyer per show where the card allows it; no arbitrary holds; never
 * capture more than was authorized; never "paid" before the capture is confirmed; unused holds released.
 * This module decides WHAT to do; the server does it with the payment provider and records the result.
 */
export type WinAmounts = { bidCents: number; feeCents: number; taxCents: number; estimatedShippingCents: number };
const whole = (n: number) => { const v = Math.round(n); if (!Number.isFinite(v) || v < 0) throw new Error("Invalid amount"); return v; };

/** What one win authorizes: exactly the winning amount plus its fees, tax and estimated shipping. Nothing extra. */
export function winAuthorizationCents(w: WinAmounts): number {
  return whole(w.bidCents) + whole(w.feeCents) + whole(w.taxCents) + whole(w.estimatedShippingCents);
}

export type BatchStatus = "open" | "captured" | "released" | "needs_buyer";
export type Batch = { id: string; status: BatchStatus; authorizedCents: number; supportsIncrement: boolean; authorizedAtMs: number; captureBeforeMs?: number | null; items: { orderId: string; cents: number }[] };

/**
 * A hold is settled this long before the deadline the card's own bank gave for it (read from the real payment).
 * Only when the provider gave no deadline is a short fixed window used; a fixed window is never assumed safe for every card.
 */
export const CAPTURE_SAFETY_MARGIN_HOURS = 12;
export const UNKNOWN_DEADLINE_HOURS = 48;
export function mustSettleNow(b: Pick<Batch, "authorizedAtMs" | "captureBeforeMs">, nowMs: number): boolean {
  const deadline = b.captureBeforeMs ?? b.authorizedAtMs + UNKNOWN_DEADLINE_HOURS * 3_600_000;
  return nowMs >= deadline - CAPTURE_SAFETY_MARGIN_HOURS * 3_600_000;
}

/**
 * Whether the provider says THIS authorization can be raised. Checked on the real payment, not assumed:
 * manual capture alone is not enough.
 */
export function incrementEligible(intent: { status?: string | null; capture_method?: string | null; incremental_authorization_status?: string | null }): boolean {
  return intent.status === "requires_capture" && intent.capture_method === "manual" && intent.incremental_authorization_status === "available";
}

/**
 * After the provider refused to raise a hold: a separate additional hold is placed for the new win only when the
 * provider confirms the earlier hold is still intact at exactly its recorded amount. Anything else is uncertain and
 * goes to reconciliation, so a refused raise can never turn into a second charge for the same amount.
 */
export function incrementRefusalFallback(earlier: { status?: string | null; amount_capturable?: number | null } | null | undefined, recordedCents: number): "separate_hold" | "reconcile" {
  return earlier?.status === "requires_capture" && Math.round(Number(earlier.amount_capturable ?? -1)) === whole(recordedCents) ? "separate_hold" : "reconcile";
}

export type WinPlan =
  | { action: "authorize_new"; amountCents: number; separateFrom?: string }
  | { action: "increment"; batchId: string; newTotalCents: number }
  | { action: "settle_then_authorize_new"; batchId: string; amountCents: number; reason: "authorization_aging" };

/**
 * What to do when the buyer wins another item. A card that can be raised gets one running hold. A card that cannot
 * gets its own separate hold for the new win (disclosed to the buyer); earlier holds stay untouched and everything is
 * captured at the end of the show. Only a hold near its bank deadline is settled early. Holds are never merged.
 */
export function planWin(open: Batch | null, winCents: number, nowMs: number): WinPlan {
  const amount = whole(winCents);
  if (amount <= 0) throw new Error("Nothing to authorize");
  if (!open || open.status !== "open") return { action: "authorize_new", amountCents: amount };
  if (mustSettleNow(open, nowMs)) return { action: "settle_then_authorize_new", batchId: open.id, amountCents: amount, reason: "authorization_aging" };
  if (!open.supportsIncrement) return { action: "authorize_new", amountCents: amount, separateFrom: open.id };
  return { action: "increment", batchId: open.id, newTotalCents: open.authorizedCents + amount };
}

/** Bidding stops while a required authorization has failed or a payment needs the buyer. */
export function canBid(s: { hasPaymentMethod: boolean; authorizationFailed: boolean; batchNeedsBuyer: boolean }): { ok: true } | { ok: false; reason: "add_card" | "fix_payment" } {
  if (!s.hasPaymentMethod) return { ok: false, reason: "add_card" };
  if (s.authorizationFailed || s.batchNeedsBuyer) return { ok: false, reason: "fix_payment" };
  return { ok: true };
}

export type SettlementPlan =
  | { action: "capture"; captureCents: number; releaseCents: number }
  | { action: "top_up_then_capture"; topUpCents: number; captureCents: number }
  | { action: "capture_authorized_and_ask_buyer"; captureCents: number; remainingCents: number };

/**
 * End of show: the final amount (combined shipping, exact tax) against what is authorized.
 * Lower or equal: capture the final amount, release the rest. Higher: obtain the difference first;
 * if the card cannot be raised, capture only what is authorized and ask the buyer for the rest.
 */
export function planSettlement(batch: Batch, finalCents: number): SettlementPlan {
  const final = whole(finalCents);
  if (final <= batch.authorizedCents) return { action: "capture", captureCents: final, releaseCents: batch.authorizedCents - final };
  const diff = final - batch.authorizedCents;
  return batch.supportsIncrement ? { action: "top_up_then_capture", topUpCents: diff, captureCents: final } : { action: "capture_authorized_and_ask_buyer", captureCents: batch.authorizedCents, remainingCents: diff };
}

/**
 * Recovery when the extra authorization is refused: capture no more than is authorized, mark as covered only
 * the items it fully pays for (in the order they were won), and leave the rest unpaid for the buyer to fix.
 */
export function recoverFailedTopUp(batch: Batch): { captureCents: number; coveredOrderIds: string[]; unpaidOrderIds: string[]; releaseCents: number } {
  let left = batch.authorizedCents; const covered: string[] = [], unpaid: string[] = [];
  for (const i of batch.items) { if (i.cents <= left) { covered.push(i.orderId); left -= i.cents; } else unpaid.push(i.orderId); }
  const captureCents = batch.authorizedCents - left;
  return { captureCents, coveredOrderIds: covered, unpaidOrderIds: unpaid, releaseCents: left };
}

/** An order is paid only when the provider confirms the capture itself. */
export function captureConfirmed(intent: { status?: string | null; amount_received?: number | null }, expectedCents: number): boolean {
  return intent.status === "succeeded" && Math.round(Number(intent.amount_received ?? -1)) === whole(expectedCents);
}

export function runningBalance(items: WinAmounts[]): { items: number; bidsCents: number; feesCents: number; taxCents: number; shippingCents: number; totalCents: number } {
  const sum = (k: keyof WinAmounts) => items.reduce((a, i) => a + whole(i[k]), 0);
  const bidsCents = sum("bidCents"), feesCents = sum("feeCents"), taxCents = sum("taxCents"), shippingCents = sum("estimatedShippingCents");
  return { items: items.length, bidsCents, feesCents, taxCents, shippingCents, totalCents: bidsCents + feesCents + taxCents + shippingCents };
}

/** Shown wherever a hold is released. No promise about timing: that is up to the buyer's bank. */
export const HOLD_RELEASE_NOTICE = "PullBid Live has released the unused part of your card hold. How soon it disappears from your statement depends on your bank or card issuer.";

export type ReceiptLine = { label: string; cents: number };
/** One itemized receipt for the whole show: every item, then shipping, tax and fees, adding up to the capture. */
export function showReceipt(items: { title: string; bidCents: number }[], totals: { shippingCents: number; taxCents: number; processingCents: number }, capturedCents: number): ReceiptLine[] {
  const lines: ReceiptLine[] = items.map((i) => ({ label: i.title, cents: whole(i.bidCents) }));
  if (totals.shippingCents > 0) lines.push({ label: "Shipping (combined)", cents: whole(totals.shippingCents) });
  if (totals.taxCents > 0) lines.push({ label: "Sales tax", cents: whole(totals.taxCents) });
  if (totals.processingCents > 0) lines.push({ label: "Card processing fee", cents: whole(totals.processingCents) });
  if (lines.reduce((a, l) => a + l.cents, 0) !== whole(capturedCents)) throw new Error("Receipt lines do not add up to the amount captured");
  return lines;
}

/** What the buyer agrees to before bidding in a show. The exact text is stored with their consent. */
export const SMART_CHECKOUT_CONSENT = "By bidding in this show I authorize PullBid Live to place a hold on my saved card for each item I win: the winning price, shipping, sales tax and, only where permitted for my card, a card processing fee. I see the estimated amounts before I bid. Holds are captured when the show ends and any unused part is released; how soon a released hold disappears depends on my bank. If my card cannot be raised, each win may appear as a separate hold or charge. If a hold is declined I cannot bid until I fix the payment, and a win still unpaid when the show ends is released.";

/** Final amounts for one capture: never above what each item was authorized for, fixed processing cost once per charge. */
export type AuthorizedItem = { orderId: string; itemCents: number; shippingCents: number; taxCents: number; processingCents: number; sellerProcessingCents: number };
export function finalizeBatch(items: AuthorizedItem[], final: { shippingCents: number[]; taxCents: number[]; buyerProcessingTotalCents: number; sellerProcessingTotalCents: number }) {
  const share = (total: number, caps: number[]) => {
    const capSum = caps.reduce((a, c) => a + c, 0); let left = Math.min(whole(total), capSum);
    const out = caps.map((c) => (capSum > 0 ? Math.min(c, Math.floor((left * c) / capSum)) : 0));
    left -= out.reduce((a, c) => a + c, 0);
    for (let i = 0; i < out.length && left > 0; i++) { const room = (caps[i] ?? 0) - (out[i] ?? 0); const add = Math.min(room, left); out[i] = (out[i] ?? 0) + add; left -= add; }
    return out;
  };
  const proc = share(final.buyerProcessingTotalCents, items.map((i) => i.processingCents));
  const sellerProc = share(final.sellerProcessingTotalCents, items.map((i) => i.sellerProcessingCents));
  const lines = items.map((i, n) => {
    const shippingCents = Math.min(i.shippingCents, whole(final.shippingCents[n] ?? i.shippingCents));
    const taxCents = Math.min(i.taxCents, whole(final.taxCents[n] ?? i.taxCents));
    const processingCents = proc[n] ?? 0;
    return { orderId: i.orderId, itemCents: i.itemCents, shippingCents, taxCents, processingCents, sellerProcessingCents: sellerProc[n] ?? 0, totalCents: i.itemCents + shippingCents + taxCents + processingCents };
  });
  const authorizedCents = items.reduce((a, i) => a + i.itemCents + i.shippingCents + i.taxCents + i.processingCents, 0);
  const captureCents = lines.reduce((a, l) => a + l.totalCents, 0);
  if (captureCents > authorizedCents) throw new Error("Final amount is above what was authorized");
  return { lines, captureCents, releaseCents: authorizedCents - captureCents };
}

/** Only an explicit card refusal is retryable; transport/API failures may hide a live hold. */
export function confirmedAuthorizationDecline(error: { type?: string; code?: string; raw?: { type?: string; code?: string } } | null | undefined): boolean {
  return error?.type === "StripeCardError" && ["card_declined", "insufficient_funds", "expired_card", "incorrect_cvc", "incorrect_number"].includes(error.code ?? error.raw?.code ?? "");
}
