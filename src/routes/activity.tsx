import { MemberAttention } from "@/components/MemberAttention";
import { AccountSyncNote } from "@/components/AccountSyncNote";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Clock, History, Search, ShoppingCart, Store, Trash2, Video, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PageTitle } from "@/components/PageKit";
import { useAuth } from "@/hooks/useAuth";
import { useActivityHistory } from "@/hooks/useActivityHistory";
import { useRecentSearches } from "@/hooks/useSmartSearch";
import { clearViewed, removeViewed, setTracking, type ViewedEntry } from "@/lib/activityHistory";
import { AVAILABILITY_LABEL, listingAvailability } from "@/lib/listingAvailability";
import { readAvailability } from "@/lib/marketplaceSearch";
import { reelDrafts, REEL_DRAFTS_CHANGED, type ReelDraftRecord } from "@/lib/reelDrafts";
import { composerDrafts, COMPOSER_DRAFTS_CHANGED, listingDraftFields, postDraftFields, vaultDraftFields } from "@/lib/composerDrafts";
import { PenLine } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { tx, useTxLanguage } from "@/lib/phase2Text";

export const Route = createFileRoute("/activity")({
  component: YourActivity,
  head: () => ({ meta: [
    { title: "Your Activity — PullBid Live" },
    { name: "description", content: "Pick up where you left off on PullBid Live: recently viewed items and stores, recent searches, drafts and your cart." },
    { property: "og:title", content: "Your Activity — PullBid Live" },
    { property: "og:description", content: "Recently viewed items, recent searches, drafts and your cart, in one private place." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
});

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function SearchList({ scope, title }: { scope: "global" | "market"; title: string }) {
  const { recent, forget, clear } = useRecentSearches(scope);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {recent.length > 0 && <button type="button" onClick={clear} className="min-h-9 text-xs font-semibold text-primary underline-offset-2 hover:underline">{tx("Clear")}</button>}
      </div>
      {recent.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">{tx("No recent searches.")}</p> : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {recent.map((term) => (
            <li key={term} className="pb-chip flex items-center gap-1 pr-1">
              {scope === "global"
                ? <Link to="/discover" search={{ q: term }} className="max-w-40 truncate py-1 pl-1 text-sm">{term}</Link>
                : <Link to="/market" search={{ q: term }} className="max-w-40 truncate py-1 pl-1 text-sm">{term}</Link>}
              <button type="button" aria-label={tx("Remove {{label}} from recent searches", { label: term })} onClick={() => forget(term)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-muted"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function YourActivity() {
  useTxLanguage();
  const { user, loading } = useAuth();
  const { history, ready, save } = useActivityHistory(user?.id);
  const products = history.viewed.filter((v) => v.kind === "product");
  const stores = history.viewed.filter((v) => v.kind === "store");
  const ids = products.map((p) => p.id);
  // Prices, stock and availability are never trusted from history: each viewed item is rechecked before it is shown as buyable.
  const fresh = useQuery({ queryKey: ["activity-availability", ids], enabled: ids.length > 0, staleTime: 15_000, retry: false, queryFn: () => readAvailability(ids) });
  const cart = useQuery({ queryKey: ["activity-cart", user?.id], enabled: !!user, staleTime: 15_000, retry: false, queryFn: async () => {
    const { count, error } = await supabase.from("orders").select("id", { count: "exact", head: true }).eq("buyer_id", user!.id).eq("payment_status", "awaiting_payment");
    if (error) throw error; return count ?? 0;
  } });
  const [drafts, setDrafts] = useState<ReelDraftRecord[] | null>(null);
  // The unfinished Community post kept on this device: its first words, or what was attached.
  const [postDraft, setPostDraft] = useState<string | null | undefined>(undefined);
  const [listingDraft, setListingDraft] = useState<string | null>(null);
  const [vaultDraft, setVaultDraft] = useState<string | null>(null);
  useEffect(() => {
    if (!user) { setPostDraft(undefined); setListingDraft(null); setVaultDraft(null); return; }
    let live = true;
    const loadListing = () => void composerDrafts.get(user.id, "listing").then((d) => { if (live) setListingDraft(d ? (listingDraftFields(d.fields).text.title?.trim() || tx("Untitled listing")).slice(0, 80) : null); }).catch(() => { if (live) setListingDraft(null); });
    const loadVault = () => void composerDrafts.get(user.id, "vault").then((d) => { if (live) setVaultDraft(d ? (vaultDraftFields(d.fields).name.trim() || tx("Unnamed item")).slice(0, 80) : null); }).catch(() => { if (live) setVaultDraft(null); });
    loadVault(); window.addEventListener(COMPOSER_DRAFTS_CHANGED, loadVault);
    loadListing(); window.addEventListener(COMPOSER_DRAFTS_CHANGED, loadListing);
    const load = () => void composerDrafts.get(user.id, "post").then((d) => {
      if (!live) return;
      const text = d ? postDraftFields(d.fields).caption.trim() : "";
      setPostDraft(!d ? null : text ? text.slice(0, 80) : d.files[0]?.type.startsWith("video/") ? tx("A video, ready to post") : tx("A photo, ready to post"));
    }).catch(() => { if (live) setPostDraft(null); });
    load(); window.addEventListener(COMPOSER_DRAFTS_CHANGED, load);
    return () => { live = false; window.removeEventListener(COMPOSER_DRAFTS_CHANGED, load); window.removeEventListener(COMPOSER_DRAFTS_CHANGED, loadListing); window.removeEventListener(COMPOSER_DRAFTS_CHANGED, loadVault); };
  }, [user?.id]);
  useEffect(() => {
    if (!user) { setDrafts(null); return; }
    let live = true; const load = () => void reelDrafts.list(user.id).then((d) => { if (live) setDrafts(d); }).catch(() => { if (live) setDrafts([]); });
    load(); window.addEventListener(REEL_DRAFTS_CHANGED, load);
    return () => { live = false; window.removeEventListener(REEL_DRAFTS_CHANGED, load); };
  }, [user]);

  const status = (entry: ViewedEntry) => {
    if (fresh.isLoading) return "Checking availability…";
    if (fresh.isError) return "Availability could not be checked";
    return tx(AVAILABILITY_LABEL[listingAvailability(fresh.data?.find((l) => l.id === entry.id))]);
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5">
        <MemberAttention className="" />
        <header className="pb-hero p-4 sm:p-5">
          <PageTitle icon={History} tone="primary" title={<>{tx("Your Activity")}</>} subtitle={<>{tx("Pick up where you left off. Only you can see this.")}</>} />
        </header>
        {!user ? (
          <div className="pb-panel p-5 text-center text-sm">
            <p className="text-muted-foreground">{loading ? tx("Loading…") : tx("Sign in to see your activity.")}</p>
            {!loading && <Button asChild size="sm" className="mt-3"><Link to="/auth" search={{ returnTo: "/activity" }}>{tx("Sign in")}</Link></Button>}
          </div>
        ) : (
          <>
            <section aria-labelledby="act-continue" className="pb-panel p-4 sm:p-5">
              <h2 id="act-continue" className="text-base font-bold">{tx("Continue")}</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                <li><Link to="/cart" className="pb-card flex min-h-14 items-center gap-3 p-3"><ShoppingCart className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block text-sm font-semibold">{tx("Your cart")}</span><span className="block text-xs text-muted-foreground" data-testid="activity-cart">{cart.isLoading ? tx("Checking…") : cart.isError ? tx("Could not be checked — open your cart") : cart.data === 0 ? tx("Nothing waiting for payment") : `${cart.data} item${cart.data === 1 ? "" : "s"} waiting for payment — prices and stock are rechecked in the cart`}</span></span></Link></li>
                <li><Link to="/feed" hash="feed-composer" className="pb-card flex min-h-14 items-center gap-3 p-3"><PenLine className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block text-sm font-semibold">{tx("Post draft")}</span><span className="block truncate text-xs text-muted-foreground" data-testid="activity-post-draft">{postDraft === undefined ? tx("Checking…") : postDraft === null ? tx("No drafts on this device") : postDraft}</span></span></Link></li>
                {listingDraft && <li><Link to="/listings/new" className="pb-card flex min-h-14 items-center gap-3 p-3"><Store className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block text-sm font-semibold">{tx("Listing draft")}</span><span className="block truncate text-xs text-muted-foreground" data-testid="activity-listing-draft">{listingDraft}</span></span></Link></li>}
                {vaultDraft && <li><Link to="/vault" search={{ new: "item" }} className="pb-card flex min-h-14 items-center gap-3 p-3"><PenLine className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block text-sm font-semibold">{tx("Vault item draft")}</span><span className="block truncate text-xs text-muted-foreground" data-testid="activity-vault-draft">{vaultDraft}</span></span></Link></li>}
                <li><Link to="/reels/new" className="pb-card flex min-h-14 items-center gap-3 p-3"><Video className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0"><span className="block text-sm font-semibold">{tx("Reel drafts")}</span><span className="block text-xs text-muted-foreground" data-testid="activity-drafts">{drafts === null ? tx("Checking…") : drafts.length === 0 ? tx("No drafts on this device") : `${drafts.length} draft${drafts.length === 1 ? "" : "s"} saved on this device`}</span></span></Link></li>
              </ul>
            </section>

            <section aria-labelledby="act-products" className="pb-panel p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 id="act-products" className="text-base font-bold">{tx("Recently viewed items")}</h2>
                {history.viewed.length > 0 && <Button variant="outline" size="sm" onClick={() => { save(clearViewed(history)); toast.success(tx("Viewing history cleared")); }}><Trash2 className="mr-1 h-4 w-4" aria-hidden="true" />{tx("Clear all")}</Button>}
              </div>
              {!history.tracking ? <p className="mt-2 text-sm text-muted-foreground">{tx("Viewing history is switched off, so nothing is being kept.")}</p>
                : !ready ? <p className="mt-2 text-sm text-muted-foreground">{tx("Loading…")}</p>
                : products.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{tx("Items you open in the Marketplace appear here.")}</p> : (
                <ul className="mt-3 space-y-2" data-testid="activity-products">
                  {products.map((p) => (
                    <li key={p.id} className="pb-card grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-2">
                      <Link to="/market/$id" params={{ id: p.id }} className="h-14 w-14 overflow-hidden rounded-lg bg-muted">{p.image && <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" />}</Link>
                      <div className="min-w-0">
                        <Link to="/market/$id" params={{ id: p.id }} className="block truncate text-sm font-semibold hover:text-primary">{p.title}</Link>
                        <p className="text-xs text-muted-foreground"><span data-testid="activity-status">{status(p)}</span> · <Clock className="inline h-3 w-3" aria-hidden="true" /> {when(p.at)}</p>
                      </div>
                      <button type="button" aria-label={tx("Remove {{label}} from your history", { label: p.title })} onClick={() => save(removeViewed(history, "product", p.id))} className="grid h-11 w-11 place-items-center rounded-full hover:bg-muted"><X className="h-4 w-4" aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="act-stores" className="pb-panel p-4 sm:p-5">
              <h2 id="act-stores" className="text-base font-bold">{tx("Recently viewed stores")}</h2>
              {!history.tracking ? <p className="mt-2 text-sm text-muted-foreground">{tx("Viewing history is switched off.")}</p>
                : stores.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{tx("Stores you visit appear here.")}</p> : (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="activity-stores">
                  {stores.map((s) => (
                    <li key={s.id} className="pb-card grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 p-2">
                      <Store className="ml-1 h-5 w-5 text-primary" aria-hidden="true" />
                      <Link to="/seller/$username" params={{ username: s.id }} className="truncate text-sm font-semibold hover:text-primary">{s.title}</Link>
                      <button type="button" aria-label={tx("Remove {{label}} from your history", { label: s.title })} onClick={() => save(removeViewed(history, "store", s.id))} className="grid h-11 w-11 place-items-center rounded-full hover:bg-muted"><X className="h-4 w-4" aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="act-searches" className="pb-panel space-y-4 p-4 sm:p-5">
              <h2 id="act-searches" className="flex items-center gap-2 text-base font-bold"><Search className="h-4 w-4 text-primary" aria-hidden="true" />{tx("Recent searches")}</h2>
              <SearchList scope="global" title={tx("Everywhere")} />
              <SearchList scope="market" title={tx("Marketplace")} />
            </section>

            <section aria-labelledby="act-privacy" className="pb-panel p-4 sm:p-5">
              <h2 id="act-privacy" className="text-base font-bold">{tx("History settings")}</h2>
              <label className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <span className="min-w-0"><span className="block text-sm font-semibold">{tx("Keep my viewing history")}</span><span className="block text-xs text-muted-foreground">{tx("Switching this off stops recording and erases the items and stores kept here.")}</span></span>
                <Switch checked={history.tracking} onCheckedChange={(on) => { save(setTracking(history, on)); toast.success(on ? tx("Viewing history is on") : tx("Viewing history is off and erased")); }} aria-label={tx("Keep my viewing history")} />
              </label>
              <AccountSyncNote what="Your history and recent searches are" className="mt-3 text-xs text-muted-foreground" />
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
