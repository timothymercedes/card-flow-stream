import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Radio, Star, Store, Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { interestLabels, ratingSummary, upcomingShows } from '@/lib/profileAbout';
import { tx, useTxLanguage } from '@/lib/phase2Text';

type Props = {
  userId: string;
  username: string;
  hasStore: boolean;
  shopName?: string | null;
  joined?: string | null;
  /** Saved interests are private to the account: pass them only on the owner's own view. */
  ownerInterests?: readonly string[];
};

/** About extras built only from records any visitor may already read: store reviews and public shows. */
export function ProfileAboutExtras({ userId, username, hasStore, shopName, joined, ownerInterests }: Props) {
  const language = useTxLanguage();
  const query = useQuery({
    queryKey: ['profile-about', userId],
    staleTime: 60_000,
    queryFn: async () => {
      const [reviews, live, shows] = await Promise.all([
        supabase.from('seller_reviews').select('rating').eq('seller_id', userId).limit(1000),
        supabase.from('live_streams').select('id,title').eq('seller_id', userId).eq('status', 'live').eq('is_private', false).eq('is_demo', false).order('started_at', { ascending: false }).limit(1),
        supabase.from('scheduled_shows').select('id,title,scheduled_for').eq('seller_id', userId).gt('scheduled_for', new Date().toISOString()).order('scheduled_for', { ascending: true }).limit(3),
      ]);
      if (reviews.error || live.error || shows.error) throw new Error('unavailable');
      return { rating: ratingSummary(reviews.data ?? []), live: live.data?.[0] ?? null, shows: upcomingShows(shows.data ?? [], Date.now()) };
    },
  });
  const date = (value: string, withTime = false) => new Date(value).toLocaleString(language, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { year: 'numeric', month: 'long' });
  const labels = ownerInterests ? interestLabels(ownerInterests) : [];
  const data = query.data;
  const card = 'min-w-0 rounded-xl border border-border bg-card/60 p-4';
  const heading = 'mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground';

  return <div data-testid="profile-about-extras" className="mt-6 grid min-w-0 gap-4 sm:grid-cols-2">
    {joined && <p className="text-sm text-muted-foreground sm:col-span-2"><CalendarDays className="mr-2 inline size-4 text-gold" />{tx('Joined {{date}}', { date: date(joined) })}</p>}

    {ownerInterests && <section className={`${card} sm:col-span-2`} data-testid="about-interests">
      <h3 className={heading}><Heart className="size-4 text-gold" />{tx('Interests')}</h3>
      {labels.length ? <ul className="flex flex-wrap gap-2">{labels.map(label => <li key={label} className="rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-sm text-gold">{label}</li>)}</ul> : <p className="text-sm text-muted-foreground">{tx('No interests chosen yet.')}</p>}
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="min-w-0 text-xs text-muted-foreground">{tx('Only you can see your interests.')}</p>
        <Button asChild variant="outline" size="sm" className="min-h-11 shrink-0"><Link to="/settings" search={{ section: 'interests' }}>{tx('Edit interests')}</Link></Button>
      </div>
    </section>}

    {query.isError && <div role="alert" className={`${card} sm:col-span-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm`}>
      <span className="min-w-0">{tx('Store and show details couldn’t load. Please try again.')}</span>
      <Button variant="outline" size="sm" className="min-h-11 shrink-0" onClick={() => query.refetch()}>{tx('Try again')}</Button>
    </div>}

    {hasStore && data && <section className={card} data-testid="about-store">
      <h3 className={heading}><Store className="size-4 text-gold" />{tx('Store')}</h3>
      {shopName && <p className="truncate font-semibold">{shopName}</p>}
      <p className="mt-1 flex items-center gap-1.5 text-sm" data-testid="about-rating">
        <Star className="size-4 shrink-0 text-gold" />
        {data.rating.average === null ? tx('No reviews yet') : data.rating.count === 1 ? tx('{{rating}} out of 5 · 1 review', { rating: data.rating.average.toFixed(1) }) : tx('{{rating}} out of 5 · {{count}} reviews', { rating: data.rating.average.toFixed(1), count: data.rating.count })}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{tx('Every review is shown on the store.')}</p>
      <Button asChild variant="outline" size="sm" className="mt-3 min-h-11"><Link to="/seller/$username" params={{ username }}>{tx('Visit store')}</Link></Button>
    </section>}

    {data && (hasStore || data.live || data.shows.length > 0) && <section className={card} data-testid="about-shows">
      <h3 className={heading}><Radio className="size-4 text-gold" />{tx('Shows')}</h3>
      {data.live && <Link to="/live/$id" params={{ id: data.live.id }} className="mb-3 grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">
        <span className="shrink-0 rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-black">{tx('Live now')}</span>
        <span className="min-w-0 truncate">{data.live.title}</span>
      </Link>}
      {data.shows.length ? <ul className="space-y-2">{data.shows.map(show => <li key={show.id}>
        <Link to="/shows/$id" params={{ id: show.id }} className="block min-h-11 rounded-lg px-1 py-1 hover:bg-muted/40">
          <span className="block truncate text-sm font-medium">{show.title}</span>
          <span className="block text-xs text-muted-foreground">{date(show.scheduled_for, true)}</span>
        </Link>
      </li>)}</ul> : !data.live && <p className="text-sm text-muted-foreground">{tx('No upcoming shows.')}</p>}
    </section>}
  </div>;
}
