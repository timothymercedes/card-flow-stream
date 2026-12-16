import { StorageImage } from '@/components/StorageMedia';
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gem } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { HomeNote, HomeSection } from "@/components/HomeSection";
import { VaultItemCard } from "@/components/VaultItemCard";
import { getVaultDiscovery } from "@/lib/vaultPublic.functions";
import { VAULT_DEPARTMENTS, vaultCategories, vaultCategoryKey, vaultDepartment, type PublicVaultItem } from "@/lib/vaultPublic";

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
export function HomeVaultDiscovery({ viewerId, to = "/vault/discover", owner, item }: { viewerId: string | null; /** Where View All leads; the full Public Vault page passes null and shows everything. */ to?: string | null; owner?: string; item?: string }) {
  useTxLanguage();
  const { preferences } = useDiscoveryPreferences();
  const [search, setSearch] = useState("");
  const load = useServerFn(getVaultDiscovery);
  const [data, setData] = useState<Loaded | null>(null);
  // The full page opens on member collections (one entry per member); one member's Vault or a linked item opens on the items.
  const [view, setView] = useState<View>(!to && !owner && !item ? "collections" : "recent");
  const [category, setCategory] = useState("all");
  const [department, setDepartment] = useState("all");
  const full = !to;
  useEffect(() => { setView(!to && !owner && !item ? "collections" : "recent"); }, [to, owner, item]);
  useEffect(() => { let live = true; setData(null); const data = owner || item || full ? { data: { ...(owner ? { owner } : {}), ...(item ? { item } : {}), ...(full ? { full: true } : {}) } } : undefined; load(data).then((r) => { if (live) setData(r); }, () => { if (live) setData({ ok: false, heartsOn: false, discovery: { recent: [], acceptingOffers: [], mostHearted: [], collections: [], categories: [] } }); }); return () => { live = false; }; }, [load, owner, item, full]);

  const d = data?.discovery;
  const inCategory = (items: PublicVaultItem[]) => items.filter(i => (department === "all" || vaultDepartment(i.category) === department) && (category === "all" || vaultCategoryKey(i.category) === category) && (!search.trim() || `${i.name} ${i.category ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())) && discoveryAllowed(preferences, i.name, [i.category], !!search.trim() || category !== "all" || department !== "all")).slice(0, full ? 300 : 5);
  const items = !d || view === "collections" ? [] : inCategory(d[view]);
  const eligibleItems = [...(d?.recent ?? []), ...(d?.acceptingOffers ?? []), ...(d?.mostHearted ?? [])].filter(i => discoveryAllowed(preferences, i.name, [i.category]));
  const collections = (d?.collections ?? []).flatMap(c => {
    const eligible = eligibleItems.filter(i => i.ownerId === c.ownerId);
    if (!c.ownerName || (preferences.exclusions.length && !eligible.length)) return [];
    return [{ ...c, cover: preferences.exclusions.length ? eligible.find(i => i.imageUrl)?.imageUrl ?? null : c.cover }];
  });
  // Categories inside the chosen department, taken from what members actually added.
  const subCategories = !d || view === "collections" ? [] : vaultCategories(d[view].filter(i => department === "all" || vaultDepartment(i.category) === department));
  // The collection owners' own pictures, from the public profile projection only.
  const ownerIds = full ? collections.map((c) => c.ownerId).slice(0, 50) : [];
  const avatars = useQuery({
    queryKey: ["vault-collection-owners", ownerIds.join(",")], enabled: ownerIds.length > 0, staleTime: 300_000,
    queryFn: async () => {
      const { data } = await supabase.rpc("public_profiles_by_ids", { _ids: ownerIds });
      return Object.fromEntries(((data ?? []) as Array<{ id: string; avatar_url: string | null }>).map((r) => [r.id, r.avatar_url]));
    },
  });
  const views = full ? [VIEWS[1], VIEWS[0], VIEWS[2], VIEWS[3]] : VIEWS;
  const filtered = department !== "all" || category !== "all" || !!search.trim();
  const empty: Record<View, string> = {
    recent: "No public Vault items yet. Members who make their Vault public appear here.",
    collections: "No public collections yet.",
    mostHearted: data?.heartsOn ? "No hearted items yet." : "Hearts on Vault items are not switched on yet.",
    acceptingOffers: "No public Vault items are accepting offers right now.",
  };

  return (
    <HomeSection title="Public Vault" subtitle="Public collections and items members chose to share" {...(to ? { to } : {})} seeAllLabel="View All" icon={Gem}>
      <div className="mb-3 flex flex-col gap-2">
        {full && <Input type="search" value={search} onChange={e => setSearch(e.target.value)} maxLength={120} aria-label={tx("Search public Vault items")} placeholder={tx("Search public Vault items")} />}
        <div role="tablist" aria-label="Vault discovery views" className="no-scrollbar flex gap-2 overflow-x-auto">
          {views.map((v) => <button key={v.key} role="tab" type="button" aria-selected={view === v.key} onClick={() => setView(v.key)} className={`pb-chip shrink-0 ${view === v.key ? "bg-primary text-primary-foreground" : ""}`}>{v.label}</button>)}
        </div>
        {full && view !== "collections" && (
          <div role="group" aria-label="Vault departments" data-testid="vault-departments" className="no-scrollbar flex gap-2 overflow-x-auto">
            <button type="button" aria-pressed={department === "all"} onClick={() => { setDepartment("all"); setCategory("all"); }} className={`pb-chip shrink-0 ${department === "all" ? "bg-primary text-primary-foreground" : ""}`}>{tx("All items")}</button>
            {VAULT_DEPARTMENTS.map((c) => <button key={c.key} type="button" aria-pressed={department === c.key} onClick={() => { setDepartment(c.key); setCategory("all"); }} className={`pb-chip shrink-0 ${department === c.key ? "bg-primary text-primary-foreground" : ""}`}>{tx(c.label)}</button>)}
          </div>
        )}
        {subCategories.length > 1 && (
          <div role="group" aria-label="Vault categories" className="no-scrollbar flex gap-2 overflow-x-auto">
            <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")} className={`pb-chip shrink-0 ${category === "all" ? "bg-primary text-primary-foreground" : ""}`}>{tx("All categories")}</button>
            {subCategories.slice(0, 12).map((c) => <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)} className={`pb-chip shrink-0 ${category === c.key ? "bg-primary text-primary-foreground" : ""}`}>{c.label}</button>)}
          </div>
        )}
      </div>
      {!data ? <HomeNote icon={Gem}>Loading public Vaults…</HomeNote>
        : !data.ok ? <HomeNote role="alert" tone="error">Public Vaults couldn’t load.</HomeNote>
        : view === "collections" ? (collections.length === 0 ? <HomeNote icon={Gem}>{empty.collections}</HomeNote> : (
          full ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="vault-collections">
              {collections.slice(0, 50).map((c) => {
                const thumbs = [...new Map((d?.recent ?? []).filter((i) => i.ownerId === c.ownerId && i.imageUrl).map((i) => [i.id, i])).values()].slice(0, 4);
                const avatar = avatars.data?.[c.ownerId];
                return (
                  <Link key={c.ownerId} to="/vault/discover" search={{ owner: c.ownerName ?? "" }} className="home-card group flex min-w-0 flex-col gap-3 p-3" data-testid="vault-collection">
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                      <span className="block h-11 w-11 overflow-hidden rounded-full bg-muted ring-1 ring-primary/40">
                        {avatar ? <StorageImage src={avatar} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-sm font-bold">{(c.ownerName ?? "?")[0]?.toUpperCase()}</span>}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-primary">@{c.ownerName}</p>
                        <p className="text-xs text-muted-foreground">{c.items} public item{c.items === 1 ? "" : "s"}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {thumbs.map((i) => <StorageImage key={i.id} src={i.imageUrl ?? ""} alt={i.name} loading="lazy" decoding="async" className="aspect-square w-full rounded-md bg-muted object-contain ring-1 ring-border" />)}
                    </div>
                    <p className="text-xs font-semibold">{c.items > thumbs.length ? `+${c.items - thumbs.length} ${tx("more")} · ` : ""}<span className="text-primary">{tx("View Vault")}</span></p>
                  </Link>
                );
              })}
            </div>
          ) : (
          <div className={GRID}>
            {collections.slice(0, 5).map((c) => (
              <Link key={c.ownerId} to="/@{$username}" params={{ username: c.ownerName ?? "" }} className="home-card group flex min-w-0 flex-col overflow-hidden">
                <div className="aspect-[3/4] overflow-hidden bg-muted">{c.cover ? <StorageImage src={c.cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}</div>
                <div className="p-3"><p className="truncate text-sm font-semibold">@{c.ownerName}</p><p className="text-xs text-muted-foreground">{c.items} public item{c.items === 1 ? "" : "s"}</p></div>
              </Link>
            ))}
          </div>
          )
        )) : items.length === 0 ? <HomeNote icon={Gem}>{filtered ? tx("No public Vault items here yet.") : empty[view]}</HomeNote>
        : <div className={GRID} data-testid="vault-discovery-grid">{items.map((i) => <VaultItemCard key={i.id} item={i} viewerId={viewerId} heartsOn={data.heartsOn} />)}</div>}
    </HomeSection>
  );
}
