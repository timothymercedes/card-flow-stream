// Shipping Reserve: pure, client-safe accounting over the Owner's shipping records.
// Mirrors release-candidates/shipping-reserve/schema.sql. No figure is stored here: every number is worked out from
// order lines the database returns, so collections, surplus, recoveries and corrections are each counted once.

export type ReserveEntry = {
  orderId: string; environment: "production" | "test"; division: string; sellerId: string; labelCount: number; carriers: string | null; firstLabelAt: string;
  collectedCents: number; labelCostCents: number; purchaseCents: number; adjustmentsCents: number; labelRefundsCents: number;
  shipped: boolean; closed: boolean; onHold: boolean; earnedCents: number; pendingCents: number; unrecognisedCents: number;
  shortfallCents: number; platformExpenseCents: number; sellerShortfallCents: number; reviewCents: number; recoveredCents: number; outstandingCents: number;
  heldCents: number; returnedCents: number; holdReleasedCents: number; caseState: string | null; caseOrigin: string | null; reasonCode: string | null;
  orderNumber: string | null; title: string | null; tracking: string | null; sellerName: string | null;
};
export type ReservePosition = {
  earnedCents: number; expectedCents: number; onHoldCents: number; outstandingCents: number; withdrawalsPendingCents: number; withdrawalsCompletedCents: number;
  platformAvailableCents: number; sellerHoldsCents: number; sellerCreditsCents: number; netCents: number; availableCents: number; withdrawalsEnabled: boolean;
};
export type ReserveLabel = { transactionId: string; orderId: string; environment: string; carrier: string | null; service: string | null; costCents: number; adjustmentCents: number; refundedCents: number; refundStatus: string; createdAt: string };
export type ReserveAudit = { at: string; source: "Label" | "Shortfall case" | "Seller recovery" | "Withdrawal" | "Setting"; kind: string; orderId: string | null; amountCents: number | null; reference: string; actorId: string | null; notes: string | null };
export type ReserveWithdrawal = { id: string; amountCents: number; status: string; destination: string; notes: string | null; requestedAt: string; completedAt: string | null };
export type ShippingReserveData =
  | { installed: false }
  | { installed: true; entries: ReserveEntry[]; position: ReservePosition; labels: ReserveLabel[]; audit: ReserveAudit[]; withdrawals: ReserveWithdrawal[]; complete: boolean };

export const RESERVE_SECTIONS = [
  ["overview", "Overview"], ["collections", "Collections"], ["expenses", "Expenses"], ["surplus", "Surplus"], ["shortfalls", "Seller Shortfalls"],
  ["corrections", "Corrections"], ["reconciliation", "Reconciliation"], ["withdrawals", "Withdrawals"], ["reports", "Reports"],
] as const;
export type ReserveSection = (typeof RESERVE_SECTIONS)[number][0];

const sum = <T,>(rows: readonly T[], pick: (r: T) => number) => rows.reduce((a, r) => a + pick(r), 0);
/** Real labels only: test labels are listed but never enter a balance. */
export const realEntries = (entries: readonly ReserveEntry[]) => entries.filter((e) => e.environment === "production");
/** What the seller still owes on one order: their confirmed share less what was settled. A receivable, never cash. */
export const sellerOwesCents = (e: Pick<ReserveEntry, "sellerShortfallCents" | "recoveredCents">) => Math.max(0, e.sellerShortfallCents - e.recoveredCents);
/** Cash on one order: shipping kept from the buyer, less the label, plus what the seller repaid. */
export const entryCashCents = (e: ReserveEntry) => e.collectedCents - e.labelCostCents + e.recoveredCents;
/** Every line must prove itself: cash = earned − label money still out + not yet recognised. */
export const entryBalanced = (e: ReserveEntry) => entryCashCents(e) === e.earnedCents - e.outstandingCents + e.unrecognisedCents;

