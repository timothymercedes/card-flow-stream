// Missed-scan recovery for every shipped order (server only). The signed carrier webhook stays the first source;
// this pass re-reads the carrier's own history for parcels still on their way and replays any scan the webhook
// did not deliver, through the same claim, so a scan is recorded, notified and counted for the payout wait once.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { carrierToken } from "./carrierTracking";
import { carrierEventKey, carrierTimeline, mapCarrierStatus, notifyCarrierEvent, type CarrierEntry, type LiveTrack } from "./teamLiveTracking.server";
import { runCarrierEvent, supabaseClaimStore, type ClaimStore } from "./carrierEventClaim.server";

type Db = SupabaseClient<any>;
/**
 * Scans read back from the carrier's own record. The name starts with "carrier" because the database starts the
 * 4-hour payout wait and keeps carrier ordering only for carrier sources; under the earlier name a delivery first
 * found by this pass was marked delivered without ever becoming payable.
 */
export const RECOVERY_SOURCE = "carrier_easypost_recovery";
export type RecoveryOrder = { id: string; tracking_number: string; carrier: string | null; shipped_at: string | null; label_transaction_id?: string | null };
export type RecoverySummary = { ok: boolean; skipped?: string; inFlight: number; checked: number; applied: number; known: number; failed: number; unsupported: number; unreachable: number; delayed: number };

export const RECOVERY_BATCH = 20;
export const DELAYED_AFTER_DAYS = 10;
const IN_FLIGHT = ["label_created", "shipped", "in_transit"] as const;

/** The key the signed webhook stores for a scan, so a webhook and a recovery read of one scan count once. */
export function webhookEventKey(tracking: string, metadata: string, e: CarrierEntry): string {
  return createHash("sha256").update([tracking, metadata, e.status || "UNKNOWN", e.status_date || "", e.status_details || "", "live"].join("|")).digest("hex");
}

const moment = (v: unknown) => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
export const scanId = (status: string | undefined | null, when: unknown) => { const t = moment(when); return t === null ? null : `${status || "UNKNOWN"}|${t}`; };

/** Carrier scans already on the order's history, whichever path recorded them. */
export async function recordedScans(db: Db, orderId: string): Promise<Set<string> | null> {
  const { data, error } = await db.from("shipment_events")
    .select("tracking_status, scan_a:raw->tracking_status->>status_date, scan_b:raw->>status_date")
    .eq("order_id", orderId).in("source", ["shippo_webhook", "shippo_recovery", "easypost_recovery", RECOVERY_SOURCE, "carrier_easypost"]).limit(500);
  if (error) return null;
  const out = new Set<string>();
  for (const r of (data ?? []) as unknown as { tracking_status: string | null; scan_a: string | null; scan_b: string | null }[]) {
    const id = scanId(r.tracking_status, r.scan_a ?? r.scan_b);
    if (id) out.add(id);
  }
  return out;
}

/** True when this scan is already on the order's history (used by the webhook so a late delivery never repeats a recovered scan). */
export async function scanAlreadyRecorded(db: Db, orderId: string, status: string, when: unknown): Promise<boolean> {
  try {
    const id = scanId(status, when);
    if (!id) return false;
    return (await recordedScans(db, orderId))?.has(id) === true;
  } catch { return false; }
}

/** Replays one order's carrier history, oldest first. Only the newest missed scan sends a notice, so catching up never floods a member. */
export async function recoverOrderTracking(db: Db, order: RecoveryOrder, track: LiveTrack, store: ClaimStore = supabaseClaimStore(db)): Promise<{ applied: number; known: number; failed: number }> {
  const seen = await recordedScans(db, order.id);
  if (!seen) return { applied: 0, known: 0, failed: 1 };
  const history = carrierTimeline(track);
  const pending: CarrierEntry[] = [];
  let known = 0;
  for (const e of history) {
    const id = scanId(e.status, e.status_date);
    const keys = [webhookEventKey(order.tracking_number, order.id, e), webhookEventKey(order.tracking_number, "", e), carrierEventKey(order.tracking_number, order.id, e)];
    let done = !!id && seen.has(id);
    for (const k of keys) { if (done) break; const p = await store.isProcessed(k); if (p === null) return { applied: 0, known, failed: 1 }; done = p; }
    if (done) known++; else pending.push(e);
  }
  let applied = 0, failed = 0;
  for (const [i, e] of pending.entries()) {
    let firstMovement = false;
    const newest = i === pending.length - 1;
    const r = await runCarrierEvent(store, webhookEventKey(order.tracking_number, order.id, e), order.id, e.status ?? "UNKNOWN", async () => {
      const before = await db.from("orders").select("first_scan_at, tracking_number").eq("id", order.id).single();
      // A label replaced since the read is never updated from the old number's scans.
      if (before.error || before.data?.tracking_number !== order.tracking_number) throw new Error("Order unavailable.");
      firstMovement = !before.data?.first_scan_at;
      const location = [e.location?.city, e.location?.state, e.location?.country].filter(Boolean).join(", ") || null;
      const mapped = mapCarrierStatus(e.status, !firstMovement);
      const raw = { ...e, eta: track.eta ?? null, recovered: true };
      const res = mapped
        ? await db.rpc("set_order_shipping_status", { _order_id: order.id, _status: mapped, _source: RECOVERY_SOURCE, _tracking_status: e.status, _location: location, _message: e.status_details || null, _raw: raw })
        : await db.from("shipment_events").insert({ order_id: order.id, source: RECOVERY_SOURCE, tracking_status: e.status, location, message: e.status_details || null, raw, occurred_at: e.status_date });
      if (res.error) throw new Error("Status update failed.");
    }, newest ? () => notifyCarrierEvent(db as never, order.id, e, firstMovement) : undefined);
    if (r === "applied") applied++; else if (r === "duplicate" || r === "busy") known++; else { failed++; break; } // keep order: stop at the first unfinished scan
  }
  return { applied, known, failed };
}

