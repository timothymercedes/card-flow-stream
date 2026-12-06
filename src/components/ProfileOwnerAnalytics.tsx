import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, FileText, UserPlus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { profileActivitySeries, PROFILE_ANALYTICS_RANGES, type ProfileAnalyticsRange } from '@/lib/profileAnalytics';

/**
 * Private analytics for the profile owner only. It is rendered solely inside the owner's own editor,
 * and reads only the signed-in member's own follower rows and their own posts.
 */
export function ProfileOwnerAnalytics({ ownerId, postDates }: { ownerId: string; postDates: string[] }) {
  const [range, setRange] = useState<ProfileAnalyticsRange>(30);
  const followers = useQuery({
    queryKey: ['profile-owner-analytics', ownerId, range], staleTime: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - range * 86_400_000).toISOString();
      const result = await supabase.from('follows').select('created_at').eq('followee_id', ownerId).gte('created_at', since).order('created_at').limit(5000);
      if (result.error) throw new Error('Follower history is unavailable.');
      return (result.data ?? []).map(row => row.created_at);
    },
  });
  const now = useMemo(() => Date.now(), [range, followers.dataUpdatedAt]);
  const followerSeries = followers.data ? profileActivitySeries(followers.data, range, now) : null;
  const postSeries = profileActivitySeries(postDates, range, now);
  return (
    <section className="pb-panel mb-6 p-4 sm:p-5" aria-label="Profile analytics" data-testid="profile-owner-analytics">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-highlight/12 text-highlight ring-1 ring-highlight/30"><BarChart3 className="h-5 w-5" /></span>
          <div className="min-w-0"><p className="text-lg font-black leading-tight">Profile analytics</p><p className="text-xs text-muted-foreground">Private — only you can see this.</p></div>
        </div>
        <div role="group" aria-label="Date range" className="flex gap-2">
          {PROFILE_ANALYTICS_RANGES.map(days => <button key={days} type="button" aria-pressed={range === days} onClick={() => setRange(days)} className="pb-chip">Last {days} days</button>)}
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <AnalyticsCard icon={UserPlus} label="New followers" series={followerSeries} state={followers.isPending ? 'Loading…' : followers.isError ? 'Unavailable' : null} stroke="var(--primary)" />
        <AnalyticsCard icon={FileText} label="Posts published" series={postSeries} state={null} stroke="var(--highlight)" />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Profile views and reaction totals are not tracked yet, so they are not shown here.</p>
    </section>
  );
}

function AnalyticsCard({ icon: Icon, label, series, state, stroke }: { icon: typeof UserPlus; label: string; series: number[] | null; state: string | null; stroke: string }) {
  const total = series?.reduce((sum, n) => sum + n, 0) ?? null;
  const max = Math.max(1, ...(series ?? [0]));
  const points = (series ?? []).map((n, i, all) => `${all.length > 1 ? (i / (all.length - 1)) * 100 : 0},${30 - (n / max) * 26}`).join(' ');
  return (
    <div className="rounded-xl border border-border bg-background/40 p-4">
      <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground"><Icon className="h-3.5 w-3.5" />{label}</p>
      <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-4">
        <p className="text-3xl font-black tabular-nums" aria-label={total === null ? `${label} ${state ?? 'unavailable'}` : undefined}>{total ?? '—'}</p>
        {series && total ? (
          <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-12 w-full" role="img" aria-label={`${label} per day`}>
            <polyline points={points} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
        ) : <p className="pb-1 text-right text-xs text-muted-foreground">{state ?? 'No activity in this period'}</p>}
      </div>
    </div>
  );
}
