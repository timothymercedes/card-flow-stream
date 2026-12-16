/** Owner withdrawal monitoring: pure rules shared by the server and the page. No server imports. */
export type MonitorSending = {
  state: string; providerPayoutId: string | null; providerStatus: string | null; account: string; destinationLast4: string | null; environment: string;
  amountCents: number; attempts: number; lastError: string | null; retryKey: string; startedAt: string; submittedAt: string | null; paidAt: string | null; failedAt: string | null; returnedAt: string | null;
};
export type MonitorWithdrawalInput = {
  id: string; sellerId: string; seller: string | null; amountCents: number; status: string; requestedAt: string; updatedAt: string | null;
  failureReason: string | null; providerRef: string | null; reversedAt: string | null; sending: MonitorSending | null;
};
export type MonitorState = "requested" | "being_sent" | "on_its_way" | "paid" | "not_sent" | "returned" | "needs_review" | "no_sending_record" | "cancelled";
export const MONITOR_STATES: MonitorState[] = ["requested", "no_sending_record", "being_sent", "on_its_way", "paid", "not_sent", "returned", "needs_review", "cancelled"];
export const MONITOR_STATE_LABEL: Record<MonitorState, string> = {
  requested: "Requested", being_sent: "Being sent", on_its_way: "On its way to the bank", paid: "Paid (bank confirmed)", not_sent: "Not sent",
  returned: "Returned by the bank", needs_review: "Needs review", no_sending_record: "In progress with no sending record", cancelled: "Cancelled",
};

export function monitorState(w: MonitorWithdrawalInput): MonitorState {
  const s = w.sending?.state;
  if (s === "needs_review") return "needs_review";
  if (s === "returned") return "returned";
  if (s === "paid" && w.status === "completed") return "paid";
  if (s === "submitted") return "on_its_way";
  if (s === "sending") return "being_sent";
  if (w.status === "requested") return "requested";
  if (w.status === "processing") return "no_sending_record";
  if (w.status === "canceled") return "cancelled";
  if (w.status === "failed") return w.reversedAt ? "returned" : "not_sent";
  // "completed" without a bank-confirmed sending record is never shown as paid.
  return "needs_review";
}

export type MonitorFlag = "completed_without_bank_confirmation" | "paid_but_not_completed" | "amount_mismatch" | "in_progress_without_sending_record" | "sending_over_one_hour"
  | "awaiting_bank_over_seven_days" | "requested_over_one_day" | "repeated_attempts" | "provider_reference_mismatch";
export const MONITOR_FLAG_LABEL: Record<MonitorFlag, string> = {
  completed_without_bank_confirmation: "Marked completed without a bank confirmation",
  paid_but_not_completed: "The bank confirmed it but the withdrawal is not completed",
  amount_mismatch: "The amount sent differs from the amount requested",
  in_progress_without_sending_record: "In progress but nothing was ever sent",
  sending_over_one_hour: "Being sent for more than an hour",
  awaiting_bank_over_seven_days: "Waiting on the bank for more than seven days",
  requested_over_one_day: "Requested more than a day ago and not started",
  repeated_attempts: "More than three sending attempts",
  provider_reference_mismatch: "The provider reference differs between the two records",
};

const hoursSince = (iso: string | null | undefined, now: number) => (iso ? (now - new Date(iso).getTime()) / 3600000 : 0);
export function monitorFlags(w: MonitorWithdrawalInput, now: number): MonitorFlag[] {
  const f: MonitorFlag[] = [];
  const s = w.sending;
  if (w.status === "completed" && s?.state !== "paid") f.push("completed_without_bank_confirmation");
  if (s?.state === "paid" && w.status !== "completed") f.push("paid_but_not_completed");
  if (s && s.amountCents !== w.amountCents) f.push("amount_mismatch");
  if (w.status === "processing" && !s && hoursSince(w.updatedAt ?? w.requestedAt, now) > 1) f.push("in_progress_without_sending_record");
  if (s?.state === "sending" && hoursSince(s.startedAt, now) > 1) f.push("sending_over_one_hour");
  if (s?.state === "submitted" && hoursSince(s.submittedAt, now) > 168) f.push("awaiting_bank_over_seven_days");
  if (w.status === "requested" && hoursSince(w.requestedAt, now) > 24) f.push("requested_over_one_day");
  if ((s?.attempts ?? 0) > 3) f.push("repeated_attempts");
  if (s?.providerPayoutId && w.providerRef && s.providerPayoutId !== w.providerRef) f.push("provider_reference_mismatch");
  return f;
}

export type MonitorAction = "check_with_provider" | "record_not_sent";
/**
 * What the Owner may do. There is deliberately no action that marks a withdrawal paid: only the provider's own
 * confirmation does that. "Record as not sent" exists only where nothing was ever handed to the provider.
 */
