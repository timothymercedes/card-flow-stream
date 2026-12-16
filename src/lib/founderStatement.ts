// The company-owned PullBid Founder Account as a bank-style statement: every ledger entry in order, with the balance after it.
// Pure rules only (no reads), shared by the Owner screen, the stored reports and the tests. Nothing here moves money.

export type CompanyLine = { seq: number; kind: string; from: string | null; to: string | null; amountCents: number; reason: string; side: string | null;
  orderId: string | null; founderId: string | null; transferId: string | null; providerRef: string | null; at: string; hash: string };

export type StatementType = "contribution" | "reversal" | "cleared" | "withdrawal" | "correction";
export type StatementStatus = "Pending" | "Available" | "Withdrawn" | "Reversed" | "Cleared" | "Completed" | "Posted";
export type StatementEntry = { seq: number; reference: string; at: string; type: StatementType; typeLabel: string; reasonKey: string; reasonLabel: string;
  /** Change to the total balance: positive is a credit, negative a debit, zero when money only moved from pending to available. */
  amountCents: number; movedCents: number; pendingCents: number; availableCents: number; balanceCents: number; status: StatementStatus;
  side: string | null; orderId: string | null; founderId: string | null; transferId: string | null; providerRef: string | null; from: string | null; to: string | null; note: string; hash: string };

/** Money the account still holds: provisional is pending, reconciled is available. "transferred" has left the account. */
const HELD = new Set(["provisional", "reconciled"]);
export const statementReference = (seq: number) => `PFA-${String(seq).padStart(8, "0")}`;

const TYPE: Record<string, StatementType> = { company_contribution: "contribution", company_reversal: "reversal", company_release: "cleared", owner_transfer: "withdrawal", correction: "correction" };
export const STATEMENT_TYPE_LABEL: Record<StatementType, string> = { contribution: "Contribution", reversal: "Reversal", cleared: "Cleared to available", withdrawal: "Withdrawal", correction: "Correction" };
export const STATEMENT_REASON_LABEL: Record<string, string> = {
  founder_ineligible: "Inactive Founder", over_cap: "Commission Limit Exceeded", referral_expired_buyer: "Expired Buyer Referral", referral_expired_seller: "Expired Seller Referral",
  reversal: "Commission reduced or refunded", cleared: "Hold period ended", withdrawal: "Transfer to the operating account", correction: "Correction",
};
/** Why the money came in or went out, in the Owner's words. A contribution keeps the exact rule that sent it to the company. */
export function statementReason(kind: string, reason: string, side: string | null): string {
  if (kind === "company_contribution") return reason === "referral_expired" ? (side === "buyer" ? "referral_expired_buyer" : "referral_expired_seller") : reason === "over_cap" ? "over_cap" : "founder_ineligible";
  return TYPE[kind] ?? "correction";
}

