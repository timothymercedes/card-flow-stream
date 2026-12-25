import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
export const getSellerPerformance = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await (context.supabase.rpc as any)('seller_management_metrics');
  if (r.error || !r.data || typeof r.data !== 'object') return { available: false as const, metrics: null };
  const value = r.data as Record<string,unknown>;
  const metric = (k: string) => typeof value[k] === 'number' && Number.isFinite(value[k]) ? value[k] as number : null;
  return { available: true as const, metrics: { rating: metric('rating'), communication: metric('communication'), completion: metric('completion'), cancellation: metric('cancellation'), onTime: metric('onTime') } };
});
