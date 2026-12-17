// Inert outside Team Testing: this file refuses every backend but the Team Testing one, and its test shipment table is
// deliberately NOT part of this project, so each read below fails closed. Kept only because carrier notices share helpers here.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import type { Database } from "@/integrations/supabase/types";
import { assertLiveShippingEnvironment, LIVE_TEST_ORDER } from "./teamLiveShipping";
import { runCarrierEvent, supabaseClaimStore, type ClaimStore, type RunOutcome } from "./carrierEventClaim.server";

type Db = SupabaseClient<Database>;
export type CarrierEntry = { status?: string; status_date?: string; status_details?: string; substatus?: { code?: string } | null; location?: { city?: string; state?: string; country?: string } | null };
export type LiveTrack = { test?: boolean; carrier?: string; tracking_number?: string; transaction?: string; metadata?: string; eta?: string | null; tracking_status?: CarrierEntry; tracking_history?: CarrierEntry[] };

const sameMoment = (a: unknown, b: unknown) => typeof a === "string" && typeof b === "string" && Number.isFinite(Date.parse(a)) && Date.parse(a) === Date.parse(b);

/** Same key the webhook uses, so a webhook and a recovery read of one scan count once. */
export function carrierEventKey(tracking: string, metadata: string, e: CarrierEntry): string {
  // Times are normalised so the webhook's and the carrier history's spelling of one moment give one key.
  const t = Date.parse(e.status_date ?? "");
  const when = Number.isFinite(t) ? new Date(t).toISOString() : e.status_date || "";
  return createHash("sha256").update([tracking, metadata, e.status || "UNKNOWN", when, (e.status_details || "").trim(), "live"].join("|")).digest("hex");
}

export function mapCarrierStatus(s: string | undefined, hasFirstScan: boolean): string | null {
  switch (s) {
    case "PRE_TRANSIT": return "label_created";
    case "TRANSIT": return hasFirstScan ? "in_transit" : "shipped";
    case "DELIVERED": return "delivered";
    case "RETURNED": return "returned";
    case "FAILURE": return "delivery_failed";
    default: return null;
  }
}

/** Plain-language notice for a genuine scan, or null when nobody needs telling (pre-transit). */
export function carrierNotice(e: CarrierEntry, firstMovement: boolean): string | null {
  const sub = e.substatus?.code;
  if (e.status === "DELIVERED") return "was delivered";
  if (e.status === "FAILURE" || e.status === "RETURNED" || sub === "delivery_attempted" || sub === "address_issue" || sub === "package_held" || sub === "package_damaged" || sub === "package_lost") return `has a shipping problem: ${e.status_details || "check tracking"}`;
  if (e.status === "TRANSIT" && sub === "out_for_delivery") return "is out for delivery";
  if (e.status === "TRANSIT") return firstMovement ? "was accepted by the carrier" : "is in transit";
  return null;
}

