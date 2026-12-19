import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getFlexSummary } from '@/lib/flexSummary.functions';
import { flexDuration, flexMoney, flexRecapText, statText } from '@/lib/flexSummary';

/** What a Flex Live broadcast achieved, from saved records only. It never mentions sales, orders or Seller Hub. */
export function FlexSummaryCard({ streamId, share = false, className = '' }: { streamId: string; share?: boolean; className?: string }) {
  const load = useServerFn(getFlexSummary);
  const q = useQuery({ queryKey: ['flex-summary', streamId], queryFn: () => load({ data: { streamId } }), staleTime: 15_000, retry: 1 });
  if (q.isPending) return <div role="status" className={`pb-panel flex items-center gap-2 p-4 text-sm text-muted-foreground ${className}`}><Loader2 className="h-4 w-4 animate-spin" /> Loading your Flex summary…</div>;
  if (q.isError || !q.data) return <div role="alert" className={`pb-panel p-4 text-sm ${className}`}>Your Flex summary could not be loaded. <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>Try again</button></div>;
  const s = q.data;
  const cell = (label: string, value: string, note?: string) => <div className="min-w-0 rounded-xl bg-muted/50 p-3"><p className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-lg font-bold">{value}</p>{note && <p className="text-[11px] text-muted-foreground">{note}</p>}</div>;
  async function shareRecap() {
    const text = flexRecapText(s);
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: 'Flex Live recap', text });
      else { await navigator.clipboard.writeText(text); toast.success('Recap copied. Paste it anywhere you like.'); }
    } catch { /* the member closed the share sheet */ }
  }
  return <section aria-label="Flex summary" data-testid="flex-summary" className={`pb-panel p-4 ${className}`}>
    <h2 className="text-base font-bold">Flex summary</h2>
    <p className="truncate text-sm text-muted-foreground">{s.title}</p>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {cell('Broadcast duration', flexDuration(s.durationSeconds))}
      {cell('Unique viewers', statText(s.viewers))}
      {cell('Peak at one moment', statText(s.peakViewers))}
      {cell('New followers', statText(s.newFollowers), 'During the broadcast')}
      {cell('Guests', statText(s.guests), 'Joined on camera or microphone')}
      {cell('Shout Outs received', statText(s.shoutOutCount))}
      {cell('Shout Out earnings', flexMoney(s.shoutOutEarningsCents), 'Your share, paid Shout Outs only')}
      {cell('Reactions', statText(s.reactions))}
      {cell('Chat messages', statText(s.chatMessages), 'Public chat')}
      {s.promotion && cell('Promotion', `${s.promotion.count} paid`, `${flexMoney(s.promotion.paidCents)} · ${Math.round(s.promotion.seconds / 60)} min of promotion`)}
    </div>
    {share && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void shareRecap()}><Share2 /> Share Flex Recap</Button>}
  </section>;
}
