/**
 * Sends an approved commission credit (VIP weekly credit, staff credit) to the seller's payout account so it can be
 * withdrawn. One transfer per credit from PullBid Live's own balance, found again by its group before any retry, and
 * counted only after the provider confirms it. Database steps: release-candidates/vip-credit-payable.
 * Off for real money until the Owner sets SELLER_CREDIT_FUNDING_RELEASED; isolated test data may always run it in test mode.
 */
import { classifyProviderError } from "@/lib/withdrawalExecution";

export const CREDIT_FUNDING_RELEASE_SETTING = "SELLER_CREDIT_FUNDING_RELEASED";
export type CreditTransfer = { id: string; amount: number; currency: string; destination: string | { id: string } | null; livemode: boolean; reversed?: boolean; amount_reversed?: number };
export interface CreditProvider {
  transfers: {
    create(p: { amount: number; currency: string; destination: string; transfer_group: string; description: string; metadata: Record<string, string> }, o: { idempotencyKey: string }): Promise<CreditTransfer>;
    list(p: { transfer_group: string; limit: number }): Promise<{ data: CreditTransfer[] }>;
    createReversal?(id: string, p: { amount: number; metadata: Record<string, string> }, o: { idempotencyKey: string }): Promise<{ id: string; amount: number }>;
  };
}
export interface CreditDb { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> }
export type CreditDeps = { db: CreditDb; provider: CreditProvider; mode: "test" | "live"; worker: string };
export type CreditOutcome = { outcome: "funded" | "held" | "review" | "skip" | "refused" | "uncertain"; reason?: string; transferId?: string };

