import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { readFeaturedPublicStores } from '@/lib/homepage.functions';
import { ProtectedImage } from './ProtectedMedia';
import { mediaReference } from '@/lib/securityMediaPolicy';
import { Store, CalendarClock } from 'lucide-react';
import { Button } from './ui/button';

export function HomeFeaturedStores() {
  const read = useServerFn(readFeaturedPublicStores);
  const q = useQuery({ queryKey: ['home-public-stores'], queryFn: () => read(), staleTime: 60_000 });
  if (q.isPending) return <p className="py-5 text-sm text-muted-foreground">Loading stores…</p>;
  if (q.isError) return <p role="alert" className="py-5 text-sm text-destructive">Featured stores couldn't load.</p>;
  return q.data.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{q.data.map(store => <Link key={store.id} to="/bazaar/stores/$slug" params={{slug:store.slug}} className="flex items-center gap-3 rounded-lg border border-border bg-card p-4"><div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">{store.logo_url ? <ProtectedImage src={mediaReference('bazaar',store.logo_url)} alt={store.name} className="h-full w-full object-contain" /> : <Store className="m-4 h-6 w-6 text-primary" />}</div><span className="min-w-0 break-words font-semibold">{store.name}</span></Link>)}</div> : <p className="py-5 text-sm text-muted-foreground">No featured stores available yet.</p>;
}
export function HomeUpcomingShows() {
  const q = useQuery({ queryKey: ['home-upcoming-shows'], staleTime: 30_000, queryFn: async () => {
    const result = await supabase.from('scheduled_shows').select('id,title,seller_username,scheduled_for,thumbnail_url').gte('scheduled_for',new Date().toISOString()).order('scheduled_for').limit(6);
    if(result.error) throw new Error('Schedule unavailable'); return result.data ?? [];
  } });
  if(q.isPending) return <p className="py-5 text-sm text-muted-foreground">Loading schedule…</p>;
  if(q.isError) return <p role="alert" className="py-5 text-sm text-destructive">Upcoming shows couldn't load.</p>;
  return q.data.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{q.data.map(show => <Link key={show.id} to="/shows/$id" params={{id:show.id}} className="flex gap-3 rounded-lg border border-border bg-card p-3">{show.thumbnail_url && <img src={show.thumbnail_url} alt="" className="h-16 w-16 rounded-lg object-contain" />}<div className="min-w-0"><p className="line-clamp-2 text-sm font-semibold">{show.title}</p><p className="text-xs text-muted-foreground">{show.seller_username ? `@${show.seller_username}` : 'Host'}</p><time dateTime={show.scheduled_for} className="mt-2 block text-xs text-primary">{new Date(show.scheduled_for).toLocaleString()}</time></div></Link>)}</div> : <div className="py-5 text-center"><CalendarClock className="mx-auto h-6 w-6 text-muted-foreground" /><p className="mt-2 text-sm text-muted-foreground">No shows scheduled yet.</p><Button asChild variant="link"><Link to="/shows">Browse the show schedule</Link></Button></div>;
}
