/**
 * Sends seller withdrawals as bank payouts from the seller's own provider balance, and applies what the provider
 * reports. Every decision is taken by a database step (withdrawal_begin / withdrawal_apply_provider_state ...);
 * this file only talks to the provider between those steps.
 *
 *   requested --begin--> sending --provider accepted--> submitted --provider confirms paid--> paid (withdrawal completed)
 *                           |                               |                                   |
 *                           +-- clearly refused --> failed  +-- failed / canceled --> failed    +-- bank return --> returned
 *
 * An unclear provider answer decides nothing: the next attempt first looks for the payout on the seller's account,
 * then repeats the request with the same retry key.
 */
import { chooseDestination, classifyProviderError, PLATFORM_BLOCK_WINDOW_MS, PLATFORM_PAYOUT_BLOCK, isRequestId, providerBalanceDecision, sellerMaySendNow, withdrawalSenderScope, WITHDRAWAL_SENDER_SETTING, type ProviderAccount } from "./withdrawalExecution";

export type ProviderPayout = { id: string; amount: number; currency: string; status: string; livemode: boolean; created?: number; metadata?: Record<string, string> | null; failure_code?: string | null; failure_message?: string | null };
type ReqOpts = { stripeAccount: string; idempotencyKey?: string };
/** The few provider calls the sender uses (the payment client satisfies this). */
export interface WithdrawalProvider {
  accounts: { retrieve(id: string): Promise<ProviderAccount> };
  balance: { retrieve(params: Record<string, never>, opts: ReqOpts): Promise<{ livemode: boolean; available?: Array<{ amount: number; currency: string }>; pending?: Array<{ amount: number; currency: string }> }> };
  payouts: {
    create(params: { amount: number; currency: string; destination: string; method: "standard"; metadata: Record<string, string> }, opts: ReqOpts): Promise<ProviderPayout>;
    retrieve(id: string, params: Record<string, never>, opts: ReqOpts): Promise<ProviderPayout>;
    list(params: { limit: number; created: { gte: number }; starting_after?: string }, opts: ReqOpts): Promise<{ data: ProviderPayout[]; has_more: boolean }>;
  };
}
type Rpc = { data: unknown; error: { message: string; code?: string } | null };
export interface WithdrawalDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Rpc>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any;
}
/** onlySellers is set during tester-only sending: no other seller's withdrawal is claimed, noted or sent. */
export type SenderDeps = { db: WithdrawalDb; provider: WithdrawalProvider; mode: "test" | "live"; worker: string; onlySellers?: ReadonlySet<string> | null };
export type SendOutcome = { id: string; outcome: string; reason?: string };

async function call<T = Record<string, unknown>>(db: WithdrawalDb, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const note = (deps: SenderDeps, id: string, seller: string, reason: string, alert: boolean) =>
  call(deps.db, "withdrawal_note_hold", { _id: id, _seller: seller, _reason: reason, _alert: alert }).catch(() => null);

async function apply(deps: SenderDeps, id: string, account: string, p: ProviderPayout, eventId: string | null) {
  const applied = await call<{ outcome: string; state: string }>(deps.db, "withdrawal_apply_provider_state", {
    _id: id, _payout_id: p.id, _status: p.status, _amount_cents: p.amount, _currency: p.currency, _account: account,
    _livemode: p.livemode, _event_id: eventId, _failure: p.failure_message ?? p.failure_code ?? null,
  });
  await settleWithdrawalFee(deps, id, p);
  return applied;
}

/**
 * Withdrawal fee record: a fee counts only once the provider confirms the payout as paid, and goes back exactly once
 * if the payout fails, is cancelled or comes back. A withdrawal with no fee attached (every withdrawal today) is a
 * no-op, and a failure here never changes what was applied to the withdrawal itself.
 */
export async function settleWithdrawalFee(deps: SenderDeps, id: string, p: ProviderPayout): Promise<void> {
  const event = p.status === "paid" ? "paid" : p.status === "failed" ? "failed" : p.status === "canceled" ? "canceled" : null;
  if (!event) return;
  if (event === "paid") {
    // A fee is counted only after it has really been collected. No collection method is connected, so a paid payout
    // never marks a fee as collected here: an attached fee (impossible while every switch is off) goes to the Owner.
    try {
      const { applyPayoutToFee } = await import("./withdrawalFeeWorkflow");
      await applyPayoutToFee({ db: deps.db, collector: null }, id, { status: "paid", payoutId: p.id, account: "" });
    } catch (e) { console.error("[withdrawal fee] paid check failed", id, e instanceof Error ? e.message : e); }
    return;
  }
  try {
    const { error } = await deps.db.rpc("withdrawal_fee_settle", { _request: id, _event: event, _provider_ref: p.id });
    if (error && !["PGRST202", "42883"].includes(error.code ?? "")) console.error("[withdrawal fee] settle failed", id, error.code, error.message);
  } catch (e) { console.error("[withdrawal fee] settle failed", id, e instanceof Error ? e.message : e); }
}

/** Null when the withdrawal has no fee attached (every withdrawal today); otherwise why it must wait. */
export async function feeHold(deps: SenderDeps, id: string): Promise<string | null> {
  let r: { data?: { payout_request_id?: unknown } | null; error?: { code?: string } | null } | null;
  try { r = await deps.db.from("withdrawal_fee_charges").select("payout_request_id").eq("payout_request_id", id).maybeSingle(); }
  catch { return null; } // no such record store here (older database copy): nothing can be attached
  if (r?.error) {
    if (["PGRST205", "42P01"].includes(r.error.code ?? "")) return null;
    // Unreadable just now: today's free withdrawals carry on; once any fee switch is on, the withdrawal waits instead.
    const { feeStateHere } = await import("./withdrawalFee.server");
    const s = feeStateHere();
    return s.standardFeeOn || s.instantAvailable || s.instantFeeOn ? "fee_record_unreadable" : null;
  }
  return typeof r?.data?.payout_request_id === "string" ? "fee_collection_not_connected" : null;
}

/** Looks on the seller's account for a payout already created for this withdrawal by an earlier attempt. */
async function findExisting(deps: SenderDeps, id: string, account: string, startedAt: string): Promise<ProviderPayout | null> {
  const gte = Math.floor(new Date(startedAt).getTime() / 1000) - 300;
  let after: string | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await deps.provider.payouts.list({ limit: 100, created: { gte }, ...(after ? { starting_after: after } : {}) }, { stripeAccount: account });
    const hit = res.data.find((p) => p.metadata?.["payout_request_id"] === id);
    if (hit) return hit;
    const last = res.data[res.data.length - 1];
    if (!res.has_more || !last) return null;
    after = last.id;
  }
  throw new Error("Too many payouts to search; not retrying blindly");
}

