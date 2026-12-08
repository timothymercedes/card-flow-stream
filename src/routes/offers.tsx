import { createFileRoute, Link } from "@tanstack/react-router";
import { Gavel, HandCoins } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { useAuth } from "@/hooks/useAuth";
import { MyListingOffers } from "@/components/MyListingOffers";
import { VaultOffersPanel } from "@/components/VaultOffersPanel";

export const Route = createFileRoute("/offers")({
  component: BidsAndOffers,
  head: () => ({ meta: [
    { title: "Bids & Offers — PullBid Live" },
    { name: "description", content: "Your offers and counteroffers on Marketplace listings and Vault items, in one place." },
    { property: "og:title", content: "Bids & Offers — PullBid Live" },
    { property: "og:description", content: "Follow the offers you sent and received on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
});

function BidsAndOffers() {
  const { user, profile, loading } = useAuth();
  const isSeller = (profile as { seller_status?: string } | null)?.seller_status === "approved";
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5">
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={HandCoins} tone="primary" title={<>Bids &amp; Offers</>} subtitle={<>Offers you sent and offers you received, with their countdowns.</>} />
        </header>
        {!user ? (
          <div className="pb-panel p-5 text-center text-sm">
            <p className="text-muted-foreground">{loading ? "Loading…" : "Sign in to see your bids and offers."}</p>
            {!loading && <Button asChild size="sm" className="mt-3"><Link to="/auth" search={{ returnTo: "/offers" }}>Sign in</Link></Button>}
          </div>
        ) : (
          <>
            <section aria-labelledby="offers-sent" className="space-y-3">
              <h2 id="offers-sent" className="text-base font-bold">Offers you sent</h2>
              <MyListingOffers buyerId={user.id} />
              <VaultOffersPanel userId={user.id} side="buyer" />
            </section>
            <section aria-labelledby="offers-received" className="space-y-3">
              <h2 id="offers-received" className="text-base font-bold">Offers you received</h2>
              <VaultOffersPanel userId={user.id} side="owner" />
              {isSeller && (
                <div className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                  <p className="min-w-0 text-sm">Offers on your Marketplace listings are answered in the Seller Hub, under Offers &amp; Sales.</p>
                  <Button asChild size="sm" variant="outline"><Link to="/store">Open Seller Hub</Link></Button>
                </div>
              )}
            </section>
            <section aria-labelledby="your-bids" className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
              <div className="min-w-0">
                <h2 id="your-bids" className="flex items-center gap-2 text-base font-bold"><Gavel className="h-4 w-4 text-primary" /> Your bids</h2>
                <p className="text-sm text-muted-foreground">Auctions you win appear in your cart and orders, ready to pay. A list of your open bids is being added to this page.</p>
              </div>
              <Button asChild size="sm" variant="outline"><Link to="/orders">Open Orders</Link></Button>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
