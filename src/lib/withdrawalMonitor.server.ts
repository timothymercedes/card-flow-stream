/** Owner withdrawal monitoring (server only). Reads the records; the two actions go through database steps that decide. */
import { agingBucket, flatDetails, reconciliationCounts, monitorActions, monitorFlags, monitorState, monitorTotals, notSentEvidence, type ControlEvent, type ControlRow, type IntegrityAlert, type MonitorEvent, type MonitorSending, type MonitorView, type MonitorWithdrawal } from "./withdrawalMonitor";
import { isProductionBackend } from "./paymentMode";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const admin = async (): Promise<Db> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export async function isOwner(userId: string): Promise<boolean> {
  const { data } = await (await admin()).from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  return !!data?.length;
}

export async function withdrawalMonitorView(): Promise<MonitorView> {
  const db = await admin();
  const now = Date.now();
  const [reqs, execs, events, control, controlEvents, alerts, reviews, recon] = await Promise.all([
    db.from("payout_requests").select("id,user_id,amount_cents,status,stripe_transfer_id,failure_reason,requested_at,updated_at,reversed_at").order("requested_at", { ascending: false }).limit(300),
    db.from("payout_executions").select("*").order("started_at", { ascending: false }).limit(300),
    db.from("payout_execution_events").select("id,payout_request_id,event,from_state,to_state,details,alert,created_at").order("id", { ascending: false }).limit(600),
    db.from("seller_payout_control").select("*").order("status", { ascending: false }).limit(500),
    db.from("seller_payout_control_events").select("id,provider_account_id,event,details,provider_payout_id,alert,created_at").order("id", { ascending: false }).limit(200),
    db.from("financial_integrity_alerts").select("id,kind,severity,amount_cents,details,created_at,resolved_at").in("kind", ["withdrawal_reconciliation", "payout_control_drift", "payout_not_requested_by_app"]).order("created_at", { ascending: false }).limit(100),
    db.from("withdrawal_alert_reviews").select("source,ref").limit(2000),
    db.rpc("withdrawal_reconciliation_report", {}),
  ]);
  const reviewed = new Set<string>(((reviews.data ?? []) as Array<{ source: string; ref: string }>).map((r) => `${r.source}:${r.ref}`));
  const sellerIds = Array.from(new Set<string>([...((reqs.data ?? []) as Db[]).map((r) => r.user_id), ...((control.data ?? []) as Db[]).map((c) => c.seller_id)].filter(Boolean)));
  const names = new Map<string, string>();
  if (sellerIds.length) {
    const { data } = await db.from("profiles").select("id,username").in("id", sellerIds.slice(0, 500));
    for (const p of (data ?? []) as Array<{ id: string; username: string | null }>) if (p.username) names.set(p.id, p.username);
  }
  const sendingBy = new Map<string, MonitorSending>(((execs.data ?? []) as Db[]).map((e) => [e.payout_request_id, {
    state: e.state, providerPayoutId: e.provider_payout_id, providerStatus: e.provider_status, account: e.provider_account_id, destinationLast4: e.destination_last4, environment: e.environment,
    amountCents: Number(e.amount_cents), attempts: Number(e.attempts ?? 0), lastError: e.last_error, retryKey: e.idempotency_key, startedAt: e.started_at, submittedAt: e.submitted_at, paidAt: e.paid_at, failedAt: e.failed_at, returnedAt: e.returned_at,
  }]));
  const history = new Map<string, MonitorEvent[]>();
  for (const e of (events.data ?? []) as Db[]) {
    const ev: MonitorEvent = { id: Number(e.id), withdrawalId: e.payout_request_id, event: e.event, from: e.from_state, to: e.to_state, details: flatDetails(e.details), alert: !!e.alert, at: e.created_at, reviewed: reviewed.has(`sending:${e.id}`) };
    if (e.payout_request_id) history.set(e.payout_request_id, [...(history.get(e.payout_request_id) ?? []), ev]);
  }
  const withdrawals: MonitorWithdrawal[] = ((reqs.data ?? []) as Db[]).map((r) => {
    const base = { id: r.id, sellerId: r.user_id, seller: names.get(r.user_id) ?? null, amountCents: Number(r.amount_cents), status: String(r.status), requestedAt: r.requested_at, updatedAt: r.updated_at,
      failureReason: r.failure_reason, providerRef: r.stripe_transfer_id, reversedAt: r.reversed_at, sending: sendingBy.get(r.id) ?? null };
    return { ...base, state: monitorState(base), flags: monitorFlags(base, now), actions: monitorActions(base, true), aging: agingBucket(base, now), history: (history.get(r.id) ?? []).reverse() };
  });
  let mode = "unknown";
  try { mode = (await import("./paymentClients.server")).currentPaymentMode(); } catch { /* unknown */ }
  const { senderHere, sendingOpen } = await import("./withdrawalSender.server");
  const { payoutControlEnforcedHere } = await import("./payoutControl.server");
  return {
    generatedAt: new Date(now).toISOString(), environment: isProductionBackend(process.env["SUPABASE_URL"] ?? "") ? "The app's records" : "Isolated test records", paymentMode: mode,
    senderOpen: sendingOpen(await senderHere("monitor").catch(() => null)), payoutControlEnforced: await payoutControlEnforcedHere().catch(() => false),
    withdrawals, totals: monitorTotals(withdrawals),
    control: ((control.data ?? []) as Db[]).map((c): ControlRow => ({ account: c.provider_account_id, sellerId: c.seller_id, seller: c.seller_id ? names.get(c.seller_id) ?? null : null, environment: c.environment, type: c.account_type,
      dashboard: c.dashboard, country: c.country, interval: c.schedule_interval, status: c.status, reasons: c.reasons ?? [], observedAt: c.observed_at,
      availableCents: c.provider_available_cents == null ? null : Number(c.provider_available_cents), pendingCents: c.provider_pending_cents == null ? null : Number(c.provider_pending_cents), payoutsEnabled: !!c.payouts_enabled })),
    controlEvents: ((controlEvents.data ?? []) as Db[]).map((e): ControlEvent => ({ id: Number(e.id), account: e.provider_account_id, event: e.event, details: flatDetails(e.details), payoutId: e.provider_payout_id, alert: !!e.alert, at: e.created_at, reviewed: reviewed.has(`control:${e.id}`) })),
    alerts: ((alerts.data ?? []) as Db[]).map((a): IntegrityAlert => ({ id: a.id, kind: a.kind, severity: a.severity, amountCents: a.amount_cents == null ? null : Number(a.amount_cents), details: flatDetails(a.details), at: a.created_at, resolvedAt: a.resolved_at, reviewed: reviewed.has(`integrity:${a.id}`) })),
    reconciliation: reconciliationCounts(recon.data),
  };
}

