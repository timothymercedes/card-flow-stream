import { StorageImage } from '@/components/StorageMedia';
/**
 * PreBidPanel — viewer-facing "Pre-B" experience.
 *
 * Shows upcoming queued items (with images, prices) and lets viewers
 * interact based on each item's sale_type:
 *   - prebid:  place a pre-bid (must beat current top)
 *   - buynow:  Buy Now button — creates an order (lands in cart/orders)
 *   - offer:   submit an offer to the host
 *
 * Realtime: re-renders on auction_queue or prebids changes for this stream.
 */
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAuthGate } from "@/hooks/useAuthGate";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { buyNowQueueItem } from "@/lib/queueActions.functions";
import { toast } from "sonner";
import { X, Bookmark, Gavel, ListOrdered, Trophy, ShoppingCart, HandCoins } from "lucide-react";
import { OfferDialog } from "@/components/OfferDialog";
import { Button } from "@/components/ui/button";
import { listPublicUpcomingQueue } from "@/lib/publicUpcomingQueue";

type SaleType = "prebid" | "buynow" | "either" | "offer";

type QueueItem = {
  id: string;
  stream_id: string;
  position: number;
  title: string;
  image_url: string | null;
  description: string | null;
  starting_bid: number;
  duration_seconds: number;
  snipe_price: number | null;
  status: string;
  quantity: number | null;
  prebid_enabled: boolean;
  sale_type: SaleType | null;
  buy_now_price: number | null;
  min_offer: number | null;
  sold_to: string | null;
};

type PreBid = {
  id: string;
  queue_item_id: string;
  bidder_id: string;
  bidder_username: string | null;
  amount: number;
  created_at: string;
};

