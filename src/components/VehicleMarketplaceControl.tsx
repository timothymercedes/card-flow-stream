import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Lock, Unlock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { VEHICLE_COMING_SOON, VEHICLE_SUBCATEGORIES } from '@/lib/vehicleLock';
import { ComingSoonBadge } from '@/components/VehicleComingSoon';

type OwnerState = { enabled: boolean; reason: string | null; changed_at: string | null; vehicle_listings: number; vehicle_orders: number; history: { enabled: boolean; reason: string; changed_at: string }[] };
const CONFIRM = 'ACTIVATE VEHICLES';
// The steps are not in the generated types until the vehicle-lock package is applied.
const rpc = supabase.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

/**
 * Owner-only control for the Temporary Automotive Vehicle Lock. The database decides who the Owner is and
 * holds the switch; this panel only shows it. Administrators see the status, never the switch.
 */
export function VehicleMarketplaceControl({ userId }: { userId: string }) {
  const client = useQueryClient();
  const owner = useQuery({ queryKey: ['vehicle-control-owner', userId], queryFn: async () => {
    const { data } = await supabase.from('user_roles').select('role').eq('user_id', userId);
    return (data ?? []).some(r => String(r.role) === 'owner');
  } });
  const state = useQuery({ queryKey: ['vehicle-control-state', userId], enabled: owner.data === true, retry: false, queryFn: async (): Promise<OwnerState | 'missing'> => {
    const { data, error } = await rpc('owner_vehicle_marketplace_state');
    if (error) { if (error.code === 'PGRST202' || /could not find|does not exist/i.test(error.message)) return 'missing'; throw new Error(error.message); }
    return data as OwnerState;
  } });
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const s = state.data && state.data !== 'missing' ? state.data : null;
  const on = !!s?.enabled;

  async function change(enabled: boolean) {
    setBusy(true);
    const { error } = await rpc('owner_set_vehicle_marketplace', { _enabled: enabled, _reason: reason, _confirm: enabled ? confirm : null });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(enabled ? 'Vehicle sales are now open' : 'Vehicle sales are locked');
    setReason(''); setConfirm('');
    void client.invalidateQueries({ queryKey: ['vehicle-control-state'] });
    void client.invalidateQueries({ queryKey: ['vehicle-sales-open'] });
  }

  return <section aria-label="Vehicle marketplace control" className="rounded-2xl border border-[#d4af37]/40 bg-black p-4 text-white sm:p-5">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-black text-[#f3dc8a]">Vehicle marketplace</h2>
        <p className="mt-1 text-xs text-white/70">Complete vehicles ({VEHICLE_SUBCATEGORIES.join(', ')}) are locked everywhere. Parts and accessories are not affected.</p>
      </div>
      {on ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300"><Unlock aria-hidden="true" className="h-3.5 w-3.5" />Open</span> : <ComingSoonBadge />}
    </div>
    {owner.data === false && <p className="mt-3 text-xs text-white/70">Only the Owner can change this. Vehicle sales stay locked until the Owner activates them.</p>}
    {owner.data && state.isLoading && <p className="mt-3 text-xs text-white/70">Loading…</p>}
    {owner.data && state.isError && <p role="alert" className="mt-3 text-xs text-red-300">The control could not be read. Vehicle sales stay locked.</p>}
    {owner.data && state.data === 'missing' && <p className="mt-3 text-xs text-white/80">Vehicles are locked on every screen. The database protection for this lock is prepared and tested but has not been switched on yet, so this switch is not available. Vehicle sales cannot be opened from here.</p>}
    {owner.data && s && <div className="mt-4 space-y-4">
      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
        <div className="rounded-xl bg-white/5 p-3"><dt className="text-white/60">Vehicle listings on record</dt><dd className="mt-1 text-lg font-bold">{s.vehicle_listings}</dd></div>
        <div className="rounded-xl bg-white/5 p-3"><dt className="text-white/60">Orders for those listings</dt><dd className="mt-1 text-lg font-bold">{s.vehicle_orders}</dd></div>
        <div className="col-span-2 rounded-xl bg-white/5 p-3 sm:col-span-1"><dt className="text-white/60">Last change</dt><dd className="mt-1 font-semibold">{s.changed_at ? new Date(s.changed_at).toLocaleString() : 'Never changed'}</dd></div>
      </dl>
      <p className="text-xs text-white/60">Records are kept. Existing orders can still be shipped, refunded or disputed while the lock is on.</p>
      <label className="block text-xs text-white/80">Reason (kept in the history, at least 10 characters)
        <textarea aria-label="Reason for the change" rows={2} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="mt-1 w-full rounded-lg bg-white/10 px-3 py-2 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]" />
      </label>
      {on ? <button type="button" disabled={busy || reason.trim().length < 10} onClick={() => change(false)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#d4af37] px-4 text-sm font-bold text-black disabled:opacity-50"><Lock aria-hidden="true" className="h-4 w-4" />Lock vehicle sales</button>
        : <div className="space-y-2 rounded-xl border border-white/15 p-3">
          <p className="text-xs text-white/80">Opening vehicle sales lets sellers list, and buyers bid on, offer on and buy complete vehicles. Nothing opens automatically. To open them, type <strong>{CONFIRM}</strong>.</p>
          <input aria-label={`Type ${CONFIRM} to confirm`} value={confirm} onChange={e => setConfirm(e.target.value)} className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]" />
          <button type="button" disabled={busy || confirm !== CONFIRM || reason.trim().length < 10} onClick={() => change(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d4af37]/60 px-4 text-sm font-bold text-[#f3dc8a] disabled:opacity-50"><Unlock aria-hidden="true" className="h-4 w-4" />Open vehicle sales</button>
        </div>}
      {s.history.length > 0 && <div><h3 className="text-xs font-bold uppercase tracking-wide text-white/60">History</h3>
        <ul className="mt-2 space-y-1 text-xs text-white/80">{s.history.map((h, i) => <li key={i}>{new Date(h.changed_at).toLocaleString()} · {h.enabled ? 'Opened' : 'Locked'} · {h.reason}</li>)}</ul></div>}
    </div>}
    <p className="mt-4 text-[11px] text-white/50">Shoppers see: “{VEHICLE_COMING_SOON.title}”.</p>
  </section>;
}
