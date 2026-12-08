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
export type Batch = { id: string; status: BatchStatus; authorizedCents: number; supportsIncrement: boolean; authorizedAtMs: number; items: { orderId: string; cents: number }[] };

/** How long a card authorization is relied on before it is settled, well inside the card networks' limit. */
export const AUTHORIZATION_SAFE_HOURS = 120;

/**
 * Whether the provider says THIS authorization can be raised. Checked on the real payment, not assumed:
 * manual capture alone is not enough.
 */
export function incrementEligible(intent: { status?: string | null; capture_method?: string | null; incremental_authorization_status?: string | null }): boolean {
  return intent.status === "requires_capture" && intent.capture_method === "manual" && intent.incremental_authorization_status === "available";
}

export type WinPlan =
  | { action: "authorize_new"; amountCents: number }
  | { action: "increment"; batchId: string; newTotalCents: number }
  | { action: "settle_then_authorize_new"; batchId: string; amountCents: number; reason: "increment_unsupported" | "authorization_aging" };

/** What to do when the buyer wins another item. Separate payments are never merged. */
export function planWin(open: Batch | null, winCents: number, nowMs: number): WinPlan {
  const amount = whole(winCents);
  if (amount <= 0) throw new Error("Nothing to authorize");
  if (!open || open.status !== "open") return { action: "authorize_new", amountCents: amount };
  if (nowMs - open.authorizedAtMs > AUTHORIZATION_SAFE_HOURS * 3_600_000) return { action: "settle_then_authorize_new", batchId: open.id, amountCents: amount, reason: "authorization_aging" };
  if (!open.supportsIncrement) return { action: "settle_then_authorize_new", batchId: open.id, amountCents: amount, reason: "increment_unsupported" };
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
