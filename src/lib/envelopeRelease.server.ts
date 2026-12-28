import type { SupabaseClient } from "@supabase/supabase-js";

export type EnvelopeResult =
  | { ok: true; already: boolean; releaseAt: string | null }
  /** The payout system does not have the envelope rule yet; the caller keeps the earlier behaviour. */
  | { ok: false; unavailable: true }
  | { ok: false; unavailable: false; error: string };

const MESSAGES: Array<[RegExp, string]> = [
  [/need tracked shipping/i, "Orders of $20 or more must ship with tracking."],
  [/already has tracked shipping/i, "This order already has tracked shipping."],
  [/not paid/i, "This order isn't paid, so it can't be marked."],
  [/not mailed/i, "The seller hasn't mailed this order as an untracked envelope."],
  [/order not found/i, "Order not found."],
];

function friendly(message: string | undefined): string {
  for (const [re, text] of MESSAGES) if (re.test(message || "")) return text;
  return "Couldn't update the order. Please try again.";
}

async function call(db: SupabaseClient, fn: string, args: Record<string, string>): Promise<EnvelopeResult> {
  const { data, error } = await (db as any).rpc(fn, args);
  if (error) {
    // PGRST202 = function not in the database yet.
    if (error.code === "PGRST202") return { ok: false, unavailable: true };
    console.error(`[envelope] ${fn} failed`, error.code, error.message);
    return { ok: false, unavailable: false, error: friendly(error.message) };
  }
  const d = (data ?? {}) as { already?: boolean; release_at?: string | null };
  return { ok: true, already: !!d.already, releaseAt: d.release_at ?? null };
}

/** Seller mailed an untracked envelope: the database records the time and starts the 14-day release. */
export const markEnvelopeMailed = (db: SupabaseClient, sellerId: string, orderId: string) =>
  call(db, "mark_envelope_mailed", { _order_id: orderId, _seller: sellerId });

/** Buyer confirms receipt through the deployed rule. The four-hour correction is an isolated candidate until approved. */
export const confirmEnvelopeReceived = (db: SupabaseClient, buyerId: string, orderId: string) =>
  call(db, "confirm_envelope_received", { _order_id: orderId, _buyer: buyerId });