/** Reads the bank payout back from the provider and applies exactly what the provider reports. */
export async function checkWithProvider(id: string): Promise<{ ok: boolean; message: string }> {
  const { confirmWithdrawal, senderHere } = await import("./withdrawalSender.server");
  const deps = await senderHere("owner-check");
  if (!deps) return { ok: false, message: "Withdrawal sending is switched off here, so nothing was checked or changed." };
  const r = await confirmWithdrawal(id, deps);
  return { ok: r.outcome !== "skip", message: r.outcome === "skip" ? "This withdrawal has no bank payout to check." : `The provider was asked. Result: ${r.outcome.replace(/_/g, " ")}.` };
}

type ListOpts = { stripeAccount: string };
export interface EvidenceProvider {
  payouts: { list(params: { limit: number; created: { gte: number } }, opts: ListOpts): Promise<{ data: Array<{ id: string; amount: number; metadata?: Record<string, string> | null }>; has_more: boolean }> };
  transfers: { list(params: { limit: number; destination: string; created: { gte: number } }): Promise<{ data: Array<{ id: string; amount: number; metadata?: Record<string, string> | null }>; has_more: boolean }> };
  balance: { retrieve(params: Record<string, never>, opts: ListOpts): Promise<{ available?: Array<{ amount: number; currency: string }>; pending?: Array<{ amount: number; currency: string }> }> };
}

