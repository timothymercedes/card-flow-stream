import { useCallback, useEffect, useState } from 'react';
import { Rocket } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PromoCountdown } from '@/components/PromoCountdown';
import { tx, useTxLanguage } from '@/lib/phase2Text';

type Status = { eligible: boolean; reason: string | null; allowance: number; used: number; remaining: number; duration_minutes: number; active_until: string | null };
const reasonText = (reason: string | null) => {
  if (reason === 'unavailable') return tx('Only the host can use this boost.');
  if (reason === 'not_live') return tx('Start the show before boosting it.');
  if (reason === 'not_public') return tx('Only a public show can be boosted.');
  if (reason === 'not_approved') return tx('Approved seller status is required.');
  if (reason === 'active') return tx('Free boost running');
  if (reason === 'already_claimed') return tx('This show already used its weekly boost.');
  if (reason === 'week_used') return tx('Your weekly free show boost is used.');
  return tx('Boost unavailable');
};

/** Seller-controlled free show promotion. The database decides eligibility, weekly allowance and end time. */
export function FreeLiveShowBoost({ streamId }: { streamId: string }) {
  useTxLanguage();
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('live_show_free_boost_status', { _stream_id: streamId });
    if (error) { setFailed(true); return; }
    setFailed(false); setStatus(data as unknown as Status);
  }, [streamId]);
  useEffect(() => { void load(); }, [load]);

  async function claim() {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('claim_free_live_show_boost', { _stream_id: streamId });
    setBusy(false);
    if (error) { toast.error(error.message); await load(); return; }
    setOpen(false); toast.success(tx('Free show boost started')); await load();
  }

  const active = status?.active_until ?? null;
  return <>
    <div className="mt-2 rounded-lg bg-background/80 p-2 text-foreground ring-1 ring-border/60">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-bold"><Rocket className="size-3.5 text-gold" />{tx('Weekly free show boost')}</span>
        {active && <PromoCountdown endsAt={active} short />}
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">{failed ? tx('Boost status could not load.') : !status ? tx('Loading boost status…') : active ? tx('Returns to organic ranking when the countdown ends.') : tx('{{remaining}} of {{allowance}} remaining this week · resets Monday midnight Eastern', { remaining: status.remaining, allowance: status.allowance })}</p>
      <Button type="button" size="sm" variant="outline" className="mt-2 min-h-9 w-full" disabled={!status?.eligible || busy || failed} onClick={() => setOpen(true)} data-testid="free-show-boost-button">
        {active ? tx('Boost running') : status && !status.eligible ? reasonText(status.reason) : tx('Use free {{minutes}}-minute boost', { minutes: status?.duration_minutes ?? 60 })}
      </Button>
    </div>
    <Dialog open={open} onOpenChange={v => !busy && setOpen(v)}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{tx('Use your free show boost?')}</DialogTitle><DialogDescription>{tx('This public live show will rank below paid promotions and above organic shows for {{minutes}} minutes. It cannot be renewed automatically.', { minutes: status?.duration_minutes ?? 60 })}</DialogDescription></DialogHeader>
        <p className="text-sm text-muted-foreground">{tx('This uses one free boost from this week’s allowance of {{allowance}}. The livestream continues normally when it ends.', { allowance: status?.allowance ?? 1 })}</p>
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>{tx('Cancel')}</Button><Button disabled={busy} onClick={() => void claim()}>{busy ? tx('Starting…') : tx('Start free boost')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
