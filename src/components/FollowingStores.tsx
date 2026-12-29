import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Package, Paintbrush, Radio, Settings2, Store, Tag, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { EmptyPanel, PostTime } from "@/components/PageKit";
import { StoreLayoutRating } from "@/components/StoreLayoutRating";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import {
  STORE_ALERT_KEYS, STORE_ALERT_LABELS, STORE_FILTERS, STORE_FILTER_LABELS, priceDropPercent, readFollowedStores, readStoreCards, storeMoney,
  type FollowedStore, type StoreAlertKey, type StoreCard, type StoreCardItem, type StoreFilter,
} from "@/lib/followingStores";

const KIND_META = {
  new_arrivals: { icon: Package, label: "New arrivals" }, price_drop: { icon: TrendingDown, label: "Price drop" }, restock: { icon: Tag, label: "Back in stock" },
  store_update: { icon: Paintbrush, label: "Store update" }, live_show: { icon: CalendarDays, label: "Live show" },
} as const;

function CardLink({ card, className, children, label }: { card: StoreCard; className?: string; children: React.ReactNode; label?: string }) {
  const t = card.target;
  if (t.type === "listing") return <Link to="/market/$id" params={{ id: t.id }} className={className} aria-label={label}>{children}</Link>;
  if (t.type === "show") return <Link to="/shows/$id" params={{ id: t.id }} className={className} aria-label={label}>{children}</Link>;
  if (t.type === "live") return <Link to="/live/$id" params={{ id: t.id }} className={className} aria-label={label}>{children}</Link>;
  return <Link to="/seller/$username" params={{ username: t.id }} className={className} aria-label={label}>{children}</Link>;
}

function ItemTile({ item }: { item: StoreCardItem }) {
  return (
    <Link to="/market/$id" params={{ id: item.id }} className="group block min-w-0 overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      <span className="relative block aspect-square bg-muted">
        {item.image && <StorageImage src={item.image} alt={item.title} loading="lazy" decoding="async" className={`h-full w-full object-contain${item.sold ? " opacity-75" : ""}`} />}
        {item.sold && <span data-testid="store-item-sold" className="absolute left-1.5 top-1.5 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-destructive-foreground">{tx("Sold")}</span>}
      </span>
      <span className="block p-2">
        <span className="block truncate text-xs font-semibold">{item.title}</span>
        {item.price !== null && <span className="block text-xs font-black text-primary">{item.auction ? tx("Bid {{price}}", { price: storeMoney(item.price)! }) : storeMoney(item.price)}</span>}
      </span>
    </Link>
  );
}

