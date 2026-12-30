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
  /** Paid before the shipping ledger began: only what the buyer paid is known. Never enters a balance. */
  preLedger?: boolean;
  /** Postage the seller funded on a free-shipping order: listed, never a reserve cost. */
  sellerFundedCents?: number;
};
export type ReservePosition = {
  earnedCents: number; expectedCents: number; onHoldCents: number; outstandingCents: number; withdrawalsPendingCents: number; withdrawalsCompletedCents: number;
  platformAvailableCents: number; sellerHoldsCents: number; sellerCreditsCents: number; netCents: number; availableCents: number; withdrawalsEnabled: boolean;
};
export type ReserveLabel = { transactionId: string; orderId: string; environment: string; carrier: string | null; service: string | null; costCents: number; adjustmentCents: number; refundedCents: number; refundStatus: string; createdAt: string };
export type ReserveAudit = { at: string; source: "Payment" | "Label" | "Ledger" | "Shortfall case" | "Seller recovery" | "Withdrawal" | "Setting"; kind: string; orderId: string | null; amountCents: number | null; reference: string; actorId: string | null; notes: string | null };
export type ReserveWithdrawal = { id: string; amountCents: number; status: string; destination: string; notes: string | null; requestedAt: string; completedAt: string | null };
export type ShippingReserveData =
  | { installed: false }
  | { installed: true; entries: ReserveEntry[]; position: ReservePosition; labels: ReserveLabel[]; audit: ReserveAudit[]; withdrawals: ReserveWithdrawal[]; complete: boolean; differences?: ReserveDifference[]; ledgerSince?: string };
/** A fact the ledger and the order records do not agree on, or one that is simply not recorded. Shown, never guessed. */
export type ReserveDifference = { orderId: string; orderNumber: string | null; problem: string; cents: number | null };

export const RESERVE_SECTIONS = [
  ["overview", "Overview"], ["collections", "Collections"], ["expenses", "Expenses"], ["surplus", "Surplus"], ["shortfalls", "Seller Shortfalls"],
  ["corrections", "Corrections"], ["reconciliation", "Reconciliation"], ["withdrawals", "Protection"], ["reports", "Reports"],
] as const;
export type ReserveSection = (typeof RESERVE_SECTIONS)[number][0];

const sum = <T,>(rows: readonly T[], pick: (r: T) => number) => rows.reduce((a, r) => a + pick(r), 0);
/** Real labels only: test labels are listed but never enter a balance. */
export const realEntries = (entries: readonly ReserveEntry[]) => entries.filter((e) => e.environment === "production" && !e.preLedger);
/** What the seller still owes on one order: their confirmed share less what was settled. A receivable, never cash. */
export const sellerOwesCents = (e: Pick<ReserveEntry, "sellerShortfallCents" | "recoveredCents">) => Math.max(0, e.sellerShortfallCents - e.recoveredCents);
/** Cash on one order: shipping kept from the buyer, less the label, plus what the seller repaid. */
export const entryCashCents = (e: ReserveEntry) => e.collectedCents - e.labelCostCents + e.recoveredCents;
/** Every line must prove itself: cash = earned − label money still out + not yet recognised. */
export const entryBalanced = (e: ReserveEntry) => entryCashCents(e) === e.earnedCents - e.outstandingCents + e.unrecognisedCents;