async function call<T>(db: CreditDb, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await db.rpc(fn, args);
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
const dest = (t: CreditTransfer) => (typeof t.destination === "string" ? t.destination : t.destination?.id ?? "");

export async function sendSellerCredit(adjustmentId: string, account: string, deps: CreditDeps): Promise<CreditOutcome> {
  const b = await call<Record<string, any>>(deps.db, "credit_fund_begin", { _adjustment: adjustmentId, _environment: deps.mode, _account: account, _worker: deps.worker });
  if (b["outcome"] === "done") return { outcome: "funded", transferId: String(b["transfer_id"]) };
  if (b["outcome"] !== "send") return { outcome: b["outcome"] === "held" ? "held" : b["outcome"] === "review" ? "review" : "skip", reason: String(b["reason"] ?? "") };
  const group = `seller-credit:${adjustmentId}`;
  try {
    // Before any retry, look for the transfer the provider may already hold for this credit.
    let t: CreditTransfer | undefined = (await deps.provider.transfers.list({ transfer_group: group, limit: 5 })).data[0];
    if (!t) {
      t = await deps.provider.transfers.create(
        { amount: Number(b["amount_cents"]), currency: "usd", destination: String(b["account"]), transfer_group: group, description: "Seller commission credit", metadata: { kind: "seller_commission_credit", adjustment_id: adjustmentId, seller_id: String(b["seller_id"]) } },
        { idempotencyKey: String(b["idempotency_key"]) },
      );
    }
    const c = await call<Record<string, any>>(deps.db, "credit_fund_confirm", { _adjustment: adjustmentId, _transfer_id: t.id, _amount_cents: t.amount - (t.amount_reversed ?? 0), _account: dest(t), _livemode: t.livemode });
    if (c["mismatch"]) return { outcome: "skip", reason: "needs_review" };
    return { outcome: "funded", transferId: t.id };
  } catch (e) {
    const c = classifyProviderError(e);
    await call(deps.db, "credit_fund_failed", { _adjustment: adjustmentId, _error: c.message, _certain: c.kind === "refused" });
    return { outcome: c.kind, reason: c.message };
  }
}

/** Takes back the part of a sent credit the seller has not withdrawn (for example after a refund of a credited order). Provider first, then the record. */
export async function takeBackSellerCredit(adjustmentId: string, transferId: string, amountCents: number, reason: string, deps: CreditDeps, key?: string): Promise<{ reversalId: string }> {
  if (!deps.provider.transfers.createReversal) throw new Error("This payment client cannot take a credit back");
  const r = await deps.provider.transfers.createReversal(transferId, { amount: amountCents, metadata: { kind: "seller_commission_credit_reversal", adjustment_id: adjustmentId } }, { idempotencyKey: key ?? `seller-credit-reversal:${adjustmentId}:${amountCents}` });
  await call(deps.db, "credit_fund_reversed", { _adjustment: adjustmentId, _reversal_id: r.id, _amount_cents: r.amount, _reason: reason });
  return { reversalId: r.id };
}

/** The payment client and mode allowed to send credits here, or null when it is switched off. */
export async function creditSenderHere(worker: string): Promise<CreditDeps | null> {
  const { teamTestBackend } = await import("@/lib/teamTestEnvironment");
  const { currentPaymentMode, getStripe, getTestStripe } = await import("@/lib/paymentClients.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const mode = currentPaymentMode();
  const wrap = (s: any): CreditProvider => ({ transfers: { create: (p, o) => s.transfers.create(p, o), list: (p) => s.transfers.list(p), createReversal: (id, p, o) => s.transfers.createReversal(id, p, o) } });
  if (mode === "test") return teamTestBackend(process.env) ? { db: supabaseAdmin as unknown as CreditDb, provider: wrap(getTestStripe()), mode: "test", worker } : null;
  if (process.env[CREDIT_FUNDING_RELEASE_SETTING] !== "true") return null;
  return { db: supabaseAdmin as unknown as CreditDb, provider: wrap(getStripe()), mode: "live", worker };
}

export const AUTOMATIC_TAKE_BACK_REASON = "Automatic: a refund or dispute after this credit was sent lowered what the week earns";
/**
 * Sent VIP credits are compared with what their week earns now. When a refund or dispute lowered it, the part of the
 * excess the seller has not withdrawn is taken back at the provider, once; any part already withdrawn is only recorded
 * for staff review (no debt is created here). Repeat-safe: the key names the amount already taken back.
 */
export async function reconcileSentCredits(deps: CreditDeps): Promise<{ checked: number; takenBackCents: number; forReviewCents: number }> {
  const db = deps.db as any;
  const { data: funds } = await db.from("seller_credit_funds").select("id,adjustment_id,review_id,seller_id,amount_cents,paid_out_cents,reversed_cents,transfer_id,state,environment").in("state", ["funded", "reversed"]).eq("environment", deps.mode).not("review_id", "is", null).limit(500);
  let takenBackCents = 0, forReviewCents = 0;
  for (const f of (funds ?? []) as any[]) {
    const due = Number(await call<number>(deps.db, "vip_credit_due_now", { _review: f.review_id }));
    const kept = Number(f.amount_cents) - Number(f.reversed_cents);
    const excess = kept - due;
    if (!(excess > 0) || !f.transfer_id) continue;
    const takeable = Math.min(excess, Number(f.amount_cents) - Number(f.paid_out_cents) - Number(f.reversed_cents));
    try {
      if (takeable > 0) { await takeBackSellerCredit(f.adjustment_id, f.transfer_id, takeable, AUTOMATIC_TAKE_BACK_REASON, deps, `seller-credit-auto:${f.adjustment_id}:${f.reversed_cents}:${takeable}`); takenBackCents += takeable; }
      const left = excess - Math.max(0, takeable);
      if (left > 0) {
        const { data: seen } = await db.from("seller_credit_fund_events").select("id").eq("fund_id", f.id).eq("event", "withdrawn_excess_review").eq("amount_cents", left).limit(1);
        if (!seen?.length) await db.from("seller_credit_fund_events").insert({ fund_id: f.id, adjustment_id: f.adjustment_id, seller_id: f.seller_id, event: "withdrawn_excess_review", amount_cents: left, details: { due_now_cents: due, note: "Already withdrawn by the seller; staff decide." } });
        forReviewCents += left;
      }
    } catch (e) { console.error("credit reconcile failed", f.adjustment_id, (e as Error).message); }
  }
  return { checked: (funds ?? []).length, takenBackCents, forReviewCents };
}