function ActivityCard({ card, userId }: { card: StoreCard; userId: string }) {
  const meta = KIND_META[card.kind]; const Icon = card.kind === "live_show" && card.liveNow ? Radio : meta.icon;
  const drop = priceDropPercent(card.oldPrice, card.newPrice);
  const allSold = card.kind === "new_arrivals" ? card.items.length > 0 && card.items.every(i => i.sold) : card.sold;
  const badgeLabel = allSold ? tx("Sold") : card.kind === "live_show" && card.flex ? tx("Flex Live") : card.kind === "live_show" && card.liveNow ? tx("Live now") : tx(meta.label);
  return (
    <article data-testid="store-activity" data-kind={card.kind} className="pb-panel overflow-hidden p-0">
      {card.kind === "store_update" && card.banner && <CardLink card={card} className="block" label={tx("Visit {{store}}", { store: card.shopName })}><StorageImage src={card.banner} alt="" loading="lazy" decoding="async" className="aspect-[3/1] w-full bg-muted object-cover" /></CardLink>}
      <div className="space-y-3 p-3 sm:p-4">
        <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <Link to="/seller/$username" params={{ username: card.username }} aria-label={tx("Visit {{store}}", { store: card.shopName })} className="block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-muted ring-1 ring-border">
            {card.logo ? <StorageImage src={card.logo} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center"><Store className="h-5 w-5 text-muted-foreground" aria-hidden="true" /></span>}
          </Link>
          <div className="min-w-0">
            <Link to="/seller/$username" params={{ username: card.username }} className="block truncate text-sm font-bold hover:underline">{card.shopName}</Link>
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><span className="truncate">@{card.username}</span><PostTime iso={card.createdAt} /></p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${allSold ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-primary"}`}>
            {card.unread && <span data-testid="store-activity-new" className="h-2 w-2 rounded-full bg-primary" aria-label={tx("New")} />}
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />{badgeLabel}
          </span>
        </header>

        {card.kind === "new_arrivals" && (
          <>
            <p className="text-sm">{card.count > 1 ? tx("{{store}} added {{count}} new items.", { store: card.shopName, count: card.count }) : tx("{{store}} listed a new item.", { store: card.shopName })}</p>
            <div className={`grid gap-2 ${card.items.length > 1 ? "grid-cols-2 sm:grid-cols-3" : "max-w-48 grid-cols-1"}`}>{card.items.map(item => <ItemTile key={item.id} item={item} />)}</div>
            {card.count > card.items.length && <Link to="/seller/$username" params={{ username: card.username }} className="inline-block text-xs font-bold text-primary hover:underline">{tx("See all {{count}} in the store", { count: card.count })}</Link>}
          </>
        )}
        {(card.kind === "price_drop" || card.kind === "restock") && (
          <CardLink card={card} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border p-2 transition-colors hover:border-primary/60">
            <span className="relative block h-20 w-20 overflow-hidden rounded-lg bg-muted">
              {card.image && <StorageImage src={card.image} alt={card.title ?? ""} loading="lazy" decoding="async" className={`h-full w-full object-contain${card.sold ? " opacity-75" : ""}`} />}
              {card.sold && <span data-testid="store-item-sold" className="absolute left-1 top-1 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold uppercase text-destructive-foreground">{tx("Sold")}</span>}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{card.title}</span>
              {card.kind === "restock" ? <span className="block text-sm font-black text-primary">{tx("Back in stock")}{card.newPrice !== null ? ` · ${storeMoney(card.newPrice)}` : ""}</span> : (
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className="text-base font-black text-primary">{storeMoney(card.newPrice)}</span>
                  {drop !== null && <><span className="text-xs text-muted-foreground line-through">{storeMoney(card.oldPrice)}</span><span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-bold text-primary">{tx("{{percent}}% off", { percent: drop })}</span></>}
                </span>
              )}
            </span>
          </CardLink>
        )}
        {card.kind === "store_update" && (
          <>
            <p className="text-sm">{card.firstPublication ? tx("{{store}} just published its store design.", { store: card.shopName }) : tx("{{store}} redesigned its store.", { store: card.shopName })} {tx("Take a look and rate the layout.")}</p>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
              <StoreLayoutRating sellerId={card.sellerId} userId={userId} compact />
              <Button asChild size="sm" className="min-h-11"><Link to="/seller/$username" params={{ username: card.username }}><Store />{tx("Visit store")}</Link></Button>
            </div>
          </>
        )}
        {card.kind === "live_show" && (
          <CardLink card={card} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-border p-2 transition-colors hover:border-primary/60">
            <span className="block h-20 w-28 overflow-hidden rounded-lg bg-muted">{card.image && <StorageImage src={card.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{card.title}</span>
              <span className="block text-xs text-muted-foreground">{card.liveNow ? tx("Live now — tap to watch") : card.scheduledFor ? tx("Starts {{when}}", { when: new Date(card.scheduledFor).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) }) : ""}</span>
            </span>
          </CardLink>
        )}
      </div>
    </article>
  );
}

function ManageStores({ open, onOpenChange, userId }: { open: boolean; onOpenChange: (open: boolean) => void; userId: string }) {
  const client = useQueryClient();
  const key = ["following-stores-list", userId];
  const stores = useQuery({ queryKey: key, enabled: open, queryFn: async () => {
    const { data, error } = await supabase.rpc("following_stores_list");
    if (error) throw new Error("Followed stores unavailable.");
    return readFollowedStores(data);
  } });
  const refresh = () => { void client.invalidateQueries({ queryKey: ["following-stores"] }); void client.invalidateQueries({ queryKey: ["following-stores-unread"] }); void client.invalidateQueries({ queryKey: ["feed-follow-counts"] }); };
  const alert = useMutation({
    mutationFn: async (v: { store: FollowedStore; key: StoreAlertKey; on: boolean }) => {
      const { data, error } = await supabase.rpc("set_follow_alert", { _seller: v.store.id, _key: v.key, _on: v.on });
      if (error || data !== true) throw new Error("not saved");
      return v;
    },
    onSuccess: (v) => client.setQueryData<FollowedStore[]>(key, (list) => (list ?? []).map(s => s.id === v.store.id ? { ...s, alerts: { ...s.alerts, [v.key]: v.on } } : s)),
    onError: () => toast.error(tx("That alert choice could not be saved. Please try again.")),
  });
  const unfollow = useMutation({
    mutationFn: async (store: FollowedStore) => {
      const { error } = await supabase.from("follows").delete().eq("follower_id", userId).eq("followee_id", store.id);
      if (error) throw new Error("not removed");
      return store;
    },
    onSuccess: (store) => { client.setQueryData<FollowedStore[]>(key, (list) => (list ?? []).filter(s => s.id !== store.id)); refresh(); toast.success(tx("You no longer follow {{store}}.", { store: store.shopName })); },
    onError: () => toast.error(tx("That store could not be unfollowed. Please try again.")),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{tx("Stores you follow")}</DialogTitle><DialogDescription>{tx("Choose which alerts each store may send you, or stop following it.")}</DialogDescription></DialogHeader>
        {stores.isPending ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">{tx("Loading your stores…")}</p>
          : stores.isError ? <p role="alert" className="py-6 text-center text-sm text-destructive">{tx("Your followed stores could not be loaded.")}</p>
          : stores.data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{tx("You are not following any stores yet.")}</p>
          : <ul className="space-y-3">{stores.data.map(store => (
            <li key={store.id} data-testid="followed-store" className="rounded-xl border border-border p-3">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span className="block h-10 w-10 overflow-hidden rounded-full bg-muted">{store.logo && <StorageImage src={store.logo} alt="" className="h-full w-full object-cover" />}</span>
                <Link to="/seller/$username" params={{ username: store.username }} className="min-w-0"><span className="block truncate text-sm font-bold">{store.shopName}</span><span className="block truncate text-xs text-muted-foreground">@{store.username}</span></Link>
                <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={unfollow.isPending} onClick={() => unfollow.mutate(store)}>{tx("Unfollow")}</Button>
              </div>
              <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{tx("Alert me when this store")}</p>
              <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                {STORE_ALERT_KEYS.map(k => (
                  <label key={k} className="flex min-h-11 items-center justify-between gap-3 text-sm">
                    <span>{tx(STORE_ALERT_LABELS[k])}</span>
                    <Switch checked={store.alerts[k]} disabled={alert.isPending} aria-label={`${store.shopName}: ${tx(STORE_ALERT_LABELS[k])}`} onCheckedChange={(on) => alert.mutate({ store, key: k, on })} />
                  </label>
                ))}
              </div>
            </li>
          ))}</ul>}
      </DialogContent>
    </Dialog>
  );
}

/** Commercial activity from the stores this member follows; nothing from stores they do not follow. */
export function FollowingStores({ userId }: { userId: string }) {
  useTxLanguage();
  const client = useQueryClient();
  const [filter, setFilter] = useState<StoreFilter>("all");
  const [manage, setManage] = useState(false);
  const feed = useQuery({ queryKey: ["following-stores", userId, filter], queryFn: async () => {
    const { data, error } = await supabase.rpc("following_stores_feed", { _filter: filter, _limit: 60 });
    if (error) throw new Error("Store activity unavailable.");
    const row = (data ?? {}) as Record<string, unknown>;
    return { cards: readStoreCards(row["cards"]), stores: Number(row["stores"] ?? 0) };
  } });
  // Opening the tab marks everything shown as seen; cards already on screen keep their "new" dot until the next visit.
  const loaded = feed.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    void supabase.rpc("following_stores_mark_seen").then(({ error }) => { if (!error) client.setQueryData(["following-stores-unread", userId], 0); });
  }, [loaded, userId, client]);
  const cards = feed.data?.cards ?? [];
  return (
    <section aria-label={tx("Following Stores")} className="space-y-4" data-testid="following-stores">
      <div className="pb-panel space-y-3 p-3 sm:p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-black tracking-tight">{tx("Following Stores")}</h2>
            <p className="text-xs text-muted-foreground">{tx("New items, price drops, store updates and shows from the stores you follow.")}</p>
          </div>
          <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0" onClick={() => setManage(true)}><Settings2 />{tx("Manage stores")}</Button>
        </div>
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1" role="group" aria-label={tx("Store activity filters")}>
          {STORE_FILTERS.map(f => <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className="pb-chip">{tx(STORE_FILTER_LABELS[f])}</button>)}
        </div>
      </div>
      {feed.isPending ? <EmptyPanel role="status" compact>{tx("Loading store activity…")}</EmptyPanel>
        : feed.isError ? <div role="alert" className="py-6 text-sm text-destructive">{tx("Store activity could not be loaded.")} <Button variant="link" onClick={() => void feed.refetch()}>{tx("Retry")}</Button></div>
        : cards.length === 0 ? (
          <EmptyPanel icon={Store} title={feed.data.stores === 0 ? tx("You are not following any stores yet") : filter === "all" ? tx("Nothing new from your stores yet") : tx("Nothing here yet")}>
            {feed.data.stores === 0 ? tx("Follow a store from its page and its new items, price drops and shows will appear here.") : tx("New activity from the stores you follow will appear here.")}
          </EmptyPanel>
        ) : cards.map(card => <ActivityCard key={card.id} card={card} userId={userId} />)}
      <ManageStores open={manage} onOpenChange={setManage} userId={userId} />
    </section>
  );
}
