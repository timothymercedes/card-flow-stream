import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/hooks/useAuth';
import { FlexSummaryCard } from '@/components/flex/FlexSummaryCard';
import { listFlexBroadcasts } from '@/lib/flexSummary.functions';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export const Route = createFileRoute('/flex-insights')({
  head: () => ({ meta: [
    { title: 'Flex Insights — PullBid Live' },
    { name: 'description', content: 'See how your Flex Live broadcasts went: viewers, followers, guests, Shout Outs, reactions and chat.' },
    { property: 'og:title', content: 'Flex Insights — PullBid Live' },
    { property: 'og:description', content: 'Viewers, followers, guests, Shout Outs, reactions and chat for your Flex Live broadcasts.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: FlexInsights,
});

function FlexInsights() {
  useTxLanguage();
  const { user, loading } = useAuth();
  const list = useServerFn(listFlexBroadcasts);
  const q = useQuery({ queryKey: ['flex-broadcasts', user?.id], queryFn: () => list(), enabled: !!user, staleTime: 30_000 });
  const [picked, setPicked] = useState<string | null>(null);
  if (loading) return <AppShell><p role="status" className="p-8 text-center text-muted-foreground">{tx("Loading your broadcasts…")}</p></AppShell>;
  if (!user) return <AppShell><div className="mx-auto max-w-md p-8 text-center"><p className="mb-4">{tx("Sign in to see your Flex Insights.")}</p><Link to="/auth" search={{ returnTo: '/flex-insights' }} className="font-semibold text-primary underline">{tx("Sign in")}</Link></div></AppShell>;
  const rows = q.data ?? [];
  const current = picked ?? rows[0]?.id ?? null;
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : tx('Not started'));
  return <AppShell>
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <header>
        <h1 className="text-2xl font-black">{tx("Flex Insights")}</h1>
        <p className="text-sm text-muted-foreground">{tx("How your Flex Live broadcasts went. Flex Live is for sharing, not selling, so there are no sales here.")}</p>
      </header>
      {q.isPending && <p role="status" className="text-sm text-muted-foreground">{tx("Loading your broadcasts…")}</p>}
      {q.isError && <p role="alert" className="text-sm">{tx("Your broadcasts could not be loaded.")} <button type="button" className="font-semibold text-primary underline" onClick={() => void q.refetch()}>{tx("Try again")}</button></p>}
      {q.isSuccess && !rows.length && <div className="pb-panel p-6 text-center text-sm"><p className="font-bold">{tx("No Flex broadcasts yet.")}</p><p className="mt-1 text-muted-foreground">{tx("Your figures appear here after your first Flex Live.")}</p><Link to="/feed" className="mt-3 inline-block font-semibold text-primary underline">{tx("Return to Community")}</Link></div>}
      {rows.length > 0 && <div className="grid gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <ul aria-label={tx("Your Flex broadcasts")} className="max-h-[60dvh] space-y-1.5 overflow-y-auto">
          {rows.map((r) => <li key={r.id}><button type="button" aria-pressed={current === r.id} onClick={() => setPicked(r.id)} className={`w-full rounded-xl px-3 py-2 text-left ${current === r.id ? 'bg-primary text-primary-foreground' : 'bg-muted/50 hover:bg-muted'}`}><span className="block truncate text-sm font-bold">{r.title}</span><span className="block truncate text-xs opacity-80">{when(r.startedAt)}{r.status === 'live' ? ` · ${tx('Live now')}` : ''}</span></button></li>)}
        </ul>
        {current && <FlexSummaryCard key={current} streamId={current} share />}
      </div>}
    </main>
  </AppShell>;
}
