import type { SupabaseClient } from '@supabase/supabase-js';

/** Join immutable per-order commission allocations; a zero placeholder on orders never wins over a real allocation. */
export async function attachSellerCommission(db: SupabaseClient<any, any, any>, orders: any[], sellerId: string) {
  if (!orders.length) return orders;
  const result = await db.from('seller_commission_allocations').select('order_id,commission_cents').eq('seller_id', sellerId).in('order_id', orders.map(order => order.id));
  if (result.error) throw new Error('Commission records could not be loaded.');
  const amounts = new Map((result.data ?? []).map(row => [row.order_id, Number(row.commission_cents)]));
  return orders.map(order => amounts.has(order.id) ? { ...order, platform_fee_cents: amounts.get(order.id) } : order);
}
