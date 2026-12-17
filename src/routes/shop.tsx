import { StorageImage } from '@/components/StorageMedia';
import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Package, ArrowRight, ShoppingCart, Plus } from 'lucide-react';
import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useAuth } from '@/hooks/useAuth';
import { canManagePbStore } from '@/lib/pbStore.functions';
import { AddPbStoreProductDialog } from '@/components/AddPbStoreProductDialog';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DepartmentPhoto } from '@/components/DepartmentPhoto';
import { PbHubComingSoon } from '@/components/PbHubComingSoon';
import { getPbHubPublicStatus } from '@/lib/pbHubLaunch.functions';
import { PbStoreProductManager } from '@/components/PbStoreProductManager';

export const Route = createFileRoute('/shop')({
  head: () => ({ meta: [
    { title: 'PB Store — Coming Soon | PullBid Live' },
    { name: 'description', content: 'Something Big Is Coming. PB Store opens in Phase 2 of PullBid Live.' },
    { property: 'og:title', content: 'PB Store — Coming Soon' },
    { property: 'og:description', content: 'PB Store is under construction. Stay tuned for our official grand opening!' },
    { property: 'og:type', content: 'website' },
    { property: 'og:url', content: 'https://pullbidlive.com/shop' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [{ rel: 'canonical', href: 'https://pullbidlive.com/shop' }] }),
  component: PublicHub,
});

function PublicHub() {
  const read = useServerFn(getPbHubPublicStatus);
  const q = useQuery({ queryKey: ['pb-hub-public'], queryFn: () => read(), retry: false, staleTime: 0 });
  return q.data?.enabled ? <PBStore /> : <AppShell><PbHubComingSoon division="PB Store" /></AppShell>;
}

function PBStore() {
  return <AppShell><main className="mx-auto w-full max-w-7xl px-3 pb-12 pt-4 sm:px-6">
    <section className="relative overflow-hidden rounded-2xl border border-border shadow-(--shadow-card)">
      <DepartmentPhoto value="collectibles" className="h-72 w-full object-cover sm:h-96" />
      <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-background via-background/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 px-5 pb-6 sm:px-8 sm:pb-8" data-testid="pb-hub-banner">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-gold">PullBid Live retail</p>
        <h1 className="mt-1 text-4xl font-black tracking-tight sm:text-5xl">PB Store</h1>
        <p className="mt-2 max-w-xl text-sm text-foreground/90 sm:text-base">Trading cards, sealed products and related collectibles, sold by PullBid Live at fixed prices.</p>
        <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
          <li className="rounded-full bg-background/80 px-3 py-1.5 ring-1 ring-gold/40">Sourced from verified vendors and distributors</li>
          <li className="rounded-full bg-background/80 px-3 py-1.5 ring-1 ring-border">Fixed prices · Buy Now or Add to Cart</li>
          <li className="rounded-full bg-background/80 px-3 py-1.5 ring-1 ring-border">No auctions, offers or trades</li>
        </ul>
      </div>
    </section>
    <section className="border-b border-border py-8">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold">The collection</h2>
          <p className="mt-1 text-xs text-muted-foreground">Fixed prices only — Add to Cart or Buy Now. No auctions, bids or offers.</p>
        </div>
        <StaffAddProduct />
      </div>
      <StoreProducts />
    </section>
    <nav aria-label="Other shopping destinations" className="flex flex-wrap gap-3 py-6">
      <Button asChild variant="outline"><Link to="/market">Member Marketplace<ArrowRight /></Link></Button>
      <Button asChild variant="outline"><Link to="/bazaar">PB Bazaar<ArrowRight /></Link></Button>
    </nav>
  </main></AppShell>;
}
/** Owner/admin only: the server decides who may add products. */
function StaffAddProduct() {
  const { user } = useAuth();
  const check = useServerFn(canManagePbStore);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['pb-store-can-manage', user?.id], queryFn: () => check(), enabled: !!user, retry: false, staleTime: 60_000 });
  if (!q.data?.allowed) return null;
  return <>
    <Button size="sm" className="shrink-0" onClick={() => setOpen(true)}><Plus />Add product</Button>
    <AddPbStoreProductDialog open={open} onOpenChange={setOpen} />
  </>;
}

type StoreProduct = { id: string; title: string; description: string | null; image_url: string | null; buy_now_price: number | null; price: number | null; quantity: number | null; sold_count: number | null };

/** PB Store items: listings in the pb_store channel that are public and not expired (database read rules apply). */
function StoreProducts() {
  const q = useQuery({
    queryKey: ['pb-store-products'],
    queryFn: async () => {
      const { data, error } = await supabase.from('listings')
        .select('id,title,description,image_url,buy_now_price,price,quantity,sold_count')
        .eq('channel', 'pb_store').eq('visibility', 'public').eq('is_demo', false)
        .gt('expires_at', new Date().toISOString()).is('closed_at', null).eq('auction_status', 'active')
        .order('created_at', { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []) as StoreProduct[];
    },
  });
  if (q.isPending) return <p className="py-6 text-sm text-muted-foreground" role="status">Loading products…</p>;
  if (q.isError) return <div className="py-6" role="alert"><p className="font-semibold">Products couldn’t load.</p><Button size="sm" variant="outline" className="mt-2" onClick={() => q.refetch()}>Try again</Button></div>;
  const items = q.data.filter((p) => Number(p.buy_now_price ?? p.price ?? 0) > 0 && (p.quantity ?? 1) > (p.sold_count ?? 0));
  if (!items.length) return <><PbStoreProductManager /><div className="flex items-start gap-3 py-6"><Package className="mt-1 size-6 shrink-0 text-muted-foreground" /><div><h3 className="font-semibold">No products available yet</h3><p className="mt-1 text-sm text-muted-foreground">New PB Store items will appear here as soon as they are published.</p></div></div></>;
  return (
    <><PbStoreProductManager />
    <div className="mt-5 pb-product-grid">
      {items.map((p) => {
        const price = Number(p.buy_now_price ?? p.price ?? 0);
        return (
          <article key={p.id} className="flex flex-col overflow-hidden rounded-xl bg-card ring-1 ring-border">
            <Link to="/market/$id" params={{ id: p.id }} className="block aspect-[3/4] bg-muted">
              {p.image_url ? <StorageImage src={p.image_url} alt={p.title} loading="lazy" className="h-full w-full object-contain" /> : <span className="flex h-full items-center justify-center"><Package className="size-8 text-muted-foreground" /></span>}
            </Link>
            <div className="flex flex-1 flex-col gap-2 p-3">
              <Link to="/market/$id" params={{ id: p.id }} className="line-clamp-2 text-sm font-semibold hover:underline">{p.title}</Link>
              <p className="text-sm font-bold text-primary">${price.toFixed(2)}</p>
              <div className="mt-auto grid grid-cols-2 gap-2">
                <Button asChild size="sm" variant="outline"><Link to="/market/$id" params={{ id: p.id }} aria-label={`Add ${p.title} to cart`}><ShoppingCart />Cart</Link></Button>
                <Button asChild size="sm"><Link to="/market/$id" params={{ id: p.id }} aria-label={`Buy ${p.title} now`}>Buy Now</Link></Button>
              </div>
            </div>
          </article>
        );
      })}
    </div></>
  );
}