export function entryStatus(e: ReserveEntry): string {
  if (e.environment === "test") return "Test label";
  if (e.caseState === "disputed") return "Disputed";
  if (e.reviewCents > 0) return "Under review";
  if (e.onHold) return "On hold";
  if (sellerOwesCents(e) > 0) return e.heldCents > 0 ? "Owed by seller (held)" : "Owed by seller";
  if (!e.shipped && !e.closed) return "Waiting to ship";
  if (!e.shipped && e.closed) return "Closed before shipping";
  return "Reconciled";
}

/** The twelve Shipping Reserve indicators. Period figures come from the lines in range; balances are as of today. */
export function reserveIndicators(entries: readonly ReserveEntry[], position: ReservePosition) {
  const real = realEntries(entries);
  const disputedCents = sum(real, (e) => (e.caseState === "disputed" ? e.reviewCents : 0));
  const onHoldSurplusCents = sum(real, (e) => (e.onHold ? Math.max(e.earnedCents, 0) : 0));
  const waitingToShipCents = sum(real, (e) => e.pendingCents);
  const reviewCents = sum(real, (e) => e.reviewCents);
  return {
    collectedCents: sum(real, (e) => e.collectedCents),
    expensesCents: sum(real, (e) => e.labelCostCents),
    surplusCents: sum(real, (e) => Math.max(e.earnedCents, 0)),
    platformExpenseCents: sum(real, (e) => Math.max(-e.earnedCents, 0)),
    balanceCents: position.earnedCents - position.withdrawalsCompletedCents,
    availableCents: position.availableCents,
    pendingCents: waitingToShipCents + reviewCents + onHoldSurplusCents,
    waitingToShipCents, onHoldSurplusCents, underReviewCents: reviewCents - disputedCents,
    outstandingSellerCents: sum(real, sellerOwesCents),
    recoveredCents: sum(real, (e) => e.recoveredCents),
    disputedCents,
    correctionsCents: sum(real, (e) => e.returnedCents),
    holdReleasedCents: sum(real, (e) => e.holdReleasedCents),
    heldCents: sum(real, (e) => e.heldCents),
    carrierAdjustmentsCents: sum(real, (e) => e.adjustmentsCents),
    labelRefundsCents: sum(real, (e) => e.labelRefundsCents),
    withdrawnCents: position.withdrawalsCompletedCents,
    withdrawalsPendingCents: position.withdrawalsPendingCents,
  };
}

/** Proof that nothing is counted twice: the lines add up, and the earnings ledger agrees with the rules. */
export function reserveProof(entries: readonly ReserveEntry[], position: ReservePosition) {
  const real = realEntries(entries);
  const cashCents = sum(real, entryCashCents), earnedCents = sum(real, (e) => e.earnedCents);
  const outstandingCents = sum(real, (e) => e.outstandingCents), unrecognisedCents = sum(real, (e) => e.unrecognisedCents);
  const unbalanced = real.filter((e) => !entryBalanced(e));
  const ledgerDriftCents = position.earnedCents - position.expectedCents;
  return { cashCents, earnedCents, outstandingCents, unrecognisedCents, unbalanced, ledgerDriftCents, balanced: unbalanced.length === 0 && ledgerDriftCents === 0 };
}

export function sectionEntries(section: ReserveSection, entries: readonly ReserveEntry[]): ReserveEntry[] {
  const all = [...entries];
  switch (section) {
    case "collections": return all.filter((e) => e.collectedCents > 0);
    case "expenses": return all.filter((e) => e.labelCostCents > 0 || e.platformExpenseCents > 0);
    case "surplus": return all.filter((e) => e.earnedCents > 0 || e.pendingCents > 0);
    case "shortfalls": return all.filter((e) => e.shortfallCents > 0 || e.heldCents > 0);
    case "corrections": return all.filter((e) => e.returnedCents > 0 || e.holdReleasedCents > 0 || e.adjustmentsCents !== 0 || e.labelRefundsCents > 0 || e.platformExpenseCents > 0);
    case "reconciliation": return all.filter((e) => entryStatus(e) !== "Reconciled" || !entryBalanced(e));
    default: return all;
  }
}