export function buildStatement(lines: CompanyLine[]): StatementEntry[] {
  const ordered = [...lines].sort((a, b) => a.seq - b.seq);
  // What each original share (founder, order, side) has left, to tell whether a contribution is still pending, available, withdrawn or reversed.
  const source = new Map<string, { gross: number; reversed: number; pending: number; available: number; withdrawn: number }>();
  const key = (l: CompanyLine) => `${l.founderId}:${l.orderId}:${l.side}`;
  for (const l of ordered) {
    const s = source.get(key(l)) ?? { gross: 0, reversed: 0, pending: 0, available: 0, withdrawn: 0 };
    if (l.kind === "company_contribution") s.gross += l.amountCents;
    if (l.kind === "company_reversal") s.reversed += l.amountCents;
    if (l.kind === "owner_transfer") s.withdrawn += l.amountCents;
    if (l.to === "provisional") s.pending += l.amountCents; if (l.from === "provisional") s.pending -= l.amountCents;
    if (l.to === "reconciled") s.available += l.amountCents; if (l.from === "reconciled") s.available -= l.amountCents;
    source.set(key(l), s);
  }
  let pending = 0, available = 0;
  return ordered.map((l) => {
    const type = TYPE[l.kind] ?? "correction", reasonKey = statementReason(l.kind, l.reason, l.side);
    const amount = (l.to && HELD.has(l.to) ? l.amountCents : 0) - (l.from && HELD.has(l.from) ? l.amountCents : 0);
    if (l.to === "provisional") pending += l.amountCents; if (l.from === "provisional") pending -= l.amountCents;
    if (l.to === "reconciled") available += l.amountCents; if (l.from === "reconciled") available -= l.amountCents;
    const s = source.get(key(l))!;
    const status: StatementStatus = type === "contribution" ? (s.reversed >= s.gross ? "Reversed" : s.pending > 0 ? "Pending" : s.available > 0 ? "Available" : s.withdrawn > 0 ? "Withdrawn" : "Available")
      : type === "cleared" ? "Cleared" : type === "withdrawal" ? "Completed" : "Posted";
    return { seq: l.seq, reference: statementReference(l.seq), at: l.at, type, typeLabel: STATEMENT_TYPE_LABEL[type], reasonKey, reasonLabel: STATEMENT_REASON_LABEL[reasonKey] ?? reasonKey,
      amountCents: amount, movedCents: l.amountCents, pendingCents: pending, availableCents: available, balanceCents: pending + available, status,
      side: l.side, orderId: l.orderId, founderId: l.founderId, transferId: l.transferId, providerRef: l.providerRef, from: l.from, to: l.to, note: l.reason, hash: l.hash };
  });
}

const NY = "America/New_York";
/** "December 15, 2026, 9:15 PM EST": always Eastern Time, whatever the Owner's device is set to. */
export function easternTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p["month"]} ${p["day"]}, ${p["year"]}, ${p["hour"]}:${p["minute"]} ${p["dayPeriod"]} ${p["timeZoneName"]}`;
}
/** The Eastern calendar day ("2026-12-15") and month ("2026-12") an entry belongs to; date filters and monthly totals use these. */
export function easternDay(iso: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}

export type StatementTotals = { balanceCents: number; pendingCents: number; availableCents: number; monthContributedCents: number; lifetimeContributedCents: number; lifetimeReversedCents: number; withdrawnCents: number; entries: number };
export function statementTotals(entries: StatementEntry[], now = new Date().toISOString()): StatementTotals {
  const last = entries[entries.length - 1], month = easternDay(now).slice(0, 7);
  const sum = (type: StatementType, list = entries) => list.filter((e) => e.type === type).reduce((a, e) => a + e.movedCents, 0);
  const thisMonth = entries.filter((e) => easternDay(e.at).startsWith(month));
  return { balanceCents: last?.balanceCents ?? 0, pendingCents: last?.pendingCents ?? 0, availableCents: last?.availableCents ?? 0,
    monthContributedCents: sum("contribution", thisMonth) - sum("reversal", thisMonth), lifetimeContributedCents: sum("contribution"), lifetimeReversedCents: sum("reversal"), withdrawnCents: sum("withdrawal"), entries: entries.length };
}

export type StatementQuery = { q: string; reason: string; type: string; from: string | null; to: string | null; founderId: string | null };
/** `words` is the searchable text of an entry's founder and order (name, username, Founder number, order number). */
export function filterStatement<T extends StatementEntry>(entries: T[], f: StatementQuery, words: (e: T) => string[]): T[] {
  const tokens = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (f.type && e.type !== f.type) return false;
    if (f.reason && e.reasonKey !== f.reason && !(f.reason === "referral_expired" && e.reasonKey.startsWith("referral_expired"))) return false;
    if (f.founderId && e.founderId !== f.founderId) return false;
    const day = easternDay(e.at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (!tokens.length) return true;
    const hay = [e.reference, e.reasonLabel, e.typeLabel, e.status, ...words(e)].map((v) => v.toLowerCase());
    return tokens.every((t) => hay.some((h) => h.includes(t)));
  });
}
export const signedMoney = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