export function PreBidPanel({
  streamId,
  onClose,
}: {
  streamId: string;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const nav = useNavigate();
  const buyNowFn = useServerFn(buyNowQueueItem);
  const [offerItem, setOfferItem] = useState<QueueItem | null>(null);

  const [items, setItems] = useState<QueueItem[]>([]);
  const [prebids, setPrebids] = useState<PreBid[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!streamId) return;
    let alive = true;
    async function refresh() {
      if (!user) {
        try {
          const rows = await listPublicUpcomingQueue(streamId);
          if (alive) {
            setItems(rows.map((row) => ({ ...row, duration_seconds: 0, snipe_price: null, status: "queued", quantity: null, prebid_enabled: false, sale_type: null, buy_now_price: null, min_offer: null, sold_to: null })));
            setPrebids([]);
          }
        } catch { if (alive) { setItems([]); setPrebids([]); } }
        return;
      }
      const [q, p] = await Promise.all([
        supabase.from("auction_queue" as any).select("*").eq("stream_id", streamId)
          .in("status", ["queued"]).is("sold_to", null).order("position", { ascending: true }),
        supabase.from("prebids" as any).select("*, auction_queue!inner(stream_id)")
          .eq("auction_queue.stream_id", streamId).order("amount", { ascending: false }),
      ]);
      if (!alive) return;
      setItems(((q.data as any[]) || []) as QueueItem[]);
      setPrebids(((p.data as any[]) || []) as PreBid[]);
    }
    refresh();
    // Visitors cannot subscribe to protected rows; refresh the safe projection.
    const poll = !user ? setInterval(refresh, 10000) : undefined;
    const ch = supabase
      .channel(`prebid-${streamId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_queue", filter: `stream_id=eq.${streamId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "prebids" }, refresh)
      .subscribe();
    return () => { alive = false; clearInterval(poll); supabase.removeChannel(ch); };
  }, [streamId, user?.id]);

  const topByItem = useMemo(() => {
    const map = new Map<string, PreBid>();
    for (const b of prebids) {
      const cur = map.get(b.queue_item_id);
      if (!cur || b.amount > cur.amount) map.set(b.queue_item_id, b);
    }
    return map;
  }, [prebids]);

  async function placeBid(item: QueueItem) {
    if (!requireAuth("place a pre-bid")) return;
    if (!user) return;
    const raw = drafts[item.id];
    const amount = Number(raw);
    if (!amount || amount <= 0) return toast.error("Enter a bid amount");
    const top = topByItem.get(item.id);
    const effectiveStart = Math.max(Number(item.starting_bid) || 0, 2);
    const min = Math.max(effectiveStart, top ? top.amount + 1 : effectiveStart);
    if (amount < min) return toast.error(`Pre-bid must be at least $${min}`);
    setBusy(item.id);
    const { data: profile } = await supabase.from("profiles").select("username").eq("id", user.id).maybeSingle();
    const { error } = await supabase.from("prebids" as any).insert({
      queue_item_id: item.id,
      bidder_id: user.id,
      bidder_username: (profile as any)?.username || null,
      amount,
    });
    setBusy(null);
    if (error) return toast.error(error.message);
    setDrafts((d) => ({ ...d, [item.id]: "" }));
    toast.success(`Pre-bid placed: $${amount}`);
  }

  async function buyNow(item: QueueItem) {
    if (!requireAuth("buy this item")) return;
    setBusy(item.id);
    try {
      await buyNowFn({ data: { queueItemId: item.id } });
      toast.success("Held for you for 30 minutes — finish checkout to buy it");
      nav({ to: "/cart" });
    } catch (e: any) {
      toast.error(e?.message || "Buy Now failed");
    } finally {
      setBusy(null);
    }
  }

  function submitOffer(item: QueueItem) {
    if (!requireAuth("make an offer")) return;
    setOfferItem(item);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-card text-card-foreground shadow-2xl ring-1 ring-border md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2">
            <Gavel className="h-4 w-4 text-fuchsia-500" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Pre-B · Pre-Bid</h2>
            <span className="rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-bold text-fuchsia-600">{items.length} upcoming</span>
          </div>
          <button onClick={onClose} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 p-3">
          {items.length === 0 && (
            <div className="rounded-xl bg-muted/40 p-6 text-center text-xs text-muted-foreground">
              <ListOrdered className="mx-auto mb-2 h-6 w-6 opacity-50" />
              No upcoming items yet. The host will add items soon.
            </div>
          )}

          {items.map((it, i) => {
            const st = (it.sale_type || "prebid") as SaleType;
            const top = topByItem.get(it.id);
            // Host sets the price; if unset, silently default to $2 floor
            const hostSetPrice = Number(it.starting_bid) > 0;
            const effectiveStart = Math.max(Number(it.starting_bid) || 0, 2);
            const min = Math.max(effectiveStart, top ? top.amount + 1 : effectiveStart);
            const bnPrice = Number(it.buy_now_price ?? it.snipe_price ?? 0);
            // Parse "Name · Set · Number" into 3 rows
            const titleParts = String(it.title || "").split(/\s·\s/).map((s) => s.trim()).filter(Boolean);
            const cardName = titleParts[0] || it.title;
            const cardSet = titleParts[1] || "";
            const cardNum = titleParts[2] || "";
            // Rotating hype lines per item (deterministic by index)
            const HYPE = [
              "🔥 Don't sleep on this one!",
              "👀 Heating up — lock your pre-bid in!",
              "💎 Clean copy, big demand!",
              "🚀 This one's about to pop off!",
              "🎯 Chaser alert — get in early!",
            ];
            const hypeMsg = HYPE[i % HYPE.length];
            return (
              <div key={it.id} className="rounded-xl border border-border bg-background p-3">
                <div className="flex gap-3">
                  {it.image_url ? (
                    <StorageImage src={it.image_url} alt={cardName} className="h-16 w-16 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-muted text-lg font-extrabold text-muted-foreground">
                      #{i + 1}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold">
                      <span className="mr-1 text-amber-500">#{i + 1}</span>
                      {cardName}
                      {Number(it.quantity || 1) > 1 && (
                        <span className="ml-1 rounded bg-fuchsia-500/20 px-1 text-[10px] font-extrabold text-fuchsia-600">×{it.quantity}</span>
                      )}
                    </p>
                    {cardSet && (
                      <p className="truncate text-[11px] text-muted-foreground">{cardSet}</p>
                    )}
                    {cardNum && (
                      <p className="truncate text-[11px] text-muted-foreground">#{cardNum.replace(/^#/, "")}</p>
                    )}
                    <p className="mt-1 text-[11px] font-semibold text-fuchsia-500 animate-pulse">
                      {hypeMsg}
                    </p>
                    {(st === "prebid" || st === "either") && top && (
                      <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        <Trophy className="h-3 w-3" />
                        Top pre-bid ${top.amount} · {top.bidder_username || "anon"}
                      </p>
                    )}
                    {it.description && <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{it.description}</p>}
                    {!user && <p className="mt-1 text-xs font-semibold text-foreground">Starting price · ${Number(it.starting_bid).toFixed(2)}</p>}
                  </div>
                </div>

                {/* Action by sale type */}
                {!user && <Button variant="outline" className="mt-3 w-full" onClick={() => requireAuth("bid")}>Sign in to bid</Button>}
                {user && (st === "prebid" || st === "either") && (it.prebid_enabled ? (
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="number" inputMode="decimal" min={min}
                      placeholder={hostSetPrice ? `Pre-bid · min $${min}` : `Place pre-bid`}
                      value={drafts[it.id] || ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [it.id]: e.target.value }))}
                      className="flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-fuchsia-500/50"
                    />
                    <button
                      onClick={() => placeBid(it)} disabled={busy === it.id}
                      className="rounded-md bg-fuchsia-600 px-3 py-1.5 text-xs font-bold text-white shadow active:scale-95 disabled:opacity-50"
                    >
                      Pre-Bid
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 rounded-md bg-muted/50 px-2 py-1 text-center text-[10px] text-muted-foreground">
                    Pre-bidding disabled by host
                  </p>
                ))}

                {user && (st === "buynow" || st === "either") && bnPrice > 0 && (
                  <button
                    onClick={() => buyNow(it)} disabled={busy === it.id}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-sm font-extrabold text-white shadow active:scale-[0.98] disabled:opacity-50"
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {busy === it.id ? "Adding…" : `Buy Now · $${bnPrice.toFixed(0)}`}
                  </button>
                )}

                {user && (st === "offer" || st === "either") && (
                  <button
                    onClick={() => submitOffer(it)} disabled={busy === it.id}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-fuchsia-600 px-3 py-2 text-sm font-extrabold text-white shadow active:scale-[0.98] disabled:opacity-50"
                  >
                    <HandCoins className="h-4 w-4" />
                    Make a binding offer
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-border bg-muted/30 px-4 py-2 text-center text-[10px] text-muted-foreground">
          <Bookmark className="mr-1 inline h-3 w-3" />
          Buy Now goes to your cart. Offers pre-authorize your card and are binding if the seller accepts.
        </div>
      </div>
      {offerItem && (
        // Clicks inside the offer window bubble to this panel's backdrop (React events pass through portals);
        // without this wrapper any click in the window, even on its amount box, closed the panel and the window with it.
        <div onClick={(e) => e.stopPropagation()}>
          <OfferDialog
            open={!!offerItem}
            onClose={() => setOfferItem(null)}
            queueItemId={offerItem.id}
            itemTitle={offerItem.title}
            minOffer={offerItem.min_offer ?? null}
            suggestedPrice={offerItem.buy_now_price ?? offerItem.snipe_price ?? null}
          />
        </div>
      )}
    </div>
  );
}
