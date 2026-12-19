// Unpaid live auction wins expire 30 minutes after their show ends (Owner rule, Dec 19 2026). Server only.
// Off until the Owner sets UNPAID_WIN_EXPIRY_RELEASED to exactly "true". An order is closed only after the payment
// provider confirms that nothing was paid and nothing is being processed; any doubt leaves the order as it is.
// Activation is additionally blocked until atomic recovery and payment-retry coordination are installed.
import type { SupabaseClient } from "@supabase/supabase-js";
import { UNPAID_WIN_EXPIRY_SETTING, unpaidWinState, winCanExpire } from "./unpaidWin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;
export type ExpiryCloser = (buyerId: string, orderId: string, intentId: string | null, nowMs: number) => Promise<{ ok: true } | { ok: false; code: string }>;
export type ExpiryResult = { enabled: boolean; checked: number; expired: number; kept: number; skipped: { orderId: string; why: string }[] };

export const unpaidWinExpiryOn = (env: Record<string, string | undefined>) => env[UNPAID_WIN_EXPIRY_SETTING] === "true";

export async function expireUnpaidWins(db: Db, opts: { env?: Record<string, string | undefined>; nowMs?: number; close?: ExpiryCloser; limit?: number } = {}): Promise<ExpiryResult> {
  const env = opts.env ?? process.env, nowMs = opts.nowMs ?? Date.now();
  const out: ExpiryResult = { enabled: unpaidWinExpiryOn(env), checked: 0, expired: 0, kept: 0, skipped: [] };
  if (!out.enabled) return out;
  const { data: rows, error } = await db.from("orders")
    .select("id, buyer_id, seller_id, stream_id, title, status, payment_status, stripe_payment_intent_id")
    .not("stream_id", "is", null).in("payment_status", ["awaiting_payment", "failed"]).not("status", "in", "(cancelled,canceled,refunded)")
    .order("created_at", { ascending: true }).limit(opts.limit ?? 100);
  if (error) throw new Error("Unpaid wins could not be read.");
  const wins = (rows ?? []).filter(winCanExpire);
  const showIds = [...new Set(wins.map((o) => String(o.stream_id)))];
  const ended = new Map<string, string | null>();
  if (showIds.length) {
    const { data: shows, error: showError } = await db.from("live_streams").select("id, ended_at, title").in("id", showIds);
    if (showError) throw new Error("Shows could not be read.");
    for (const s of shows ?? []) ended.set(String(s.id), (s.ended_at as string | null) ?? null);
  }
  for (const o of wins) {
    out.checked++;
    if (unpaidWinState(ended.get(String(o.stream_id)), nowMs) !== "expired") { out.kept++; continue; }
    // Fail closed even if someone sets the release flag: expiry needs a database-owned
    // recovery transaction shared with payment retry, queue return, strikes and notices.
    // Separate writes cannot guarantee those outcomes or prevent a charge racing cancellation.
    out.skipped.push({ orderId: String(o.id), why: "atomic_recovery_not_installed" });
  }
  return out;
}
