import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Flame } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageTitle, EmptyPanel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { ListingCard, useTrendingMarket } from "@/components/HomeRows";
import { PromoCountdown, useExpiryTick } from "@/components/PromoCountdown";
import { groupBySeller, promotedOrder } from "@/lib/homeRows";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/trending")({
  component: TrendingPage,
  head: () => ({
    meta: [
      { title: "Trending Marketplace | PullBid Live" },
      { name: "description", content: "Marketplace listings their sellers are promoting right now on PullBid Live, each with the time its promotion has left." },
      { property: "og:title", content: "Trending Marketplace | PullBid Live" },
      { property: "og:description", content: "Promoted Marketplace listings on PullBid Live, soonest to end first." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

/** Trending Marketplace: running promotions only, paid before free, the soonest to end first. Never an unpromoted listing. */
function TrendingPage() {
  useTxLanguage();
  const q = useTrendingMarket();
  const all = useMemo(() => [...(q.data?.paid ?? []), ...(q.data?.free ?? [])], [q.data]);
  // Bumps the moment the soonest promotion ends, so it leaves this page without a refresh. The listing itself stays on the Marketplace.
  const tick = useExpiryTick(all.map((l) => l.boost_ends_at));
  const groups = useMemo(() => {
    const now = Math.max(tick, Date.now());
    const running = <T extends { boost_ends_at?: string }>(l: T) => !!l.boost_ends_at && Date.parse(l.boost_ends_at) > now;
    return groupBySeller(promotedOrder((q.data?.paid ?? []).filter(running), (q.data?.free ?? []).filter(running)));
  }, [q.data, tick]);

  return (
    <AppShell>
      <main className="mx-auto w-full max-w-7xl px-3 pb-12 pt-4 sm:px-6">
        <header className="pb-hero mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 sm:p-5">
          <PageTitle icon={Flame} tone="primary" title={tx("Trending Marketplace")} subtitle={tx("Listings their sellers are promoting right now. Paid promotions first, then free ones, the soonest to end first.")} />
          <Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/market">{tx("Explore Marketplace")}</Link></Button>
        </header>
        {q.isPending ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">{tx("Loading trending products…")}</p>
          : q.isError ? <p role="alert" className="py-10 text-center text-sm text-destructive">{tx("Trending products couldn’t load.")} <Button variant="ghost" size="sm" onClick={() => void q.refetch()}>Retry</Button></p>
          : groups.length === 0 ? <EmptyPanel icon={Flame} title={tx("No active promotions right now.")}>{tx("Promoted listings appear here while their promotion runs. Every listing stays on the Marketplace.")}</EmptyPanel>
          : (
            <div className="flex flex-col gap-6" data-testid="trending-page">
              {groups.map((g) => {
                const seller = q.data?.sellers?.[g.sellerId], first = g.items[0];
                return (
                  <section key={g.sellerId} className="pb-panel p-3 sm:p-4" data-testid="trending-seller">
                    <div className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                      <span className="block h-10 w-10 overflow-hidden rounded-full bg-muted ring-1 ring-primary/40">
                        {seller?.avatar ? <img src={seller.avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-sm font-bold">{(seller?.username ?? "?")[0]?.toUpperCase()}</span>}
                      </span>
                      <div className="min-w-0">
                        {seller?.username ? <Link to="/seller/$username" params={{ username: seller.username }} className="block truncate text-sm font-bold text-primary">@{seller.username}</Link> : <p className="text-sm font-bold">{tx("A seller")}</p>}
                        <p className="text-xs text-muted-foreground">{g.items.length} {g.items.length === 1 ? tx("promoted item") : tx("promoted items")}</p>
                      </div>
                      {g.items.length > 1 && first && <PromoCountdown endsAt={first.boost_ends_at} prefix={tx("Next ends in")} />}
                    </div>
                    <div className="pb-product-grid">{g.items.map((l) => <ListingCard key={l.id} l={l} promoted />)}</div>
                  </section>
                );
              })}
            </div>
          )}
      </main>
    </AppShell>
  );
}
