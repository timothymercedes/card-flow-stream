import { MemberAttention } from "@/components/MemberAttention";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Gavel, HandCoins } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { useAuth } from "@/hooks/useAuth";
import { MyListingOffers } from "@/components/MyListingOffers";
import { VaultOffersPanel } from "@/components/VaultOffersPanel";
import { MyBids, MyLiveBids } from "@/components/MyBids";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/offers")({
  component: BidsAndOffers,
  head: () => ({ meta: [
    { title: "Bids & Offers — PullBid Live" },
    { name: "description", content: "Your open auction bids and your offers and counteroffers on Marketplace listings and Vault items, in one place." },
    { property: "og:title", content: "Bids & Offers — PullBid Live" },
    { property: "og:description", content: "Follow the offers you sent and received on PullBid Live." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
});

function BidsAndOffers() {
  useTxLanguage();
  const { user, profile, loading } = useAuth();
  const isSeller = (profile as { seller_status?: string } | null)?.seller_status === "approved";
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5">
        <MemberAttention only={["buyerOffers", "receivedOffers", "sellerOffers"]} className="" />
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={HandCoins} tone="primary" title={<>{tx("Bids & Offers")}</>} subtitle={<>{tx("Your open auction bids, and the offers you sent and received, with their countdowns.")}</>} />
        </header>
        {!user ? (
          <div className="pb-panel p-5 text-center text-sm">
            <p className="text-muted-foreground">{loading ? tx("Loading…") : tx("Sign in to see your bids and offers.")}</p>
            {!loading && <Button asChild size="sm" className="mt-3"><Link to="/auth" search={{ returnTo: "/offers" }}>{tx("Sign in")}</Link></Button>}
          </div>
        ) : (
          <>
            <section aria-labelledby="your-bids" className="space-y-3">
              <h2 id="your-bids" className="flex items-center gap-2 text-base font-bold"><Gavel className="h-4 w-4 text-primary" /> {tx("Your bids")}</h2>
              <h3 className="text-sm font-bold">{tx("Marketplace auctions")}</h3>
              <MyBids userId={user.id} />
              <h3 className="text-sm font-bold">{tx("Live Auctions")}</h3>
              <MyLiveBids userId={user.id} />
            </section>
            <section aria-labelledby="offers-sent" className="space-y-3">
              <h2 id="offers-sent" className="text-base font-bold">{tx("Offers you sent")}</h2>
              <MyListingOffers buyerId={user.id} />
              <VaultOffersPanel userId={user.id} side="buyer" />
            </section>
            <section aria-labelledby="offers-received" className="space-y-3">
              <h2 id="offers-received" className="text-base font-bold">{tx("Offers you received")}</h2>
              <VaultOffersPanel userId={user.id} side="owner" />
              {isSeller && (
                <div className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
                  <p className="min-w-0 text-sm">{tx("Offers on your Marketplace listings are answered in the Seller Hub, under Offers & Sales.")}</p>
                  <Button asChild size="sm" variant="outline"><Link to="/store">{tx("Open Seller Hub")}</Link></Button>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
