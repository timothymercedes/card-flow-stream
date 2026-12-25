import { useRealtimeChannel } from "@/lib/realtime";
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2 } from 'lucide-react';
import { getShowSummary } from '@/lib/liveShowSummary.functions';
import { formatDuration, money } from '@/lib/liveShowSummary';

/** What a show achieved, from saved records only. Figures that are not recorded show a dash. */
export function ShowSummaryCard({ streamId, className = '' }: { streamId: string; className?: string }) {
  const load = useServerFn(getShowSummary);
  const q = useQuery({ queryKey: ['show-summary', streamId], queryFn: () => load({ data: { streamId } }), staleTime: 15_000, retry: 1 });
  useRealtimeChannel({ name: `show-summary-orders-${streamId}` }, ch => ch.on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `stream_id=eq.${streamId}` }, () => void q.refetch()));
  if (q.isPending) return <div role="status" className={`pb-panel flex items-center gap-2 p-4 text-sm text-muted-foreground ${className}`}><Loader2 className="h-4 w-4 animate-spin" /> Loading your show summary…</div>;
  if (q.isError || !q.data) return <div role="alert" className={`pb-panel p-4 text-sm ${className}`}>The show summary could not be loaded. Your orders are safe in the Seller Hub. <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>Try again</button></div>;
  const s = q.data;
  const cell = (label: string, value: string, note?: string) => <div className="min-w-0 rounded-xl bg-muted/50 p-3"><p className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-0.5 truncate text-lg font-bold">{value}</p>{note && <p className="text-[11px] text-muted-foreground">{note}</p>}</div>;
  const count = (n: number | null) => (n == null ? '—' : String(n));
  return <section aria-label="Show summary" className={`pb-panel p-4 ${className}`}>
    <h2 className="text-base font-bold">Show summary</h2>
    <p className="truncate text-sm text-muted-foreground">{s.title}</p>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {!s.flex && cell('Sales', String(s.orders), `${s.items} item${s.items === 1 ? '' : 's'}`)}
      {!s.flex && cell('Gross', money(s.grossCents))}
      {!s.flex && cell('Fees (estimate)', money(s.feesCents))}
      {!s.flex && cell('Net (estimate)', money(s.netCents), 'Final after payment and delivery')}
      {!s.flex && cell('Recorded wins', String(s.totalWins))}
      {!s.flex && cell('Processing / authorized', String(s.processingPayments))}
      {!s.flex && cell('Closed unpaid wins', String(s.expiredWins))}
      {!s.flex && cell('Cancelled / refunded', String(s.cancelledWins))}
      {!s.flex && cell('Awaiting payment', String(s.pendingPayments))}
      {!s.flex && cell('To ship', String(s.toShip))}
      {cell('Shout Outs', money(s.tipsCents), s.tipCount ? `${s.tipCount} Shout Out${s.tipCount === 1 ? '' : 's'}` : undefined)}
      {cell('Duration', formatDuration(s.durationSeconds))}
      {cell('Viewers', count(s.viewers), s.viewers == null ? 'Not recorded for this show' : 'Signed-in members')}
      {cell('Most at one time', count(s.peakViewers), s.peakViewers == null ? 'Not recorded for this show' : undefined)}
      {cell('New followers', count(s.newFollowers), 'During the show')}
    </div>
  </section>;
}