async function platformRecentlyBlocked(deps: SenderDeps): Promise<boolean> {
  try {
    const since = new Date(Date.now() - PLATFORM_BLOCK_WINDOW_MS).toISOString();
    const { data, error } = await deps.db.from("payout_executions").select("payout_request_id").eq("environment", deps.mode).eq("state", "failed").gte("failed_at", since).ilike("last_error", `${PLATFORM_PAYOUT_BLOCK}%`).limit(1);
    return !error && (data ?? []).length > 0;
  } catch { return false; }
}

export async function sendWithdrawal(id: string, sellerId: string, deps: SenderDeps): Promise<SendOutcome> {
  // Tester-only sending: another seller's withdrawal is left exactly as it is, before any read or provider call.
  if (!sellerMaySendNow(deps.onlySellers, sellerId)) return { id, outcome: "waiting", reason: "sender_limited_to_test_accounts" };
  const table = deps.mode === "live" ? "stripe_accounts" : "stripe_test_accounts";
  const { data: link } = await deps.db.from(table).select("stripe_account_id").eq("seller_id", sellerId).maybeSingle();
  const accountId = (link as { stripe_account_id?: string } | null)?.stripe_account_id;
  if (!accountId) { await note(deps, id, sellerId, "no_payout_account", false); return { id, outcome: "held", reason: "no_payout_account" }; }

  // The provider recently refused every bank payout until the platform confirms them: new withdrawals wait instead of
  // being refused one by one. One is tried again after the window, which also notices when the block is lifted.
  if (await platformRecentlyBlocked(deps)) { await note(deps, id, sellerId, "provider_confirmation_pending", false); return { id, outcome: "held", reason: "provider_confirmation_pending" }; }

  // Checks with the provider before anything is claimed: whose account, where it pays, and whether the money is there.
  const account = await deps.provider.accounts.retrieve(accountId);
  const dest = chooseDestination(account, sellerId, accountId);
  if (!dest.ok) { await note(deps, id, sellerId, dest.reason, dest.alert); return { id, outcome: "held", reason: dest.reason }; }

  // The destination about to be paid must be the one the seller confirmed for this withdrawal, on the same account.
  // No confirmation, or a destination changed since: nothing is sent and the Owner is alerted. Unreadable: it waits.
  {
    const { confirmedDestinationFor } = await import("./payoutDestination.server");
    const { destinationSendProblem } = await import("./payoutDestination");
    const confirmed = await confirmedDestinationFor(deps.db, id, sellerId);
    if (confirmed === "unreadable") { await note(deps, id, sellerId, "destination_confirmation_unreadable", false); return { id, outcome: "held", reason: "destination_confirmation_unreadable" }; }
    const problem = destinationSendProblem(confirmed, { account: accountId, destination: dest.destination, last4: dest.last4 });
    if (problem) { await note(deps, id, sellerId, problem, true); return { id, outcome: "held", reason: problem }; }
  }

  // A withdrawal with a fee attached is never sent until the Owner-approved way of collecting that fee is connected
  // (none is today, and no fee can be attached while every switch is off). An unreadable record also waits.
  const hold = await feeHold(deps, id);
  if (hold) { await note(deps, id, sellerId, hold, true); return { id, outcome: "held", reason: hold }; }

  type Plan = { outcome: string; reason?: string; reconcile_first?: boolean; idempotency_key: string; amount_cents: number; currency: string; account: string; destination: string; started_at: string };
  const peek = await deps.db.from("payout_requests").select("amount_cents,status").eq("id", id).maybeSingle();
  const amount = Number((peek.data as { amount_cents?: number } | null)?.amount_cents ?? 0);
  const fresh = (peek.data as { status?: string } | null)?.status === "requested";
  if (fresh) {
    const balance = await deps.provider.balance.retrieve({}, { stripeAccount: accountId });
    if (balance.livemode !== (deps.mode === "live")) throw new Error("The provider answered for a different environment. Nothing was sent.");
    const funds = providerBalanceDecision(balance, amount);
    if (funds !== "ok") {
      const reason = funds === "wait" ? "provider_funds_settling" : "provider_balance_short";
      await note(deps, id, sellerId, reason, funds === "short");
      return { id, outcome: "held", reason };
    }
  }

  const plan = await call<Plan>(deps.db, "withdrawal_begin", { _id: id, _environment: deps.mode, _account: accountId, _destination: dest.destination, _last4: dest.last4, _currency: "usd", _worker: deps.worker });
  if (plan.outcome !== "send") return { id, outcome: plan.outcome, ...(plan.reason ? { reason: plan.reason } : {}) };

  try {
    let payout: ProviderPayout | null = plan.reconcile_first ? await findExisting(deps, id, plan.account, plan.started_at) : null;
    payout ??= await deps.provider.payouts.create(
      { amount: plan.amount_cents, currency: plan.currency, destination: plan.destination, method: "standard", metadata: { payout_request_id: id, seller_id: sellerId } },
      { stripeAccount: plan.account, idempotencyKey: plan.idempotency_key },
    );
    const applied = await apply(deps, id, plan.account, payout, null);
    return { id, outcome: applied.outcome };
  } catch (e) {
    const c = classifyProviderError(e);
    if (c.kind === "refused") { await call(deps.db, "withdrawal_refused", { _id: id, _reason: c.message, _worker: deps.worker }); return { id, outcome: "refused", reason: c.message }; }
    await call(deps.db, "withdrawal_uncertain", { _id: id, _error: c.message, _worker: deps.worker });
    return { id, outcome: "uncertain", reason: c.message };
  }
}

