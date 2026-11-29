import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Package, ArrowRight } from 'lucide-react';
import { DepartmentPhoto } from '@/components/DepartmentPhoto';

export const Route = createFileRoute('/shop')({
  head: () => ({ meta: [
    { title: 'PB Store — Trading Cards & Collectibles | PullBid Live' },
    { name: 'description', content: 'PB Store is PullBid Live’s dedicated trading-card and collectibles retail division. No products are currently available to purchase.' },
    { property: 'og:title', content: 'PB Store — Trading Cards & Collectibles' },
    { property: 'og:description', content: 'PullBid Live’s own TCG and collectibles store. The catalog is not open for purchases.' },
    { property: 'og:type', content: 'website' },
    { property: 'og:url', content: 'https://pullbidlive.com/shop' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ], links: [{ rel: 'canonical', href: 'https://pullbidlive.com/shop' }] }),
  component: PBStore,
});

function PBStore() {
  return <AppShell><main className="mx-auto w-full max-w-7xl px-3 pb-12 pt-4 sm:px-6">
    <section className="relative overflow-hidden rounded-lg">
      <DepartmentPhoto value="collectibles" className="h-64 w-full object-cover sm:h-80" />
      <div className="absolute inset-x-0 bottom-0 bg-background/95 px-5 py-5 sm:px-8">
        <p className="text-xs font-semibold uppercase text-primary">PullBid Live retail</p>
        <h1 className="mt-1 text-3xl font-bold sm:text-4xl">PB Store</h1>
        <p className="mt-2 text-sm text-muted-foreground">Trading cards, TCG and related collectibles.</p>
      </div>
    </section>
    <section className="border-b border-border py-8">
      <h2 className="text-xl font-bold">The collection</h2>
      <div className="flex items-start gap-3 py-6"><Package className="mt-1 size-6 shrink-0 text-muted-foreground" /><div><h3 className="font-semibold">No products available yet</h3><p className="mt-1 text-sm text-muted-foreground">PB Store is not open for purchases.</p></div></div>
    </section>
    <nav aria-label="Other shopping destinations" className="flex flex-wrap gap-3 py-6">
      <Button asChild variant="outline"><Link to="/market">Member Marketplace<ArrowRight /></Link></Button>
      <Button asChild variant="outline"><Link to="/bazaar">PB Bazaar<ArrowRight /></Link></Button>
    </nav>
  </main></AppShell>;
}