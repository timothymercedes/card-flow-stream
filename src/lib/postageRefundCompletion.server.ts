// Only called after a provider confirms SUCCESS. History and address snapshots remain untouched.
type Db = any;
export async function releaseConfirmedTrackedRefund(db: Db, orderId: string, transactionId: string) {
  const r = await db.from('orders').update({ label_refund_status: 'SUCCESS', tracking_number: null, tracking_url: null, label_url: null, carrier: null,
    label_transaction_id: null, label_purchased_at: null, label_purchase_started_at: null, shipping_status: 'pending_shipment' })
    .eq('id', orderId).eq('label_transaction_id', transactionId).is('first_scan_at', null);
  if (r.error) throw new Error('Confirmed label refund needs reconciliation; replacement postage stays blocked.');
}
export async function releaseConfirmedEnvelopeRefund(db: Db, shipmentId: string) {
  const sources = ['easypost_envelope_attempt','easypost_envelope_postage','easypost_envelope_refund'];
  const found = await db.from('shipment_events').select('order_id').in('source', sources).eq('raw->>shipment_id', shipmentId).limit(1000);
  if (found.error) throw new Error('The refunded envelope orders could not be read.');
  const ids = [...new Set((found.data ?? []).map((r: {order_id: string}) => r.order_id))] as string[];
  for (const id of ids) {
    const [latest, saved] = await Promise.all([
      db.from('shipment_events').select('source,raw').eq('order_id',id).in('source',sources).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle(),
      db.from('orders').select('id,label_purchase_started_at,tracking_number,first_scan_at').eq('id',id).maybeSingle(),
    ]);
    if (latest.error || saved.error) throw new Error('The refunded envelope could not be checked.');
    // A delayed duplicate confirmation never releases a new envelope or a tracked replacement.
    if (latest.data?.raw?.shipment_id !== shipmentId || !saved.data || saved.data.tracking_number || saved.data.first_scan_at) continue;
    if (!(latest.data.source === 'easypost_envelope_refund' && latest.data.raw.status === 'SUCCESS')) {
      const event = await db.from('shipment_events').insert({order_id:id,source:'easypost_envelope_refund',message:'Unused letter postage refund confirmed.',raw:{provider:'easypost',shipment_id:shipmentId,status:'SUCCESS'}});
      if (event.error) throw new Error('Confirmed envelope refund could not be recorded; replacement postage stays blocked.');
    }
    if (saved.data.label_purchase_started_at) {
      const r = await db.from('orders').update({label_purchase_started_at:null}).eq('id',id).eq('label_purchase_started_at',saved.data.label_purchase_started_at).is('tracking_number',null).is('first_scan_at',null);
      if (r.error) throw new Error('Confirmed envelope refund needs reconciliation; replacement postage stays blocked.');
    }
  }
}
