import { PageTitle } from "@/components/PageKit";
import { Heart as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { Heart, ImageIcon } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { ListingFavoriteButton } from '@/components/ListingFavoriteButton';
import { useAuth } from '@/hooks/useAuth';
import { listSavedListings } from '@/lib/listingFavorites.functions';

export const Route = createFileRoute('/favorites')({
  head: () => ({ meta: [
    { title: 'Saved Marketplace Items — PullBid Live' },
    { name: 'description', content: 'Your saved Marketplace listings and sold finds on PullBid Live.' },
    { property: 'og:title', content: 'Saved Marketplace Items — PullBid Live' },
    { property: 'og:description', content: 'Keep track of your favorite Marketplace finds on PullBid Live.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }), component: Favorites,
});
function Favorites() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const load = useServerFn(listSavedListings);
  const q = useQuery({ queryKey: ['saved-listings', user?.id, page], queryFn: () => load({ data: { page } }), enabled: !!user, retry: false, refetchInterval: 30_000 });
  return <AppShell><main className="mx-auto max-w-6xl px-4 py-6"><div className="pb-hero mb-6 flex items-center gap-3 p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="live" title="Saved Items" subtitle="Listings you hearted, in one place." /><span className="text-sm text-muted-foreground">{q.data?.total ?? ''}</span></div>
    {!user ? <Button asChild><Link to="/auth" search={{ returnTo: '/favorites' }}>Sign in to view saved items</Link></Button> : q.isPending ? <p role="status">Loading saved items…</p> : q.isError ? <div role="alert"><p>Saved items couldn’t load.</p><Button variant="outline" onClick={() => void q.refetch()}>Retry</Button></div> : <>
      {!q.data?.items.length && <div className="py-12 text-center"><Heart className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-4 font-semibold">No saved items yet</h2><Button asChild variant="outline" className="mt-4"><Link to="/market">Browse Marketplace</Link></Button></div>}
      <div className="pb-product-grid">{q.data?.items.map(item => <article key={item.id} className="relative min-w-0 overflow-hidden rounded-lg border border-border bg-card">
        <div className="absolute right-2 top-2 z-10"><ListingFavoriteButton listingId={item.id} /></div>
        {item.listing ? <Link to="/market/$id" params={{ id: item.id }} className="block"><div className="relative aspect-square bg-muted">{item.listing.image_url ? <img src={item.listing.image_url} alt={item.listing.title} className="h-full w-full object-contain" loading="lazy" /> : <ImageIcon className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 text-muted-foreground" />}{item.sold && <span className="absolute bottom-2 left-2 rounded bg-destructive px-3 py-1 text-xs font-bold text-destructive-foreground">SOLD</span>}</div><div className="p-3"><h2 className="line-clamp-2 min-h-10 break-words text-sm font-semibold">{item.listing.title}</h2><p className="mt-2 text-sm font-bold text-primary">${Number(item.listing.buy_now_price ?? item.listing.price ?? item.listing.current_bid ?? 0).toFixed(2)}</p>{item.sold && <p className="mt-1 text-xs text-muted-foreground">Listed price · sold</p>}</div></Link> : <div className="p-4 pt-14"><h2 className="text-sm font-semibold">Listing unavailable</h2><p className="mt-2 text-xs text-muted-foreground">This item is no longer shared.</p></div>}
      </article>)}</div>
      {(q.data?.total ?? 0) > 24 && <div className="mt-6 flex items-center justify-center gap-3"><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="text-sm">Page {page}</span><Button variant="outline" disabled={page * 24 >= (q.data?.total ?? 0)} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </>}
  </main></AppShell>;
}