import { easyPost, easyPostKey } from './easypost.server';
/** Confirm a purchased shipment's automatic tracker, without buying postage or creating a billable tracker. */
export async function existingEasyPostTracking(shipmentId: string | null | undefined, tracking: string): Promise<boolean> {
  if (easyPostKey(process.env)?.mode !== 'production' || !shipmentId || !/^shp_[a-z0-9]+$/i.test(shipmentId)) return false;
  const r = await easyPost<{ id: string; mode: string; tracking_code?: string; tracker?: { id?: string } }>(`/shipments/${encodeURIComponent(shipmentId)}`);
  return r.ok && r.body?.mode === 'production' && r.body.id === shipmentId && r.body.tracking_code === tracking && !!r.body.tracker?.id;
}
