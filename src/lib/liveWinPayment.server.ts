import type { SupabaseClient } from '@supabase/supabase-js';
import { liveWinPayable } from './unpaidWin';
/** Prefer the serialized guard. Compatibility is used only for a confirmed missing new function, never outage. */
export async function claimLiveWinPayment(db: SupabaseClient<any, any, any>, orderId: string, buyerId: string): Promise<boolean> {
  try {
    const r = await db.rpc('claim_live_win_payment_v2', { _order_id: orderId, _buyer_id: buyerId });
    if (!r.error) return r.data === true;
    if (!['PGRST202','42883'].includes(r.error.code)) return false;
    // Until the reviewed database update is applied, retain existing in-show payments without widening access.
    const order = await db.from('orders').select('stream_id,buyer_id,payment_status,status').eq('id',orderId).eq('buyer_id',buyerId).maybeSingle();
    if (order.error || !order.data?.stream_id || order.data.buyer_id !== buyerId || !['awaiting_payment','failed'].includes(order.data.payment_status) || ['cancelled','canceled','refunded'].includes(order.data.status)) return false;
    const show = await db.from('live_streams').select('status,ended_at').eq('id',order.data.stream_id).maybeSingle();
    if (show.error || !liveWinPayable(show.data)) return false;
    const legacy = await db.rpc('claim_live_win_payment', { _order_id:orderId,_buyer_id:buyerId });
    if (legacy.error || legacy.data !== true) return false;
    // Check again after the legacy claim; the fully atomic End-vs-charge protection needs the v2 migration.
    const current = await db.from('live_streams').select('status,ended_at').eq('id',order.data.stream_id).maybeSingle();
    return !current.error && liveWinPayable(current.data);
  } catch { return false; }
}
