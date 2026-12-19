import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getFlexSummary } from '@/lib/flexSummary.functions';
import { flexDuration, flexMoney, flexRecapText, statText } from '@/lib/flexSummary';
import { tx } from '@/lib/phase2Text';

/** What a Flex Live broadcast achieved, from saved records only. It never mentions sales, orders or Seller Hub. */
export function FlexSummaryCard({ streamId, share = false, className = '' }: { streamId: string; share?: boolean; className?: string }) {
  const load = useServerFn(getFlexSummary);
  const q = useQuery({ queryKey: ['flex-summary', streamId], queryFn: () => load({ data: { streamId } }), staleTime: 15_000, retry: 1 });
  if (q.isPending) return <div role="status" className={`pb-panel flex items-center gap-2 p-4 text-sm text-muted-foreground ${className}`}><Loader2 className="h-4 w-4 animate-spin" /> {tx('Loading your Flex summary…')}</div>;
  if (q.isError || !q.data) return <div role="alert" className={`pb-panel p-4 text-sm ${className}`}>{tx('Your Flex summary could not be loaded.')} <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>{tx("Try again")}</button></div>;
  const s = q.data;
  const cell = (label: string, value: string, note?: string) => <div className="min-w-0 rounded-xl bg-muted/50 p-3"><p className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-lg font-bold">{value}</p>{note && <p className="text-[11px] text-muted-foreground">{note}</p>}</div>;
  async function shareRecap() {
    const text = flexRecapText(s);
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: tx("Flex Live recap"), text });
      else { await navigator.clipboard.writeText(text); toast.success(tx("Recap copied. Paste it anywhere you like.")); }
    } catch { /* the member closed the share sheet */ }
  }
  return <section aria-label={tx("Flex summary")} data-testid="flex-summary" className={`pb-panel p-4 ${className}`}>
    <h2 className="text-base font-bold">{tx("Flex summary")}</h2>
    <p className="truncate text-sm text-muted-foreground">{s.title}</p>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {cell(tx("Broadcast duration"), flexDuration(s.durationSeconds))}
      {cell(tx("Unique viewers"), statText(s.viewers), s.viewers == null ? undefined : tx("Signed-in members"))}
      {cell(tx("Peak at one moment"), statText(s.peakViewers))}
      {cell(tx("New followers"), statText(s.newFollowers), tx("During the broadcast"))}
      {cell(tx("Guests"), statText(s.guests), tx("Joined on camera or microphone"))}
      {cell(tx("Shout Outs received"), statText(s.shoutOutCount))}
      {cell(tx("Shout Out earnings"), flexMoney(s.shoutOutEarningsCents), tx("Your share, paid Shout Outs only"))}
      {cell(tx("Reactions"), statText(s.reactions))}
      {cell(tx("Chat messages"), statText(s.chatMessages), tx("Public chat"))}
      {s.promotion && cell(tx("Promotion"), tx('{{count}} paid', { count: s.promotion.count }), tx('{{amount}} · {{minutes}} min of promotion', { amount: flexMoney(s.promotion.paidCents), minutes: Math.round(s.promotion.seconds / 60) }))}
    </div>
    {share && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void shareRecap()}><Share2 /> {tx('Share Flex Recap')}</Button>}
  </section>;
}
