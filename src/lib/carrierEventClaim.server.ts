// Durable claim for carrier tracking events. A claim only reserves an event while it is processed:
// it counts as done once processed_at is set, a failed attempt is released at once, and a claim
// left behind by a crashed attempt is taken over after STALE_CLAIM_MS, so no scan is blocked forever.
import type { SupabaseClient } from "@supabase/supabase-js";

export const STALE_CLAIM_MS = 2 * 60 * 1000;
export type ClaimOutcome = "claimed" | "duplicate" | "busy" | "error";
export type RunOutcome = "applied" | "duplicate" | "busy" | "failed";

export interface ClaimStore {
  insert(key: string, orderId: string | null, status: string): Promise<"ok" | "exists" | "error">;
  isProcessed(key: string): Promise<boolean | null>;
  /** Re-claims an unfinished event whose claim is older than staleBefore; true when this caller now holds it. */
  takeover(key: string, staleBefore: string): Promise<boolean | null>;
  /** Marks done; true only for the caller that set processed_at, so follow-up notices run once. */
  finish(key: string): Promise<boolean | null>;
  /** Releases a failed attempt so the next delivery or recovery run retries it immediately. */
  fail(key: string, reason: string): Promise<void>;
}

export async function claimCarrierEvent(store: ClaimStore, key: string, orderId: string | null, status: string, now = Date.now()): Promise<ClaimOutcome> {
  const ins = await store.insert(key, orderId, status);
  if (ins === "ok") return "claimed";
  if (ins === "error") return "error";
  const done = await store.isProcessed(key);
  if (done === null) return "error";
  if (done) return "duplicate";
  const took = await store.takeover(key, new Date(now - STALE_CLAIM_MS).toISOString());
  if (took === null) return "error";
  return took ? "claimed" : "busy";
}

/** Claim → work → mark done → after (notices). Work errors release the claim and report "failed". */
export async function runCarrierEvent(store: ClaimStore, key: string, orderId: string | null, status: string, work: () => Promise<void>, after?: () => Promise<void>): Promise<RunOutcome> {
  const claim = await claimCarrierEvent(store, key, orderId, status);
  if (claim === "duplicate" || claim === "busy") return claim;
  if (claim === "error") return "failed";
  try { await work(); } catch (e) {
    await store.fail(key, e instanceof Error ? e.message.slice(0, 200) : "processing failed");
    return "failed";
  }
  const first = await store.finish(key);
  if (first === null) return "failed";
  if (first && after) { try { await after(); } catch (e) { console.error("[carrier-event] follow-up failed", e instanceof Error ? e.message : "error"); } }
  return "applied";
}

export function supabaseClaimStore(db: SupabaseClient<any>): ClaimStore {
  const t = () => db.from("shippo_webhook_events");
  return {
    async insert(key, orderId, status) {
      const { error } = await t().insert({ event_key: key, order_id: orderId, tracking_status: status, processed_at: null });
      if (!error) return "ok";
      if (error.code === "23505") return "exists";
      console.error("[carrier-event] claim failed", error.code);
      return "error";
    },
    async isProcessed(key) {
      const { data, error } = await t().select("processed_at").eq("event_key", key).maybeSingle();
      if (error) return null;
      return !!(data as { processed_at: string | null } | null)?.processed_at;
    },
    async takeover(key, staleBefore) {
      const cur = await t().select("attempts").eq("event_key", key).maybeSingle();
      if (cur.error) return null;
      const attempts = Number((cur.data as { attempts?: number } | null)?.attempts ?? 1) + 1;
      const { data, error } = await t().update({ claimed_at: new Date().toISOString(), attempts }).eq("event_key", key).is("processed_at", null).lt("claimed_at", staleBefore).select("event_key");
      if (error) return null;
      return (data ?? []).length > 0;
    },
    async finish(key) {
      const { data, error } = await t().update({ processed_at: new Date().toISOString(), last_error: null }).eq("event_key", key).is("processed_at", null).select("event_key");
      if (error) return null;
      return (data ?? []).length > 0;
    },
    async fail(key, reason) {
      const { error } = await t().update({ claimed_at: new Date(0).toISOString(), last_error: reason }).eq("event_key", key).is("processed_at", null);
      if (error) console.error("[carrier-event] release failed", error.code);
    },
  };
}