/** Reads the payout from the provider and applies its current status. */
export async function confirmWithdrawal(id: string, deps: SenderDeps, eventId: string | null = null): Promise<SendOutcome> {
  const { data } = await deps.db.from("payout_executions").select("provider_account_id,provider_payout_id,environment").eq("payout_request_id", id).maybeSingle();
  const ex = data as { provider_account_id: string; provider_payout_id: string | null; environment: string } | null;
  if (!ex?.provider_payout_id || ex.environment !== deps.mode) return { id, outcome: "skip" };
  const payout = await deps.provider.payouts.retrieve(ex.provider_payout_id, {}, { stripeAccount: ex.provider_account_id });
  const applied = await apply(deps, id, ex.provider_account_id, payout, eventId);
  return { id, outcome: applied.outcome };
}

/**
 * A signed provider notice about a payout on a seller's account. The notice only says "look again": the payout is read
 * back from the provider on the account the notice names, and that answer is what gets applied.
 */
export async function applyPayoutNotice(event: { id: string; type: string; livemode: boolean; account?: string | null; data: { object: unknown } }, deps: SenderDeps): Promise<{ handled: boolean; outcome?: string }> {
  if (!event.type.startsWith("payout.") || !event.account || !/^acct_[A-Za-z0-9]+$/.test(event.account)) return { handled: false };
  if (event.livemode !== (deps.mode === "live")) return { handled: true, outcome: "wrong_environment" };
  const obj = event.data.object as { id?: string; metadata?: Record<string, string> | null };
  if (!obj?.id || !/^po_[A-Za-z0-9]+$/.test(obj.id)) return { handled: true, outcome: "ignored" };
  const cols = "payout_request_id,seller_id,provider_account_id";
  let { data } = await deps.db.from("payout_executions").select(cols).eq("provider_payout_id", obj.id).maybeSingle();
  const claimed = obj.metadata?.["payout_request_id"];
  if (!data && isRequestId(claimed)) ({ data } = await deps.db.from("payout_executions").select(cols).eq("payout_request_id", claimed).maybeSingle());
  const ex = data as { payout_request_id: string; seller_id: string; provider_account_id: string } | null;
  if (!ex) return { handled: true, outcome: "not_a_withdrawal" };
  const id = ex.payout_request_id;
  // A notice from any other account is never read or applied against this withdrawal.
  if (ex.provider_account_id !== event.account) { await note(deps, id, ex.seller_id, "notice_from_another_account", true); return { handled: true, outcome: "mismatch" }; }
  const payout = await deps.provider.payouts.retrieve(obj.id, {}, { stripeAccount: event.account });
  const applied = await apply(deps, id, event.account, payout, event.id);
  return { handled: true, outcome: applied.outcome };
}

