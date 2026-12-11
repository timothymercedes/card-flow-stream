import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Reads the Owner's vehicle switch. Anything but a clear "on" (including a failed read) means locked. */
export async function readVehicleSalesOpen(): Promise<boolean> {
  // The step is not in the generated types until the vehicle-lock package is applied.
  const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('vehicle_marketplace_state');
  if (error || !data || typeof data !== 'object') return false;
  return (data as { enabled?: unknown }).enabled === true;
}

/** True only when the Owner has opened vehicle sales. Locked while loading. */
export function useVehicleSales(): boolean {
  const q = useQuery({ queryKey: ['vehicle-sales-open'], queryFn: readVehicleSalesOpen, staleTime: 60_000, retry: false });
  return q.data === true;
}