/** Order number or ID, seller name or ID, carrier or tracking number. */
export function searchEntries(entries: readonly ReserveEntry[], query: string): ReserveEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter((e) => [e.orderNumber, e.orderId, e.sellerName, e.sellerId, e.carriers, e.tracking, e.title].some((v) => v != null && String(v).toLowerCase().includes(q)));
}

export type ReserveBucket = "day" | "week" | "month";
export type ReservePoint = { key: string; label: string; collected: number; expenses: number; surplus: number; outstanding: number; recovered: number; disputed: number };
function bucketKey(iso: string, bucket: ReserveBucket): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (bucket === "month") return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  if (bucket === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
}
/** Chart series in dollars, oldest first, by the day each order's first label was bought. */
export function reserveSeries(entries: readonly ReserveEntry[], bucket: ReserveBucket): ReservePoint[] {
  const map = new Map<string, ReservePoint>();
  for (const e of realEntries(entries)) {
    const key = bucketKey(e.firstLabelAt, bucket);
    if (!key) continue;
    const p = map.get(key) ?? { key, label: bucket === "month" ? key : key.slice(5), collected: 0, expenses: 0, surplus: 0, outstanding: 0, recovered: 0, disputed: 0 };
    p.collected += e.collectedCents / 100; p.expenses += e.labelCostCents / 100; p.surplus += Math.max(e.earnedCents, 0) / 100;
    p.outstanding += sellerOwesCents(e) / 100; p.recovered += e.recoveredCents / 100; p.disputed += (e.caseState === "disputed" ? e.reviewCents : 0) / 100;
    map.set(key, p);
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).map((p) => ({ ...p, collected: round(p.collected), expenses: round(p.expenses), surplus: round(p.surplus), outstanding: round(p.outstanding), recovered: round(p.recovered), disputed: round(p.disputed) }));
}

/** Null when the request may be sent; otherwise the reason, in the Owner's words. The database decides again. */
export function withdrawalProblem(amountCents: number, position: ReservePosition): string | null {
  if (!position.withdrawalsEnabled) return "Shipping Reserve withdrawals are switched off.";
  if (!Number.isInteger(amountCents) || amountCents <= 0) return "Enter an amount.";
  if (amountCents > position.availableCents) return `Only ${reserveMoney(position.availableCents)} is reconciled and available.`;
  return null;
}

export const reserveMoney = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One spreadsheet row per order line, in whole cents, with everything needed to trace it. */
export function reserveCsvRows(entries: readonly ReserveEntry[]) {
  return entries.map((e) => ({
    order_number: e.orderNumber ?? "", order_id: e.orderId, label_kind: e.environment === "production" ? "real" : "test", division: e.division, seller: e.sellerName ?? "", seller_id: e.sellerId,
    carriers: e.carriers ?? "", tracking: e.tracking ?? "", labels: e.labelCount, first_label_at: e.firstLabelAt, status: entryStatus(e),
    shipping_collected_cents: e.collectedCents, label_cost_cents: e.labelCostCents, label_purchase_cents: e.purchaseCents, carrier_adjustments_cents: e.adjustmentsCents, carrier_refunds_cents: e.labelRefundsCents,
    surplus_cents: Math.max(e.earnedCents, 0), pullbid_expense_cents: Math.max(-e.earnedCents, 0), waiting_to_ship_cents: e.pendingCents,
    shortfall_cents: e.shortfallCents, seller_share_cents: e.sellerShortfallCents, under_review_cents: e.reviewCents, recovered_cents: e.recoveredCents, seller_still_owes_cents: sellerOwesCents(e),
    held_from_seller_cents: e.heldCents, returned_to_seller_cents: e.returnedCents, held_amount_released_cents: e.holdReleasedCents, case_state: e.caseState ?? "", case_origin: e.caseOrigin ?? "", balanced: entryBalanced(e) ? "yes" : "NO",
  }));
}
