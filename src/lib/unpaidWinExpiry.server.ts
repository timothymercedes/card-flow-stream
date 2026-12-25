// Unpaid live auction wins expire when their show officially ends (Owner rule, Dec 25 2026). Server only.
// Off until the Owner sets UNPAID_WIN_EXPIRY_RELEASED to exactly "true". An order is closed only after the payment
// provider confirms that nothing was paid and nothing is being processed; any doubt leaves the order as it is.
// Nothing is closed until the database recovery step is installed and a card-processor check is supplied by the
// caller; unknown payment outcomes always stay open for reconciliation.
import type { SupabaseClient } from "@supabase/supabase-js";
import { UNPAID_WIN_EXPIRY_SETTING, unpaidWinState, winCanExpire } from "./unpaidWin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;
export type ExpiryCloser = (buyerId: string, orderId: string, intentId: string | null, nowMs: number) => Promise<{ ok: true } | { ok: false; code: string }>;
export type ExpiryResult = { enabled: boolean; installed: boolean; checked: number; expired: number; itemsReturned: number; kept: number; skipped: { orderId: string; why: string }[] };

const RECOVERY_RPC = "expire_unpaid_live_win";
/** True only when the database recovery step answers. Asking without the processor's all-clear changes nothing. */
async function recoveryInstalled(db: Db): Promise<boolean> {
  if (typeof (db as { rpc?: unknown }).rpc !== "function") return false;
  try {
    const { data, error } = await db.rpc(RECOVERY_RPC, { _order_id: "00000000-0000-0000-0000-000000000000", _provider_clear: false });
    return !error && (data as { why?: string } | null)?.why === "provider_unconfirmed";
  } catch { return false; }
}

export const unpaidWinExpiryOn = (env: Record<string, string | undefined>) => env[UNPAID_WIN_EXPIRY_SETTING] === "true";

export async function expireUnpaidWins(db: Db, opts: { env?: Record<string, string | undefined>; nowMs?: number; close?: ExpiryCloser; limit?: number; streamId?: string } = {}): Promise<ExpiryResult> {
  const env = opts.env ?? process.env, nowMs = opts.nowMs ?? Date.now();
  const out: ExpiryResult = { enabled: unpaidWinExpiryOn(env), installed: false, checked: 0, expired: 0, itemsReturned: 0, kept: 0, skipped: [] };
  if (!out.enabled) return out;
  let query = db.from("orders")
    .select("id, buyer_id, seller_id, stream_id, title, status, payment_status, stripe_payment_intent_id")
    .not("stream_id", "is", null).in("payment_status", ["awaiting_payment", "failed"]).not("status", "in", "(cancelled,canceled,refunded)")
    .order("created_at", { ascending: true }).order('id', { ascending: true });
  if (opts.streamId) query = query.eq('stream_id',opts.streamId);
  const { data: rows, error } = await query.limit(opts.limit ?? 100);
  if (error) throw new Error("Unpaid wins could not be read.");
  const wins = (rows ?? []).filter(winCanExpire);
  const showIds = [...new Set(wins.map((o) => String(o.stream_id)))];
  const ended = new Map<string, string | null>();
  if (showIds.length) {
    const { data: shows, error: showError } = await db.from("live_streams").select("id, ended_at, title").in("id", showIds);
    if (showError) throw new Error("Shows could not be read.");
    for (const s of shows ?? []) ended.set(String(s.id), (s.ended_at as string | null) ?? null);
  }
  let installed: boolean | null = null;
  for (const o of wins) {
    out.checked++;
    if (unpaidWinState(ended.get(String(o.stream_id)), nowMs) !== "expired") { out.kept++; continue; }
    // Three things must all be true before an order is closed, and each failure leaves the order exactly as it is:
    // 1. the database recovery step is installed (release-candidates/unpaid-win-recovery): it closes the order,
    //    returns the queued item, records the strike and writes the notices in one transaction;
    // 2. the card processor confirmed that nothing was paid and nothing is processing for this order;
    // 3. the database agrees the win is still unpaid, its show officially ended and no charge is in progress.
    if (installed === null) installed = await recoveryInstalled(db);
    out.installed = installed;
    if (!installed) { out.skipped.push({ orderId: String(o.id), why: "atomic_recovery_not_installed" }); continue; }
    if (!opts.close) { out.skipped.push({ orderId: String(o.id), why: "provider_check_not_configured" }); continue; }
    const closed = await opts.close(String(o.buyer_id), String(o.id), (o.stripe_payment_intent_id as string | null) ?? null, nowMs).catch(() => ({ ok: false as const, code: "provider_error" }));
    if (!closed.ok) { out.skipped.push({ orderId: String(o.id), why: closed.code }); continue; }
    const { data, error: rpcError } = await db.rpc(RECOVERY_RPC, { _order_id: o.id, _provider_clear: true });
    const answer = data as { ok?: boolean; why?: string; item_returned?: boolean } | null;
    if (rpcError || !answer?.ok) { out.skipped.push({ orderId: String(o.id), why: answer?.why ?? "recovery_failed" }); continue; }
    out.expired++;
    if (answer.item_returned) out.itemsReturned++;
  }
  return out;
}
