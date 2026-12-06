import { PageTitle } from "@/components/PageKit";
import { Sparkles as HeroIcon } from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { getTradeDiscovery } from "@/lib/trades.functions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Sparkles, ArrowLeft, ArrowLeftRight, ArrowRight, Repeat, Gift, Search } from "lucide-react";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";

export const Route = createFileRoute("/trades/discover")({
  validateSearch: zodValidator(z.object({ q: z.string().optional(), mutual: z.boolean().optional(), sort: z.string().optional() })),
  head: () => ({
    meta: [
      { title: "Trade Discovery — PullBid Live" },
      { name: "description", content: "Find collectors who own the cards you need and want what you have. Smart, mutual trade matches in one place." },
      { property: "og:title", content: "Trade Discovery — PullBid Live" },
      { property: "og:description", content: "Find collectors with mutually matching cards for trade." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DiscoverPage,
});

function money(v: number) {
  return `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

type Opp = Awaited<ReturnType<typeof getTradeDiscovery>>["opportunities"][number];

function DiscoverPage() {
  const { user } = useAuth();
  const search = Route.useSearch();
  const nav = Route.useNavigate();
  const discover = useServerFn(getTradeDiscovery);
  const q = useQuery({
    queryKey: ["trade-discovery"],
    queryFn: () => discover(),
    enabled: !!user,
  });

  if (!user) {
    return (
      <AppShell>
        <div className="mx-auto max-w-md p-6 text-center">
          <Sparkles className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 text-xl font-bold">Trade Discovery</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to find collectors who have the cards you need.</p>
          <Button asChild className="mt-4"><Link to="/auth" search={{ returnTo: "/trades/discover" }}>Sign in</Link></Button>
        </div>
      </AppShell>
    );
  }

  const term = (search.q ?? "").trim().toLowerCase();
  const opps = (q.data?.opportunities ?? []).filter((o) => {
    if (search.mutual && !o.mutual) return false;
    if (!term) return true;
    return [...o.theyHave, ...o.iCanOffer].some((c) => {
      const reason = "reason" in c ? c.reason : "";
      return `${c.name} ${reason}`.toLowerCase().includes(term);
    });
  }).sort((a, b) => search.sort === "most" ? b.theyHaveCount - a.theyHaveCount : 0);

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <Link to="/trades" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Trade Center
        </Link>

        <header className="pb-hero flex items-center gap-2 p-4 sm:p-5">
          <div>
            <PageTitle icon={HeroIcon} tone="highlight" title={<>Trade Discovery</>} subtitle={<>Collectors who own cards you need — based on your wishlist & sets in progress.</>} />
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Trade filters">
          <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-lg bg-card px-3 py-2 ring-1 ring-border">
            <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input aria-label="Search trade cards" value={search.q ?? ""} onChange={(e) => nav({ search: (p) => ({ ...p, q: e.target.value || undefined }), replace: true })} placeholder="Search card names…" className="w-full bg-transparent text-sm outline-none" />
          </label>
          <select aria-label="Sort trade matches" value={search.sort === "most" ? "most" : "best"} onChange={(e) => nav({ search: (p) => ({ ...p, sort: e.target.value === "most" ? "most" : undefined }) })} className="rounded-lg bg-card px-2 py-2 text-sm ring-1 ring-border">
            <option value="best">Best matches</option>
            <option value="most">Most cards you need</option>
          </select>
          <Button type="button" size="sm" variant={search.mutual ? "default" : "outline"} aria-pressed={!!search.mutual} onClick={() => nav({ search: (p) => ({ ...p, mutual: search.mutual ? undefined : true }) })}><Repeat className="h-3.5 w-3.5" />Mutual only</Button>
        </div>

        {q.isLoading && <p className="py-12 text-center text-sm text-muted-foreground">Finding trade matches…</p>}

        {!q.isLoading && opps.length === 0 && (
          <Card className="p-8 text-center">
            <Search className="mx-auto h-10 w-10 text-muted-foreground" />
            <p className="mt-3 font-medium">No matches yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Add cards to your <Link to="/wishlist" className="text-primary underline">wishlist</Link> or keep building sets in your <Link to="/collection" className="text-primary underline">Collection Books</Link>, and we'll surface collectors who can complete them.
            </p>
          </Card>
        )}

        <div className="space-y-3">
          {opps.map((o) => (
            <OpportunityCard key={o.ownerId} opp={o} />
          ))}
        </div>
      </div>
    </AppShell>
  );
}

function CardStrip({ cards, extra }: { cards: { vaultCardId: string; name: string; image: string | null }[]; extra: number }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {cards.map((c) => (
        <div key={c.vaultCardId} className="h-16 w-12 shrink-0 overflow-hidden rounded bg-muted" title={c.name}>
          {c.image ? (
            <img src={c.image} alt={c.name} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[8px] text-muted-foreground">{c.name.slice(0, 12)}</div>
          )}
        </div>
      ))}
      {extra > 0 && (
        <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded bg-muted text-xs font-medium text-muted-foreground">
          +{extra}
        </div>
      )}
    </div>
  );
}

function OpportunityCard({ opp }: { opp: Opp }) {
  const reasons = [...new Set(opp.theyHave.map((c) => c.reason))];
  return (
    <Card className="space-y-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Avatar className="h-9 w-9">
            {opp.avatarUrl ? <AvatarImage src={opp.avatarUrl} alt={opp.username} /> : null}
            <AvatarFallback>{opp.username.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div>
            <p className="text-sm font-semibold">@{opp.username}</p>
            <p className="text-[11px] text-muted-foreground">{opp.theyHaveCount} card{opp.theyHaveCount === 1 ? "" : "s"} you need</p>
          </div>
        </div>
        {opp.mutual && (
          <Badge className="gap-1 bg-emerald-500/15 text-[10px] text-emerald-600">
            <Repeat className="h-3 w-3" /> Mutual match
          </Badge>
        )}
      </div>

      <div className="rounded-lg bg-muted/30 p-2">
        <p className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <Gift className="h-3 w-3 text-primary" /> They have for trade
        </p>
        <CardStrip cards={opp.theyHave} extra={opp.theyHaveCount - opp.theyHave.length} />
        {reasons.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {reasons.slice(0, 3).map((r) => (
              <Badge key={r} variant="outline" className="text-[9px]">{r}</Badge>
            ))}
          </div>
        )}
      </div>

      {opp.mutual && (
        <div className="rounded-lg bg-muted/30 p-2">
          <p className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <ArrowLeftRight className="h-3 w-3 text-emerald-600" /> You can offer ({opp.iCanOfferCount})
          </p>
          <CardStrip cards={opp.iCanOffer} extra={opp.iCanOfferCount - opp.iCanOffer.length} />
        </div>
      )}

      <Button asChild size="sm" className="w-full">
        <Link to="/trades" search={{ to: opp.ownerId }}>
          Build a trade <ArrowRight className="ml-1 h-3.5 w-3.5" />
        </Link>
      </Button>
    </Card>
  );
}