/** One pass: new requests, interrupted sends, payouts awaiting the bank, and recently paid ones (a bank can return a payout days later). */
export async function runDueWithdrawals(deps: SenderDeps, limit = 20): Promise<SendOutcome[]> {
  const due = (await call<Array<{ payout_request_id: string; kind: string; seller_id: string }>>(deps.db, "withdrawal_due", { _limit: deps.onlySellers ? 100 : limit })) ?? [];
  const recent = await deps.db.from("payout_executions").select("payout_request_id").eq("state", "paid").eq("environment", deps.mode).gte("paid_at", new Date(Date.now() - 10 * 86400000).toISOString()).limit(200);
  const out: SendOutcome[] = [];
  for (const row of due) {
    try { out.push(row.kind === "confirm" ? await confirmWithdrawal(row.payout_request_id, deps) : await sendWithdrawal(row.payout_request_id, row.seller_id, deps)); }
    catch (e) { out.push({ id: row.payout_request_id, outcome: "error", reason: (e as Error).message.slice(0, 200) }); }
  }
  for (const row of ((recent.data as Array<{ payout_request_id: string }> | null) ?? [])) {
    try { const r = await confirmWithdrawal(row.payout_request_id, deps); if (r.outcome !== "unchanged") out.push(r); }
    catch (e) { out.push({ id: row.payout_request_id, outcome: "error", reason: (e as Error).message.slice(0, 200) }); }
  }
  return out;
}

/** Can these settings send anything now? False in tester-only sending with the switch off or an empty list. */
export const sendingOpen = (deps: SenderDeps | null): boolean => !!deps && (deps.onlySellers == null || deps.onlySellers.size > 0);

/** The sender for this request, or null when sending is switched off here. Fails closed on any doubt about the environment. */
export async function senderHere(worker: string): Promise<SenderDeps | null> {
  const { currentPaymentMode, getStripe } = await import("./paymentClients.server");
  let mode: "test" | "live" | null;
  try { mode = currentPaymentMode(); } catch { mode = null; }
  const scope = mode ? withdrawalSenderScope({ mode, backendUrl: process.env["SUPABASE_URL"], released: process.env[WITHDRAWAL_SENDER_SETTING] }) : "off";
  if (!mode || scope === "off") return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let onlySellers: ReadonlySet<string> | null = null;
  if (scope === "testers") {
    // Sending only while the Owner's production testing switch is on, and only for the accounts on the Owner's list.
    // With the switch off or an empty list nobody is paid (empty set), but payouts already sent are still confirmed.
    const { productionTestingEnabled } = await import("./productionTesting.server");
    const { loadControlledTestAccountList } = await import("./liveTestAccounts.server");
    const ids = (await productionTestingEnabled()) ? (await loadControlledTestAccountList()).split(",").filter(Boolean) : [];
    onlySellers = new Set(ids);
  }
  return { db: supabaseAdmin as unknown as WithdrawalDb, provider: getStripe() as unknown as WithdrawalProvider, mode, worker, onlySellers };
}

/** Records-only reconciliation; raises one alert a day while anything is out of line. */
export async function reconcileWithdrawalRecords(db: WithdrawalDb): Promise<{ clean: boolean; report: Record<string, unknown> }> {
  const report = await call<Record<string, unknown>>(db, "withdrawal_reconciliation_report", {});
  const problems = Object.entries(report ?? {}).filter(([, v]) => Array.isArray(v) && v.length > 0).map(([k, v]) => [k, (v as unknown[]).length]);
  if (problems.length) {
    const since = new Date(Date.now() - 20 * 3600000).toISOString();
    const { data: open } = await db.from("financial_integrity_alerts").select("id").eq("kind", "withdrawal_reconciliation").is("resolved_at", null).gte("created_at", since).limit(1);
    if (!(open as unknown[] | null)?.length) await db.from("financial_integrity_alerts").insert({ severity: "critical", kind: "withdrawal_reconciliation", details: { problems: Object.fromEntries(problems), report } });
  }
  return { clean: problems.length === 0, report: report ?? {} };
}