/** Which slice of the in-flight orders this run reads, so every parcel is visited in turn without a stored cursor. */
export function recoveryWindow(total: number, now: number, batch = RECOVERY_BATCH): { from: number; count: number } {
  if (total <= batch) return { from: 0, count: total };
  const slot = Math.floor(now / (5 * 60_000));
  return { from: (slot * batch) % total, count: batch };
}

export type TrackReader = (carrier: string, tracking: string, shipmentId?: string | null) => Promise<LiveTrack | null>;

/** Read an already purchased EasyPost shipment and its automatic tracker; never create paid trackers here. */
export function easyPostTrackReader(env: Record<string, string | undefined>): TrackReader {
  return async (carrier, tracking, shipmentId) => {
    if (!shipmentId || !/^shp_[a-z0-9]+$/i.test(shipmentId)) return null;
    const { easyPost } = await import("./easypost.server");
    const shipment = await easyPost<{ id: string; mode: string; tracking_code?: string; tracker?: { id?: string } }>(`/shipments/${encodeURIComponent(shipmentId)}`, undefined, env);
    if (!shipment.ok || shipment.body?.id !== shipmentId || shipment.body.mode !== "production" || shipment.body.tracking_code !== tracking || !shipment.body.tracker?.id) return null;
    const tracker = await easyPost<{ mode: string; tracking_code: string; estimated_delivery_date?: string; tracking_details?: { status: string; datetime: string; message?: string; tracking_location?: { city?: string; state?: string; country?: string } }[] }>(`/trackers/${encodeURIComponent(shipment.body.tracker.id)}`, undefined, env);
    if (!tracker.ok || tracker.body?.mode !== "production" || tracker.body.tracking_code !== tracking) return null;
    const statuses: Record<string, string> = { pre_transit: "PRE_TRANSIT", in_transit: "TRANSIT", out_for_delivery: "TRANSIT", available_for_pickup: "TRANSIT", delivered: "DELIVERED", return_to_sender: "RETURNED", failure: "FAILURE", error: "FAILURE" };
    const history: CarrierEntry[] = (tracker.body.tracking_details ?? []).flatMap(e => statuses[e.status] ? [{ status: statuses[e.status], status_date: e.datetime, status_details: e.message ?? "", location: e.tracking_location ?? null }] : []);
    return { test: false, carrier, tracking_number: tracking, transaction: shipmentId, eta: tracker.body.estimated_delivery_date ?? null, tracking_history: history };
  };
}

/** One recovery pass. Runs only with the genuine (live) carrier key on the app's own backend; test keys cannot read real parcels. */
export async function runTrackingRecovery(db: Db, env: Record<string, string | undefined>, opts: { now?: number; read?: TrackReader } = {}): Promise<RecoverySummary> {
  const empty = { inFlight: 0, checked: 0, applied: 0, known: 0, failed: 0, unsupported: 0, unreachable: 0, delayed: 0 };
  const { easyPostKey } = await import("./easypost.server");
  const key = easyPostKey(env);
  const now = opts.now ?? Date.now();
  const { data, error } = await db.from("orders").select("id, tracking_number, carrier, shipped_at,label_transaction_id")
    .not("tracking_number", "is", null).in("shipping_status", IN_FLIGHT as unknown as string[]).eq("payment_status", "paid")
    .gte("created_at", new Date(now - 60 * 86_400_000).toISOString()).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1000);
  if (error) return { ok: false, ...empty };
  const all = ((data ?? []) as RecoveryOrder[]).filter((o) => !!o.tracking_number?.trim());
  const delayed = all.filter((o) => { const t = moment(o.shipped_at); return t !== null && now - t > DELAYED_AFTER_DAYS * 86_400_000; }).length;
  // Parcels on their way and overdue ones are counted in every mode, so the Owner's page always has them.
  if (!opts.read && key?.mode !== "production") return { ok: true, skipped: "carrier service is not in live mode here", ...empty, inFlight: all.length, delayed };
  const read = opts.read ?? easyPostTrackReader(env);
  const w = recoveryWindow(all.length, now);
  const pick = Array.from({ length: w.count }, (_, i) => all[(w.from + i) % all.length]!);
  const sum = { ...empty, inFlight: all.length, delayed };
  const deadline = Date.now() + 40_000;
  for (let i = 0; i < pick.length && Date.now() < deadline; i += 5) {
    await Promise.all(pick.slice(i, i + 5).map(async (o) => {
      const token = carrierToken(o.carrier, o.tracking_number);
      if (!token) { sum.unsupported++; return; }
      const track = await read(token, o.tracking_number, o.label_transaction_id);
      if (!track) { sum.unreachable++; return; }
      // The carrier's record must be the genuine one for this exact number.
      if (track.test === true || track.tracking_number !== o.tracking_number) { sum.unreachable++; return; }
      sum.checked++;
      const r = await recoverOrderTracking(db, o, track);
      sum.applied += r.applied; sum.known += r.known; sum.failed += r.failed;
    }));
  }
  return { ok: sum.failed === 0, ...sum };
}
