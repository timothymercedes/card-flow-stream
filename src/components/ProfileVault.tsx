import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Lock } from "lucide-react";
import { getProfileVault } from "@/lib/vaultPublic.functions";
import { vaultCategories, vaultCategoryKey } from "@/lib/vaultPublic";
import { VaultItemCard } from "@/components/VaultItemCard";
import { VaultOfferDialog, type VaultOfferTarget } from "@/components/VaultOfferDialog";

type Loaded = Awaited<ReturnType<typeof getProfileVault>>;

/** The Vault tab on a member's profile. Shows only what this viewer may see; never values, costs or totals. */
export function ProfileVault({ username, viewerId }: { username: string; viewerId: string | null }) {
  const load = useServerFn(getProfileVault);
  const [state, setState] = useState<Loaded | "loading" | "error">("loading");
  const [category, setCategory] = useState("all");
  const [offersOnly, setOffersOnly] = useState(false);
  const [offerTarget, setOfferTarget] = useState<VaultOfferTarget | null>(null);
  useEffect(() => {
    let live = true;
    setState("loading"); setCategory("all"); setOffersOnly(false); setOfferTarget(null);
    load({ data: { username } }).then((r) => { if (live) setState(r); }, () => { if (live) setState("error"); });
    return () => { live = false; };
  }, [username, viewerId, load]);

  const items = typeof state === "object" ? state.items : [];
  const categories = useMemo(() => vaultCategories(items), [items]);
  const shown = items.filter((i) => (category === "all" || vaultCategoryKey(i.category) === category) && (!offersOnly || i.acceptsOffers));

  if (state === "loading") return <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading Vault" /></div>;
  if (state === "error" || !state.ok) return <p role="alert" className="rounded-xl bg-card p-6 text-center text-sm text-muted-foreground">This Vault could not be loaded. Please try again.</p>;
  if (!items.length) return (
    <div className="rounded-xl bg-card p-8 text-center">
      <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
      <h3 className="mt-2 text-sm font-bold">{state.mine ? "Your Vault has no items yet." : "Nothing to show here."}</h3>
      <p className="mt-1 text-xs text-muted-foreground">{state.mine ? "Add items in your Vault and choose who can see them." : state.signedIn ? "This member keeps their Vault private, or shares it only with followers." : "This Vault may be shared with followers only. Sign in to see what is shared with you."}</p>
      {state.mine && <Link to="/vault" className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Open my Vault</Link>}
    </div>
  );

  return (
    <section aria-label="Vault" data-testid="profile-vault" className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="min-w-0 text-xs text-muted-foreground">{items.length} item{items.length === 1 ? "" : "s"} shared with you{state.mine ? " (this is what you can see; visitors see only what your privacy settings allow)" : ""}.</p>
        {state.mine && <Link to="/vault" className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-bold">Manage Vault</Link>}
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Vault filters">
        <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")} className={`pb-chip shrink-0 ${category === "all" ? "bg-primary text-primary-foreground" : ""}`}>All</button>
        {categories.map((c) => <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)} className={`pb-chip shrink-0 ${category === c.key ? "bg-primary text-primary-foreground" : ""}`}>{c.label} <span className="tabular-nums opacity-70">{c.count}</span></button>)}
        <button type="button" aria-pressed={offersOnly} onClick={() => setOffersOnly((v) => !v)} className={`pb-chip shrink-0 ${offersOnly ? "bg-primary text-primary-foreground" : ""}`}>Accepting offers</button>
      </div>
      {state.wholeVaultOffers === true && !state.mine && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border p-3">
          <p className="min-w-0 text-xs text-muted-foreground">This member is open to offers for their whole eligible collection.</p>
          {viewerId && items[0] && <button type="button" onClick={() => setOfferTarget({ ownerId: items[0]!.ownerId, ownerName: username, cardId: null, itemName: null })} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">Offer for all</button>}
        </div>
      )}
      {shown.length === 0 ? <p className="rounded-xl bg-card p-6 text-center text-sm text-muted-foreground">No items match these filters.</p>
        : <div className="pb-product-grid">{shown.map((i) => <VaultItemCard key={i.id} item={i} viewerId={viewerId} heartsOn={state.heartsOn} showOwner={false} onOffer={(it) => setOfferTarget({ ownerId: it.ownerId, ownerName: username, cardId: it.id, itemName: it.name })} />)}</div>}
      <VaultOfferDialog target={offerTarget} onClose={() => setOfferTarget(null)} />
    </section>
  );
}
