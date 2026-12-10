import type { SupabaseClient } from "@supabase/supabase-js";
import { pickupRefusalMessage, type PickupConfirmResult, type PickupInfo } from "./pickupHandoff";

const MESSAGES: Array<[RegExp, string]> = [
  [/not a local pickup/i, "This order isn't a local pickup."],
  [/not paid/i, "This order isn't paid, so it can't be handed over."],
  [/order not found/i, "Order not found."],
];

function friendly(message: string | undefined): string {
  for (const [re, text] of MESSAGES) if (re.test(message || "")) return text;
  return "Couldn't confirm the pickup. Please try again.";
}

/** PGRST202 = the pickup steps are not in the database yet; 42501 = they were switched off. Screens then show nothing. */
const notReady = (code: string | undefined) => code === "PGRST202" || code === "42501";

/** Pickup details for the caller's own orders. The code is only ever returned to the buyer. */
export async function readPickupHandoffs(db: SupabaseClient, userId: string, orderIds: string[]): Promise<PickupInfo[]> {
  if (!orderIds.length) return [];
  const { data, error } = await (db as any).rpc("pickup_handoff_status", { _user: userId, _order_ids: orderIds });
  if (error) {
    if (!notReady(error.code)) console.error("[pickup] status failed", error.code, error.message);
    return [];
  }
  return ((data ?? []) as any[]).map((r) => ({
    orderId: String(r.order_id), role: r.role === "buyer" ? "buyer" : "seller",
    code: r.role === "buyer" && typeof r.code === "string" ? r.code : null,
    pickedUpAt: r.picked_up_at ?? null, lockedUntil: r.locked_until ?? null,
  }));
}

/** Seller enters the buyer's code; the database counts wrong tries and completes the order once. */
export async function confirmPickupHandoff(db: SupabaseClient, sellerId: string, orderId: string, code: string, nowMs: number): Promise<PickupConfirmResult> {
  const { data, error } = await (db as any).rpc("confirm_pickup_handoff", { _order_id: orderId, _seller: sellerId, _code: code });
  if (error) {
    if (notReady(error.code)) return { ok: false, unavailable: true };
    console.error("[pickup] confirm failed", error.code, error.message);
    return { ok: false, unavailable: false, error: friendly(error.message) };
  }
  const d = (data ?? {}) as { ok?: boolean; already?: boolean; reason?: string; attempts_left?: number; locked_until?: string };
  if (d.ok) return { ok: true, already: !!d.already };
  return { ok: false, unavailable: false, error: pickupRefusalMessage(d, nowMs) };
}
