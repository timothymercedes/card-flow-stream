import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gem } from "lucide-react";
import { HomeNote, HomeSection } from "@/components/HomeSection";
import { VaultItemCard } from "@/components/VaultItemCard";
import { getVaultDiscovery } from "@/lib/vaultPublic.functions";
import { vaultCategoryKey, type PublicVaultItem } from "@/lib/vaultPublic";

type Loaded = Awaited<ReturnType<typeof getVaultDiscovery>>;
const VIEWS = [
  { key: "recent", label: "Recently added" },
  { key: "collections", label: "Popular collections" },
  { key: "mostHearted", label: "Most hearted" },
  { key: "acceptingOffers", label: "Accepting offers" },
] as const;
type View = (typeof VIEWS)[number]["key"];
const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5";

/** Homepage and direct activity links: public Vault items and collections, never values or costs. */
export function HomeVaultDiscovery({ viewerId, to = "/vault/discover", owner, item }: { viewerId: string | null; /** Where View All leads; the discovery page itself passes none. */ to?: string | undefined; owner?: string; item?: string }) {
  useTxLanguage();
  const { preferences } = useDiscoveryPreferences();
  const [search, setSearch] = useState("");
  const load = useServerFn(getVaultDiscovery);
  const [data, setData] = useState<Loaded | null>(null);
  const [view, setView] = useState<View>("recent");
  const [category, setCategory] = useState("all");
  useEffect(() => { let live = true; setData(null); const data = owner || item ? { data: { ...(owner ? { owner } : {}), ...(item ? { item } : {}) } } : undefined; load(data).then((r) => { if (live) setData(r); }, () => { if (live) setData({ ok: false, heartsOn: false, discovery: { recent: [], acceptingOffers: [], mostHearted: [], collections: [], categories: [] } }); }); return () => { live = false; }; }, [load, owner, item]);

  const d = data?.discovery;
  const inCategory = (items: PublicVaultItem[]) => items.filter(i => (category === "all" || vaultCategoryKey(i.category) === category) && (!search.trim() || `${i.name} ${i.category ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())) && discoveryAllowed(preferences, i.name, [i.category], !!search.trim() || category !== "all")).slice(0, to ? 5 : 50);
  const items = !d || view === "collections" ? [] : inCategory(d[view]);
  const eligibleItems = [...(d?.recent ?? []), ...(d?.acceptingOffers ?? []), ...(d?.mostHearted ?? [])].filter(i => discoveryAllowed(preferences, i.name, [i.category]));
  const collections = (d?.collections ?? []).flatMap(c => {
    const eligible = eligibleItems.filter(i => i.ownerId === c.ownerId);
    if (!c.ownerName || (preferences.exclusions.length && !eligible.length)) return [];
    return [{ ...c, cover: preferences.exclusions.length ? eligible.find(i => i.imageUrl)?.imageUrl ?? null : c.cover }];
  });
  const empty: Record<View, string> = {
    recent: "No public Vault items yet. Members who make their Vault public appear here.",
    collections: "No public collections yet.",
    mostHearted: data?.heartsOn ? "No hearted items yet." : "Hearts on Vault items are not switched on yet.",
    acceptingOffers: "No public Vault items are accepting offers right now.",
  };

  return (
    <HomeSection title="Public Vault" subtitle="Public collections and items members chose to share" {...(to ? { to } : {})} seeAllLabel="View All" icon={Gem}>
      <div className="mb-3 flex flex-col gap-2">
        {!to && <Input type="search" value={search} onChange={e => setSearch(e.target.value)} maxLength={120} aria-label={tx("Search public Vault items")} placeholder={tx("Search public Vault items")} />}
        <div role="tablist" aria-label="Vault discovery views" className="no-scrollbar flex gap-2 overflow-x-auto">
          {VIEWS.map((v) => <button key={v.key} role="tab" type="button" aria-selected={view === v.key} onClick={() => setView(v.key)} className={`pb-chip shrink-0 ${view === v.key ? "bg-primary text-primary-foreground" : ""}`}>{v.label}</button>)}
        </div>
        {d && d.categories.length > 1 && view !== "collections" && (
          <div role="group" aria-label="Vault categories" className="no-scrollbar flex gap-2 overflow-x-auto">
            <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")} className={`pb-chip shrink-0 ${category === "all" ? "bg-primary text-primary-foreground" : ""}`}>All categories</button>
            {d.categories.slice(0, 12).map((c) => <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)} className={`pb-chip shrink-0 ${category === c.key ? "bg-primary text-primary-foreground" : ""}`}>{c.label}</button>)}
          </div>
        )}
      </div>
      {!data ? <HomeNote icon={Gem}>Loading public Vaults…</HomeNote>
        : !data.ok ? <HomeNote role="alert" tone="error">Public Vaults couldn’t load.</HomeNote>
        : view === "collections" ? (collections.length === 0 ? <HomeNote icon={Gem}>{empty.collections}</HomeNote> : (
          <div className={GRID}>
            {collections.slice(0, to ? 5 : 50).map((c) => (
              <Link key={c.ownerId} to="/@{$username}" params={{ username: c.ownerName ?? "" }} className="home-card group flex min-w-0 flex-col overflow-hidden">
                <div className="aspect-[3/4] overflow-hidden bg-muted">{c.cover ? <img src={c.cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}</div>
                <div className="p-3"><p className="truncate text-sm font-semibold">@{c.ownerName}</p><p className="text-xs text-muted-foreground">{c.items} public item{c.items === 1 ? "" : "s"}</p></div>
              </Link>
            ))}
          </div>
        )) : items.length === 0 ? <HomeNote icon={Gem}>{empty[view]}</HomeNote>
        : <div className={GRID}>{items.map((i) => <VaultItemCard key={i.id} item={i} viewerId={viewerId} heartsOn={data.heartsOn} />)}</div>}
    </HomeSection>
  );
}