export function monitorActions(w: MonitorWithdrawalInput, isOwner: boolean): MonitorAction[] {
  if (!isOwner) return [];
  const a: MonitorAction[] = [];
  if (w.sending?.providerPayoutId && ["sending", "submitted", "paid", "needs_review"].includes(w.sending.state)) a.push("check_with_provider");
  if ((w.status === "requested" || w.status === "processing") && !w.sending && !w.providerRef) a.push("record_not_sent");
  return a;
}

export function agingBucket(w: MonitorWithdrawalInput, now: number): "under_1_day" | "1_to_3_days" | "3_to_7_days" | "over_7_days" | "closed" {
  const st = monitorState(w);
  if (st === "paid" || st === "not_sent" || st === "returned" || st === "cancelled") return "closed";
  const h = hoursSince(w.requestedAt, now);
  return h < 24 ? "under_1_day" : h < 72 ? "1_to_3_days" : h < 168 ? "3_to_7_days" : "over_7_days";
}
export const AGING_LABEL: Record<ReturnType<typeof agingBucket>, string> = { under_1_day: "Under 1 day", "1_to_3_days": "1 to 3 days", "3_to_7_days": "3 to 7 days", over_7_days: "Over 7 days", closed: "Closed" };

export type MonitorEvent = { id: number; withdrawalId: string | null; event: string; from: string | null; to: string | null; details: Record<string, string>; alert: boolean; at: string; reviewed: boolean };
export type MonitorWithdrawal = MonitorWithdrawalInput & { state: MonitorState; flags: MonitorFlag[]; actions: MonitorAction[]; aging: ReturnType<typeof agingBucket>; history: MonitorEvent[] };
export type ControlRow = { account: string; sellerId: string | null; seller: string | null; environment: string; type: string | null; dashboard: string | null; country: string | null; interval: string | null;
  status: string; reasons: string[]; observedAt: string; availableCents: number | null; pendingCents: number | null; payoutsEnabled: boolean };
export type ControlEvent = { id: number; account: string; event: string; details: Record<string, string>; payoutId: string | null; alert: boolean; at: string; reviewed: boolean };
export type IntegrityAlert = { id: string; kind: string; severity: string; amountCents: number | null; details: Record<string, string>; at: string; resolvedAt: string | null; reviewed: boolean };
export type MonitorView = {
  generatedAt: string; environment: string; paymentMode: string; senderOpen: boolean; payoutControlEnforced: boolean;
  withdrawals: MonitorWithdrawal[]; control: ControlRow[]; controlEvents: ControlEvent[]; alerts: IntegrityAlert[];
  reconciliation: Record<string, number> | null; totals: Record<MonitorState, { count: number; cents: number }>;
};

/** Record details as plain text values, so the page never receives anything but strings. */
export function flatDetails(d: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (d && typeof d === "object") for (const [k, v] of Object.entries(d as Record<string, unknown>)) if (v != null) out[k] = typeof v === "object" ? JSON.stringify(v).slice(0, 300) : String(v).slice(0, 300);
  return out;
}
/** Reconciliation lists become counts; amounts stay numbers. */
export function reconciliationCounts(r: unknown): Record<string, number> | null {
  if (!r || typeof r !== "object") return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(r as Record<string, unknown>)) { if (Array.isArray(v)) out[k] = v.length; else if (typeof v === "number") out[k] = v; else if (typeof v === "string" && /^-?\d+$/.test(v)) out[k] = Number(v); }
  return out;
}

export function monitorTotals(rows: Array<{ state: MonitorState; amountCents: number }>): Record<MonitorState, { count: number; cents: number }> {
  const t = Object.fromEntries(MONITOR_STATES.map((s) => [s, { count: 0, cents: 0 }])) as Record<MonitorState, { count: number; cents: number }>;
  for (const r of rows) { t[r.state].count++; t[r.state].cents += r.amountCents; }
  return t;
}

/** Provider evidence that a withdrawal was never sent: no bank payout and no transfer of that amount, or naming it, since it was requested. */
export type NotSentEvidence = { checked_at: string; environment: string; provider_account: string; searched_from: string; payouts_checked: number; transfers_checked: number; payouts_found: number; transfers_found: number; provider_balance_cents: number | null };
export function notSentEvidence(input: { withdrawalId: string; amountCents: number; environment: string; account: string; searchedFrom: string; checkedAt: string; balanceCents: number | null;
  payouts: Array<{ id: string; amount: number; metadata?: Record<string, string> | null }>; transfers: Array<{ id: string; amount: number; metadata?: Record<string, string> | null }> }): NotSentEvidence {
  const hit = (x: { amount: number; metadata?: Record<string, string> | null }) => x.amount === input.amountCents || x.metadata?.["payout_request_id"] === input.withdrawalId;
  return { checked_at: input.checkedAt, environment: input.environment, provider_account: input.account, searched_from: input.searchedFrom, payouts_checked: input.payouts.length, transfers_checked: input.transfers.length,
    payouts_found: input.payouts.filter(hit).length, transfers_found: input.transfers.filter(hit).length, provider_balance_cents: input.balanceCents };
}