/**
 * Records a withdrawal as never sent. The server gathers the provider evidence itself; a browser cannot supply it.
 * Refused when the provider shows any bank payout or transfer of that amount (or naming the withdrawal) since it was
 * requested, when the search could not be completed, or when the payment client is not available here.
 */
export async function recordNotSent(id: string, actor: string, reason: string, deps?: { db: Db; provider: EvidenceProvider; mode: "test" | "live" }): Promise<{ ok: boolean; message: string }> {
  let d = deps;
  if (!d) {
    try {
      const pc = await import("./paymentClients.server");
      d = { db: await admin(), provider: pc.getStripe() as unknown as EvidenceProvider, mode: pc.currentPaymentMode() };
    } catch { return { ok: false, message: "The payment provider cannot be read from here, so no evidence could be gathered. Nothing was changed." }; }
  }
  const { data: w } = await d.db.from("payout_requests").select("id,user_id,amount_cents,requested_at,status").eq("id", id).maybeSingle();
  if (!w) return { ok: false, message: "Withdrawal not found." };
  const { data: link } = await d.db.from(d.mode === "live" ? "stripe_accounts" : "stripe_test_accounts").select("stripe_account_id").eq("seller_id", w.user_id).maybeSingle();
  const account = link?.stripe_account_id as string | undefined;
  if (!account) return { ok: false, message: "This seller has no payment account on record in this environment, so no evidence could be gathered. Nothing was changed." };
  const gte = Math.floor(new Date(w.requested_at).getTime() / 1000) - 86400;
  let evidence;
  try {
    const [payouts, transfers, balance] = await Promise.all([
      d.provider.payouts.list({ limit: 100, created: { gte } }, { stripeAccount: account }),
      d.provider.transfers.list({ limit: 100, destination: account, created: { gte } }),
      d.provider.balance.retrieve({}, { stripeAccount: account }),
    ]);
    if (payouts.has_more || transfers.has_more) return { ok: false, message: "Too many provider records to search completely. Nothing was changed; this one needs a manual review." };
    const usd = (m?: Array<{ amount: number; currency: string }>) => (m ?? []).filter((x) => x.currency === "usd").reduce((s, x) => s + x.amount, 0);
    evidence = notSentEvidence({ withdrawalId: id, amountCents: Number(w.amount_cents), environment: d.mode, account, searchedFrom: new Date(gte * 1000).toISOString(), checkedAt: new Date().toISOString(),
      balanceCents: usd(balance.available) + usd(balance.pending), payouts: payouts.data, transfers: transfers.data });
  } catch { return { ok: false, message: "The payment provider could not be read. Nothing was changed." }; }
  if (evidence.payouts_found > 0 || evidence.transfers_found > 0) return { ok: false, message: "The provider shows a bank payout or transfer that may belong to this withdrawal. It cannot be recorded as not sent; it needs a review." };
  const { data, error } = await d.db.rpc("withdrawal_record_not_sent", { _id: id, _actor: actor, _reason: reason, _evidence: evidence });
  if (error) return { ok: false, message: String(error.message).slice(0, 200) };
  return { ok: true, message: data?.outcome === "already_recorded" ? "Already recorded as not sent." : "Recorded as not sent. The original record is kept in the history and no money moved." };
}

export async function reviewAlert(actor: string, source: "sending" | "control" | "integrity", ref: string, note: string): Promise<{ ok: boolean; message: string }> {
  const { error } = await (await admin()).rpc("withdrawal_alert_review", { _actor: actor, _source: source, _ref: ref, _note: note });
  return error ? { ok: false, message: String(error.message).slice(0, 200) } : { ok: true, message: "Marked as reviewed. The alert itself is kept." };
}
