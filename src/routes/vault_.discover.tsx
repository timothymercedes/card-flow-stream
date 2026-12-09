import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { HomeVaultDiscovery } from "@/components/HomeVaultDiscovery";
import { useAuth } from "@/hooks/useAuth";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/vault_/discover")({
  component: PublicVaultDiscovery,
  head: () => ({
    meta: [
      { title: "Public Vault Discovery | PullBid Live" },
      { name: "description", content: "Browse collections and items PullBid Live members chose to share publicly, across every kind of merchandise." },
      { property: "og:title", content: "Public Vault Discovery | PullBid Live" },
      { property: "og:description", content: "Public collections and Vault items shared by PullBid Live members." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

function PublicVaultDiscovery() {
  useTxLanguage();
  const { user } = useAuth();
  return (
    <AppShell fullBleed>
      <div className="mx-auto w-full max-w-7xl px-4 pt-5 lg:px-6">
        <header className="pb-hero grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 sm:p-5">
          <PageTitle icon={Gem} tone="primary" title={<>{tx("Public Vault Discovery")}</>} subtitle={<>{tx("Collections and items members chose to share. Purchase prices, values and private collections are never shown.")}</>} />
          <Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/vault">{tx("My Vault")}</Link></Button>
        </header>
      </div>
      <HomeVaultDiscovery viewerId={user?.id ?? null} to={undefined} />
    </AppShell>
  );
}
