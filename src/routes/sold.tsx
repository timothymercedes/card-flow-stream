import { createFileRoute } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageTitle } from "@/components/PageKit";
import { HomeRecentlySold } from "@/components/HomeDiscoveryRows";

export const Route = createFileRoute("/sold")({
  component: RecentlySoldPage,
  head: () => ({
    meta: [
      { title: "Recently Sold | PullBid Live" },
      { name: "description", content: "Verified recent sales on PullBid Live at the price actually paid, across the Marketplace, Live, PB Store and PB Bazaar." },
      { property: "og:title", content: "Recently Sold | PullBid Live" },
      { property: "og:description", content: "Verified recent sales on PullBid Live at the price actually paid." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function RecentlySoldPage() {
  return (
    <AppShell>
      <main className="mx-auto w-full max-w-7xl px-3 pb-12 pt-4 sm:px-6">
        <header className="pb-hero mb-4 p-4 sm:p-5">
          <PageTitle icon={ShoppingBag} tone="primary" title="Recently Sold" subtitle="Verified sales, newest first, at the price actually paid. Buyers are never shown." />
        </header>
        <HomeRecentlySold grid limit={48} />
      </main>
    </AppShell>
  );
}