export function entryStatus(e: ReserveEntry): string {
  if (e.environment === "test") return "Test label";
  if (e.preLedger) return e.closed ? "Before the ledger · refunded" : "Before the ledger · postage not recorded";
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

// ---- The live shipping ledger as Shipping Reserve lines (Owner rule, Dec 30 2026: protected, never withdrawable). ----
export type ReserveLedgerLine = { id: number; order_id: string; seller_id: string; environment: string; kind: string; amount_cents: number; funder: string; reference: string; note: string | null; actor_id: string | null; created_at: string };
export type ReserveOrderFacts = { id: string; seller_id?: string | null; order_number?: string | number | null; title?: string | null; tracking_number?: string | null; carrier?: string | null; status?: string | null; payment_status?: string | null; shipped_at?: string | null; envelope_mailed_at?: string | null; stream_id?: string | null; shipping_amount?: number | string | null; paid_at?: string | null; created_at?: string | null };
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;
const orderShipped = (o?: ReserveOrderFacts) => !!(o?.shipped_at || o?.envelope_mailed_at);
const orderClosed = (o?: ReserveOrderFacts) => ["cancelled", "canceled", "refunded"].includes(String(o?.status ?? "")) || o?.payment_status === "refunded";
const blank = { labelCount: 0, carriers: null, collectedCents: 0, labelCostCents: 0, purchaseCents: 0, adjustmentsCents: 0, labelRefundsCents: 0, onHold: false, earnedCents: 0, pendingCents: 0, unrecognisedCents: 0, shortfallCents: 0, platformExpenseCents: 0, sellerShortfallCents: 0, reviewCents: 0, recoveredCents: 0, outstandingCents: 0, heldCents: 0, returnedCents: 0, holdReleasedCents: 0, caseState: null, caseOrigin: null, reasonCode: null, tracking: null, sellerName: null } as const;
/** Splits one order's shipping cash: earned once shipped, pending before, and a shortfall nobody has been assigned yet when postage cost more than was collected. */
function settle(cashCents: number, shipped: boolean, closed: boolean) {
  if (cashCents < 0) return { earnedCents: 0, pendingCents: 0, unrecognisedCents: 0, shortfallCents: -cashCents, reviewCents: -cashCents, outstandingCents: -cashCents, caseState: "undecided" as string | null };
  if (shipped) return { earnedCents: cashCents, pendingCents: 0, unrecognisedCents: 0, shortfallCents: 0, reviewCents: 0, outstandingCents: 0, caseState: null };
  return { earnedCents: 0, pendingCents: closed ? 0 : cashCents, unrecognisedCents: cashCents, shortfallCents: 0, reviewCents: 0, outstandingCents: 0, caseState: null };
}
/** One line per order and environment, from ledger lines only. Nothing is estimated: a cost that is not in the ledger is not in the line. */
export function entriesFromLedger(lines: readonly ReserveLedgerLine[], orders: ReadonlyMap<string, ReserveOrderFacts>): ReserveEntry[] {
  const groups = new Map<string, ReserveLedgerLine[]>();
  for (const l of lines) { const key = `${l.order_id}|${l.environment}`; const g = groups.get(key); if (g) g.push(l); else groups.set(key, [l]); }
  const out: ReserveEntry[] = [];
  for (const g of groups.values()) {
    const first = g[0]; if (!first) continue;
    const o = orders.get(first.order_id);
    const of = (kind: string, pick: (l: ReserveLedgerLine) => boolean = () => true) => g.filter((l) => l.kind === kind && pick(l)).reduce((n, l) => n + l.amount_cents, 0);
    const reserveFunded = (l: ReserveLedgerLine) => l.funder !== "seller";
    const collectedCents = of("buyer_paid") - of("buyer_refund");
    const purchaseCents = of("postage_purchased", reserveFunded), adjustmentsCents = of("carrier_adjustment"), labelRefundsCents = of("postage_refunded", reserveFunded);
    const sellerFundedCents = of("postage_purchased", (l) => !reserveFunded(l)) - of("postage_refunded", (l) => !reserveFunded(l)) + of("seller_funded");
    const labelCostCents = purchaseCents + adjustmentsCents - labelRefundsCents;
    const shipped = orderShipped(o), closed = orderClosed(o);
    const other = g.some((l) => ["promotion", "combined_adjustment", "allocation"].includes(l.kind));
    out.push({
      ...blank, orderId: first.order_id, environment: first.environment === "test" ? "test" : "production", division: o?.stream_id ? "live" : "marketplace", sellerId: first.seller_id,
      labelCount: g.filter((l) => l.kind === "postage_purchased").length, carriers: o?.carrier ?? null, firstLabelAt: g.reduce((a, l) => (l.created_at < a ? l.created_at : a), first.created_at),
      collectedCents, labelCostCents, purchaseCents, adjustmentsCents, labelRefundsCents, shipped, closed, onHold: o?.status === "disputed",
      ...settle(collectedCents - labelCostCents, shipped, closed), reasonCode: other ? "other_ledger_lines" : null,
      orderNumber: o?.order_number != null ? String(o.order_number) : null, title: o?.title ?? null, tracking: o?.tracking_number ?? null, sellerFundedCents,
    });
  }
  return out.sort((a, b) => b.firstLabelAt.localeCompare(a.firstLabelAt));
}
/** An order paid before the ledger began. What the buyer paid is a fact; its postage was never recorded, so no cost, surplus or credit is assumed. */
export function preLedgerEntry(o: ReserveOrderFacts): ReserveEntry {
  const refunded = orderClosed(o), collectedCents = refunded ? 0 : cents(o.shipping_amount);
  return { ...blank, orderId: o.id, environment: "production", division: o.stream_id ? "live" : "marketplace", sellerId: String(o.seller_id ?? ""), carriers: o.carrier ?? null, firstLabelAt: String(o.paid_at ?? o.created_at ?? ""),
    collectedCents, shipped: orderShipped(o), closed: refunded, unrecognisedCents: collectedCents, orderNumber: o.order_number != null ? String(o.order_number) : null, title: o.title ?? null, tracking: o.tracking_number ?? null, preLedger: true };
}
/** Balances to date from the ledger lines. `expectedCents` repeats the sum with what each order record says the buyer paid, so a missing or different collection shows as a difference. Nothing here is withdrawable. */
export function positionFromLedger(entries: readonly ReserveEntry[], orders: ReadonlyMap<string, ReserveOrderFacts>): ReservePosition {
  const real = realEntries(entries);
  const earnedCents = sum(real, (e) => e.earnedCents), outstandingCents = sum(real, (e) => e.outstandingCents), onHoldCents = sum(real, (e) => (e.onHold ? Math.max(e.earnedCents, 0) : 0));
  const expectedCents = sum(real, (e) => { const o = orders.get(e.orderId); return settle((o ? (o.payment_status === "paid" ? cents(o.shipping_amount) : 0) : e.collectedCents) - e.labelCostCents, e.shipped, e.closed).earnedCents; });
  const netCents = earnedCents - onHoldCents - outstandingCents;
  return { earnedCents, expectedCents, onHoldCents, outstandingCents, withdrawalsPendingCents: 0, withdrawalsCompletedCents: 0, platformAvailableCents: 0, sellerHoldsCents: 0, sellerCreditsCents: 0, netCents, availableCents: Math.max(netCents, 0), withdrawalsEnabled: false };
}
/** What the ledger and the order records do not agree on. `tracked` are paid orders since the ledger began that charged shipping. */
export function ledgerDifferences(entries: readonly ReserveEntry[], orders: ReadonlyMap<string, ReserveOrderFacts>, tracked: readonly ReserveOrderFacts[]): ReserveDifference[] {
  const out: ReserveDifference[] = [], inLedger = new Set(realEntries(entries).map((e) => e.orderId));
  for (const o of tracked) if (!inLedger.has(o.id) && o.payment_status === "paid" && cents(o.shipping_amount) > 0) out.push({ orderId: o.id, orderNumber: o.order_number != null ? String(o.order_number) : null, problem: "The buyer paid shipping but the ledger has no line for it", cents: cents(o.shipping_amount) });
  for (const e of realEntries(entries)) {
    const o = orders.get(e.orderId);
    if (!o) { out.push({ orderId: e.orderId, orderNumber: null, problem: "The ledger has lines for an order that could not be read", cents: null }); continue; }
    const paid = o.payment_status === "paid" ? cents(o.shipping_amount) : 0;
    if (paid !== e.collectedCents) out.push({ orderId: e.orderId, orderNumber: e.orderNumber, problem: `The order says the buyer paid ${reserveMoney(paid)} for shipping; the ledger holds ${reserveMoney(e.collectedCents)}`, cents: paid - e.collectedCents });
    if (e.shipped && e.labelCount === 0 && (e.sellerFundedCents ?? 0) === 0) out.push({ orderId: e.orderId, orderNumber: e.orderNumber, problem: "Shipped with no postage cost recorded; the cost is unknown, not zero", cents: null });
    if (e.shortfallCents > 0) out.push({ orderId: e.orderId, orderNumber: e.orderNumber, problem: "Postage cost more than the buyer paid; who covers the difference has not been decided", cents: e.shortfallCents });
    if (e.reasonCode === "other_ledger_lines") out.push({ orderId: e.orderId, orderNumber: e.orderNumber, problem: "Has promotion, combined-shipping or allocation lines that this screen lists but does not add up", cents: null });
  }
  return out;
}