async function liveTrack(tracking: string): Promise<LiveTrack> {
  const res = await fetch(`https://api.goshippo.com/tracks/usps/${encodeURIComponent(tracking)}/`, { headers: { Authorization: `ShippoToken ${process.env["SHIPPO_LIVE_API_KEY"]}` }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error("Genuine carrier scan unavailable.");
  return await res.json() as LiveTrack;
}

async function purchasedLabel(db: Db, orderId: string, tracking: string) {
  const row = await (db as any).from("team_live_shipments").select("purchase_state,tracking_number,transaction_id").eq("order_id", orderId).maybeSingle();
  if (row.error) throw new Error("Live shipment proof unavailable.");
  return row.data?.purchase_state === "purchased" && !!row.data.transaction_id && row.data.tracking_number === tracking ? row.data.transaction_id : null;
}

/** Signed/token-authenticated callbacks still require provider readback for the lone live exception. */
export async function verifiedSingleOrderCarrierEvent(db: Db, orderId: string, tracking: string, status: string, occurredAt: unknown): Promise<boolean> {
  if (orderId !== LIVE_TEST_ORDER) return false;
  assertLiveShippingEnvironment(process.env, orderId);
  const tx = await purchasedLabel(db, orderId, tracking);
  if (!tx || !occurredAt) return false;
  const actual = await liveTrack(tracking);
  if (actual.test === true || actual.carrier !== "usps" || actual.tracking_number !== tracking || actual.transaction !== tx) return false;
  // A later scan may already be current, so the event must appear anywhere in the carrier's own history.
  return [actual.tracking_status, ...(actual.tracking_history ?? [])].some((e) => e?.status === status && sameMoment(e.status_date, occurredAt));
}

/**
 * The order's own status step already tells the buyer "shipped" and "delivered" (database notice on the status change).
 * Returns that notice type for a scan that moved the status, so the same scan is not announced to the buyer twice.
 */
export function orderStepNoticeType(e: CarrierEntry, firstMovement: boolean): "order_delivered" | "order_shipped" | null {
  if (e.status === "DELIVERED") return "order_delivered";
  if (e.status === "TRANSIT" && firstMovement && e.substatus?.code !== "out_for_delivery") return "order_shipped";
  return null;
}

/** True when a notice of that type for this order reached the buyer within the window. */
export function buyerAlreadyTold(recent: { body: string | null; created_at: string }[], title: string | null, now: number, windowMs = 10 * 60_000): boolean {
  if (!title) return false;
  return recent.some((n) => !!n.body && n.body.includes(`"${title}"`) && now - Date.parse(n.created_at) <= windowMs && now - Date.parse(n.created_at) >= -60_000);
}

/** Buyer and seller notices; called only after the event key was claimed, so each scan notifies once. */
export async function notifyCarrierEvent(db: Db, orderId: string, e: CarrierEntry, firstMovement: boolean): Promise<void> {
  const what = carrierNotice(e, firstMovement);
  if (!what) return;
  const o = await db.from("orders").select("buyer_id,seller_id,title,order_number").eq("id", orderId).maybeSingle();
  if (o.error || !o.data) return;
  const label = `"${o.data.title ?? o.data.order_number ?? "Your order"}"`;
  let buyerTold = false;
  const stepType = orderStepNoticeType(e, firstMovement);
  if (o.data.buyer_id && stepType) {
    const recent = await db.from("notifications").select("body,created_at").eq("user_id", o.data.buyer_id).eq("type", stepType).order("created_at", { ascending: false }).limit(20);
    // A failed lookup never silences a notice: the buyer is told as before.
    buyerTold = !recent.error && buyerAlreadyTold((recent.data ?? []) as { body: string | null; created_at: string }[], o.data.title, Date.now());
  }
  const rows = [
    o.data.buyer_id && !buyerTold && { user_id: o.data.buyer_id, type: "shipping", body: `${label} ${what}.`, link: "/orders" },
    o.data.seller_id && { user_id: o.data.seller_id, type: "shipping", body: `Your sale ${label} ${what}.`, link: "/store" },
  ].filter(Boolean);
  if (rows.length) {
    const { error } = await db.from("notifications").insert(rows as never);
    if (error) console.error("[carrier-notice] insert failed", error.code);
  }
  // Buyer email for the same scan (once per scan; the member's Orders email switch decides).
  if (o.data.buyer_id) {
    const { sendEventEmail } = await import("./eventEmails.server");
    const delivered = e.status === "DELIVERED";
    await sendEventEmail(db, o.data.buyer_id, delivered ? "delivered" : "tracking_update", {
      eventId: `${orderId}-${e.status ?? "scan"}-${e.status_date ?? ""}`, headline: `${label} ${what}`.slice(0, 110), path: "/orders",
      ...(o.data.order_number ? { reference: String(o.data.order_number) } : {}),
    });
  }
}

/** Applies one genuine scan of the authorized order exactly once; a failed attempt stays retryable. */
export async function applyLiveCarrierEntry(db: Db, tracking: string, e: CarrierEntry, eta: string | null, source: "shippo_webhook" | "shippo_recovery", store: ClaimStore = supabaseClaimStore(db)): Promise<RunOutcome> {
  const key = carrierEventKey(tracking, LIVE_TEST_ORDER, e);
  let firstMovement = false;
  return runCarrierEvent(store, key, LIVE_TEST_ORDER, e.status ?? "UNKNOWN", async () => {
    const before = await db.from("orders").select("first_scan_at").eq("id", LIVE_TEST_ORDER).single();
    if (before.error) throw new Error("Order unavailable.");
    firstMovement = !before.data?.first_scan_at;
    const location = [e.location?.city, e.location?.state, e.location?.country].filter(Boolean).join(", ") || null;
    const mapped = mapCarrierStatus(e.status, !firstMovement);
    const r = mapped
      ? await db.rpc("set_order_shipping_status" as never, { _order_id: LIVE_TEST_ORDER, _status: mapped, _source: source, _tracking_status: e.status, _location: location, _message: e.status_details || null, _raw: { ...e, eta } } as never)
      : await db.from("shipment_events").insert({ order_id: LIVE_TEST_ORDER, source, tracking_status: e.status, location, message: e.status_details || null, raw: e, occurred_at: e.status_date } as never);
    if (r.error) throw new Error("Status update failed.");
  }, () => notifyCarrierEvent(db, LIVE_TEST_ORDER, e, firstMovement));
}

/** Missed-event recovery: replays every genuine scan of the authorized order, oldest first, through the same claim. */
export async function recoverLiveTestTracking(db: Db): Promise<{ applied: number; known: number; failed: number; status: string | null }> {
  assertLiveShippingEnvironment(process.env, LIVE_TEST_ORDER);
  const order = await db.from("orders").select("tracking_number").eq("id", LIVE_TEST_ORDER).maybeSingle();
  const tracking = order.data?.tracking_number;
  if (order.error || !tracking) throw new Error("Authorized order unavailable.");
  const tx = await purchasedLabel(db, LIVE_TEST_ORDER, tracking);
  if (!tx) throw new Error("Purchased label unavailable.");
  const actual = await liveTrack(tracking);
  if (actual.test === true || actual.carrier !== "usps" || actual.tracking_number !== tracking || actual.transaction !== tx) throw new Error("Carrier record does not match the label.");
  const history = carrierTimeline(actual);
  let applied = 0, known = 0, failed = 0;
  for (const e of history) {
    const r = await applyLiveCarrierEntry(db, tracking, e, actual.eta ?? null, "shippo_recovery");
    if (r === "applied") applied++; else if (r === "duplicate") known++; else { failed++; break; } // keep order: stop at the first unfinished scan
  }
  return { applied, known, failed, status: actual.tracking_status?.status ?? null };
}

/** The carrier's history plus its current status, deduplicated by moment and oldest first. */
export function carrierTimeline(actual: LiveTrack): CarrierEntry[] {
  const history = (actual.tracking_history ?? []).filter((h) => !!h.status_date);
  const cur = actual.tracking_status;
  if (cur?.status_date && !history.some((h) => h.status === cur.status && sameMoment(h.status_date, cur.status_date))) history.push(cur);
  return history.sort((a, b) => Date.parse(a.status_date ?? "") - Date.parse(b.status_date ?? ""));
}
