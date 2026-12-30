/** Return labels have their own tracking records; they never reuse the outbound order's tracking state. */
import { completeOrderReturnRefund } from "./orderReturnRefund.server";

type Db = any;
const missing = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""));

export async function findOrderReturnForShipment(db: Db, shipmentId: string): Promise<{ id: string } | null> {
  const { data, error } = await db.from("order_returns").select("id").eq("label_shipment_id", shipmentId).maybeSingle();
  if (error) { if (missing(error)) return null; throw error; }
  return data ?? null;
}

/** Called only after the route has verified EasyPost's own delivery record. */
export async function applyOrderReturnTracking(db: Db, input: { shipmentId: string; tracking: string; status: string; occurredAt: string }): Promise<{ id: string | null }> {
  const { data: id, error } = await db.rpc("record_order_return_tracking", { _shipment: input.shipmentId, _tracking: input.tracking, _status: input.status, _occurred_at: input.occurredAt });
  if (error) throw error;
  if (input.status === "delivered" && id) {
    const refund = await completeOrderReturnRefund(db, id);
    if (!refund.ok) throw new Error(refund.error);
  }
  return { id: id ?? null };
}

/** Re-read open return labels when a signed carrier notice was missed. No paid tracker is created. */
export async function recoverOrderReturnTracking(db: Db, env: Record<string, string | undefined>, opts: { read?: (carrier: string, tracking: string, shipmentId?: string | null) => Promise<any>; limit?: number } = {}): Promise<{ ok: boolean; checked: number; applied: number; failed: number; skipped?: string }> {
  const { easyPostKey } = await import("./easypost.server");
  if (!opts.read && easyPostKey(env)?.mode !== "production") return { ok: true, checked: 0, applied: 0, failed: 0, skipped: "carrier service is not in live mode here" };
  const { data, error } = await db.from("order_returns").select("id,label_shipment_id,label_tracking_number,status,return_delivered_at").in("status", ["label_ready", "in_transit", "delivered", "refund_pending"]).not("label_shipment_id", "is", null).not("label_tracking_number", "is", null).order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(opts.limit ?? 50);
  if (error) { if (missing(error)) return { ok: true, checked: 0, applied: 0, failed: 0, skipped: "returns are not installed" }; throw error; }
  const read = opts.read ?? (await import("./trackingRecovery.server")).easyPostTrackReader(env);
  let checked = 0, applied = 0, failed = 0;
  for (const row of (data ?? []) as any[]) {
    try {
      if (["delivered", "refund_pending"].includes(row.status) && row.return_delivered_at) {
        checked++;
        const refund = await completeOrderReturnRefund(db, row.id);
        if (!refund.ok) throw new Error(refund.error);
        applied++;
        continue;
      }
      const track = await read("usps", row.label_tracking_number, row.label_shipment_id);
      if (!track || track.test === true || track.tracking_number !== row.label_tracking_number) continue;
      checked++;
      const history = Array.isArray(track.tracking_history) ? track.tracking_history : [];
      const delivered = [...history].reverse().find((e: any) => e?.status === "DELIVERED" && e?.status_date);
      const movement = [...history].reverse().find((e: any) => e?.status === "TRANSIT" && e?.status_date);
      const event = delivered ?? movement;
      if (!event) continue;
      await applyOrderReturnTracking(db, { shipmentId: row.label_shipment_id, tracking: row.label_tracking_number, status: delivered ? "delivered" : "in_transit", occurredAt: new Date(event.status_date).toISOString() });
      applied++;
    } catch { failed++; }
  }
  return { ok: failed === 0, checked, applied, failed };
}
