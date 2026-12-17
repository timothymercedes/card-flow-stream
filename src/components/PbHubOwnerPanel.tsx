import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { getPbHubOwnerStatus, setPbHubLaunch } from '@/lib/pbHubLaunch.functions';
import { PB_HUB_DEFERRED_REQUIREMENTS, pbHubCanActivate } from '@/lib/pbHubLaunch';
import { PbStoreProductManager } from './PbStoreProductManager';
import { AddPbStoreProductDialog } from './AddPbStoreProductDialog';
import { Button } from './ui/button';
import { useState } from 'react';
export function PbHubOwnerPanel() {
  const { user } = useAuth(); const read = useServerFn(getPbHubOwnerStatus), save = useServerFn(setPbHubLaunch); const qc = useQueryClient();
  const [add, setAdd] = useState(false);
  const q = useQuery({ queryKey: ['pb-hub-owner', user?.id], queryFn: () => read(), enabled: !!user, retry: false, gcTime: 0 });
  const mutation = useMutation({ mutationFn: (enabled: boolean) => save({ data: { enabled } }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['pb-hub-owner'] }); void qc.invalidateQueries({ queryKey: ['pb-hub-public'] }); } });
  if (q.isError) return <p role="alert">PB Store management requires the Owner and their personal code.</p>;
  if (!q.data) return <p role="status">Checking private PB Store access…</p>;
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8"><h1 className="text-3xl font-black">PB Store · Phase 2</h1><section className="pb-panel space-y-4 p-6"><p className="font-semibold">Public shopping: {q.data.enabled ? 'Active' : 'Off — Coming Soon'}</p><p className="text-sm text-muted-foreground">Inventory, separate payment configuration and fulfillment are deferred. Existing development and records are preserved.</p>
    <ul className="list-inside list-disc text-sm">{PB_HUB_DEFERRED_REQUIREMENTS.map(x => <li key={x}>{x}</li>)}</ul>
    <p className="text-sm">Phase 2 configuration: {q.data.phase2Ready ? 'Approved' : 'Not approved'} · Stocked inventory: {q.data.stocked ? 'Present — final availability checked at activation' : 'Required'}</p>
    <Button disabled={mutation.isPending || (!q.data.enabled && !pbHubCanActivate(q.data))} onClick={() => mutation.mutate(!q.data.enabled)}>{q.data.enabled ? 'Close public PB Store' : 'Activate PB Store'}</Button>
    {!q.data.phase2Ready && <p className="text-xs text-muted-foreground">Activation stays disabled until trusted Phase 2 configuration is approved. This control does not configure Stripe.</p>}
    {mutation.isError && <p role="alert">{mutation.error.message}</p>}</section>
    <Button variant="outline" onClick={() => setAdd(true)}>Add private inventory</Button><AddPbStoreProductDialog open={add} onOpenChange={setAdd} /><PbStoreProductManager />
  </main>;
}
