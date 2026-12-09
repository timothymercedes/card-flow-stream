import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageKit";
import { HomeVaultDiscovery } from "@/components/HomeVaultDiscovery";
import { useAuth } from "@/hooks/useAuth";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/vault_/discover")({
  validateSearch: (search: Record<string, unknown>): { owner?: string; item?: string } => ({
    ...(typeof search["owner"] === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(search["owner"]) ? { owner: search["owner"] } : {}),
    ...(typeof search["item"] === "string" && /^[0-9a-fA-F-]{36}$/.test(search["item"]) ? { item: search["item"] } : {}),
  }),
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
  const { owner, item } = Route.useSearch();
  return (
    <AppShell fullBleed>
      <div className="mx-auto w-full max-w-7xl px-4 pt-5 lg:px-6">
        <header className="pb-hero grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 sm:p-5">
          <PageTitle icon={Gem} tone="primary" title={<>{owner ? tx("@{{username}}’s public Vault", { username: owner }) : tx("Public Vault Discovery")}</>} subtitle={<>{tx("Collections and items members chose to share. Purchase prices, values and private collections are never shown.")}</>} />
          <div className="flex shrink-0 flex-wrap justify-end gap-2">{owner && <Button asChild size="sm" variant="ghost"><Link to="/vault/discover">{tx("View all public Vaults")}</Link></Button>}<Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/vault">{tx("My Vault")}</Link></Button></div>
        </header>
      </div>
      <HomeVaultDiscovery viewerId={user?.id ?? null} to={undefined} {...(owner ? { owner } : {})} {...(item ? { item } : {})} />
    </AppShell>
  );
}
