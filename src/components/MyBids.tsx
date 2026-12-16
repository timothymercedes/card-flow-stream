import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gavel } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { OfferCountdown } from "@/components/OfferCountdown";
import { TimeAgo } from "@/components/PageKit";
import { Radio } from "lucide-react";
import { BID_STATE_LABEL, liveBidEntries, myBidEntries, type BidListing, type BidState, type LiveBidEntry, type LiveBidRow, type LiveBidShow, type MyBidEntry, type MyBidRow } from "@/lib/myBids";
import { tx } from "@/lib/phase2Text";

const money = (n: number | null | undefined) => (n == null ? "—" : `$${Number(n).toFixed(2)}`);
const TONE: Record<BidState, string> = {
  highest: "bg-primary/15 text-primary", outbid: "bg-destructive/15 text-destructive", reserve_pending: "bg-highlight/15 text-highlight",
  won: "bg-primary/15 text-primary", not_sold: "bg-muted text-muted-foreground", lost: "bg-muted text-muted-foreground",
  sold_other: "bg-muted text-muted-foreground", unavailable: "bg-muted text-muted-foreground",
};
const LISTING_COLUMNS = "id,title,image_url,current_bid,top_bidder_id,auction_ends_at,auction_status,reserve_price,closed_at,closed_by,closed_winner_id";

async function loadMyBids(userId: string): Promise<{ bids: MyBidRow[]; listings: BidListing[] }> {
  const { data: bids, error } = await supabase.from("listing_bids").select("listing_id,amount,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(500);
  if (error) throw error;
  const ids = [...new Set((bids ?? []).map((b) => b.listing_id))].slice(0, 100);
  if (ids.length === 0) return { bids: [], listings: [] };
  const { data: listings, error: listingError } = await supabase.from("listings").select(LISTING_COLUMNS).in("id", ids);
  if (listingError) throw listingError;
  return { bids: (bids ?? []).filter((b) => ids.includes(b.listing_id)), listings: (listings ?? []) as BidListing[] };
}

async function loadMyLiveBids(userId: string): Promise<{ bids: LiveBidRow[]; shows: LiveBidShow[] }> {
  // Live rounds are short: bids from the last day are enough to find rounds that are still running.
  const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data: bids, error } = await supabase.from("live_bids").select("stream_id,amount,round_number,created_at").eq("bidder_id", userId).gte("created_at", since).order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  const ids = [...new Set((bids ?? []).map((b) => b.stream_id))].slice(0, 50);
  if (ids.length === 0) return { bids: [], shows: [] };
  const { data: shows, error: showError } = await supabase.from("live_streams").select("id,title,is_active,round_number,current_bid,current_bidder_id,current_item,item_image_url,ends_at").in("id", ids).eq("is_active", true);
  if (showError) throw showError;
  return { bids: bids ?? [], shows: (shows ?? []) as LiveBidShow[] };
}

function LiveBidRowView({ e }: { e: LiveBidEntry }) {
  const s = e.show;
  return (
    <li data-testid="my-live-bid" data-bid-state={e.state} className="rounded-lg border border-live/40 bg-card p-2.5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
        {s.item_image_url ? <StorageImage src={s.item_image_url} alt="" loading="lazy" className="h-12 w-12 rounded object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded bg-muted"><Radio className="h-4 w-4 text-live" aria-hidden="true" /></span>}
        <div className="min-w-0">
          <Link to="/live/$id" params={{ id: s.id }} className="block truncate text-sm font-semibold underline-offset-2 hover:underline">{s.current_item || "Item on now"}</Link>
          <p className="truncate text-xs text-muted-foreground">{tx("In the live show “{{title}}”", { title: s.title })}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>{tx("Your bid")} <span className="font-bold text-foreground">{money(e.myBid)}</span></span>
            <span>{tx("Current bid")} <span className="font-bold text-foreground">{money(s.current_bid)}</span></span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-live/15 px-2 py-0.5 text-[11px] font-bold text-live">{tx("Live Auction")}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[e.state]}`}>{tx(BID_STATE_LABEL[e.state])}</span>
            {s.ends_at && new Date(s.ends_at).getTime() > Date.now() && <OfferCountdown to={s.ends_at} compact />}
          </div>
          <div className="mt-2"><Button asChild size="sm" variant={e.state === "outbid" ? "default" : "outline"}><Link to="/live/$id" params={{ id: s.id }}>{e.state === "outbid" ? tx("Go to the show to bid again") : tx("Open the show")}</Link></Button></div>
        </div>
      </div>
    </li>
  );
}

/** Bids in live shows, for the rounds running right now. Finished rounds are not listed: a win becomes an order. */
export function MyLiveBids({ userId }: { userId: string }) {
  const q = useQuery({ queryKey: ["my-live-bids", userId], queryFn: () => loadMyLiveBids(userId), refetchInterval: 10_000, refetchOnWindowFocus: true, retry: 1 });
  if (q.isError) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{tx("Your live show bids could not be loaded. Please refresh.")}</p>;
  if (!q.data) return <p role="status" className="pb-panel p-4 text-sm text-muted-foreground">{tx("Loading your live show bids…")}</p>;
  const entries = liveBidEntries(q.data.bids, q.data.shows, userId);
  return (
    <div className="space-y-2" data-testid="my-live-bids">
      {entries.length === 0
        ? <div className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
            <p className="min-w-0 text-sm text-muted-foreground"><Radio className="mr-1 inline h-4 w-4 text-live" aria-hidden="true" />{tx("You have no bids in a live round right now.")}</p>
            <Button asChild size="sm" variant="outline"><Link to="/live">{tx("Watch live shows")}</Link></Button>
          </div>
        : <ul className="space-y-2">{entries.map((e) => <LiveBidRowView key={e.streamId} e={e} />)}</ul>}
      <p className="text-xs text-muted-foreground">{tx("A live round ends within moments. When you win one, it appears in your cart and Orders.")}</p>
    </div>
  );
}

function BidRow({ e, onTick }: { e: MyBidEntry; onTick: () => void }) {
  const l = e.listing;
  const running = e.state === "highest" || e.state === "outbid";
  return (
    <li data-testid="my-bid" data-bid-state={e.state} className="rounded-lg border bg-card p-2.5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
        {l?.image_url ? <StorageImage src={l.image_url} alt="" loading="lazy" className="h-12 w-12 rounded object-cover" /> : <span className="h-12 w-12 rounded bg-muted" />}
        <div className="min-w-0">
          {l ? <Link to="/market/$id" params={{ id: l.id }} className="block truncate text-sm font-semibold underline-offset-2 hover:underline">{l.title}</Link>
             : <p className="truncate text-sm font-semibold text-muted-foreground">{tx("This listing is no longer available")}</p>}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>{tx("Your bid")} <span className="font-bold text-foreground">{money(e.myBid)}</span></span>
            {l && <span>{running ? tx("Current bid") : tx("Final bid")} <span className="font-bold text-foreground">{money(l.current_bid)}</span></span>}
            <span>{tx("Placed")} <TimeAgo iso={e.lastBidAt} /></span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-secondary-foreground">{tx("Marketplace auction")}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONE[e.state]}`}>{tx(BID_STATE_LABEL[e.state])}</span>
            {running && l?.auction_ends_at && <OfferCountdown to={l.auction_ends_at} onExpire={onTick} compact />}
          </div>
          {l && (e.state === "outbid" || e.state === "won") && (
            <div className="mt-2">
              {e.state === "outbid"
                ? <Button asChild size="sm"><Link to="/market/$id" params={{ id: l.id }}>{tx("Bid again")}</Link></Button>
                : <Button asChild size="sm" variant="outline"><Link to="/orders">{tx("See it in Orders")}</Link></Button>}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** The member's own Marketplace auction bids: open auctions with a countdown first, then the ones that ended. */
export function MyBids({ userId }: { userId: string }) {
  const q = useQuery({ queryKey: ["my-bids", userId], queryFn: () => loadMyBids(userId), refetchInterval: 30_000, refetchOnWindowFocus: true, retry: 1 });
  // Statuses depend on the clock; re-evaluate as auctions end.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const [showEnded, setShowEnded] = useState(false);

  if (q.isError) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">{tx("Your bids could not be loaded. Please refresh.")}</p>;
  if (!q.data) return <p role="status" className="pb-panel p-4 text-sm text-muted-foreground">{tx("Loading your bids…")}</p>;
  const entries = myBidEntries(q.data.bids, q.data.listings, userId, now);
  const open = entries.filter((e) => e.open), ended = entries.filter((e) => !e.open);
  const tick = () => { setNow(Date.now()); void q.refetch(); };

  return (
    <div className="space-y-3" data-testid="my-bids">
      {open.length === 0 ? (
        <div className="pb-panel grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
          <p className="min-w-0 text-sm text-muted-foreground"><Gavel className="mr-1 inline h-4 w-4 text-primary" aria-hidden="true" />{tx("You have no open Marketplace auction bids.")}</p>
          <Button asChild size="sm" variant="outline"><Link to="/market">{tx("Browse auctions")}</Link></Button>
        </div>
      ) : <ul className="space-y-2">{open.map((e) => <BidRow key={e.listingId} e={e} onTick={tick} />)}</ul>}
      {ended.length > 0 && (
        <div className="space-y-2">
          <Button type="button" size="sm" variant="ghost" aria-expanded={showEnded} onClick={() => setShowEnded((v) => !v)}>{showEnded ? tx("Hide") : tx("Show")} ended auctions ({ended.length})</Button>
          {showEnded && <ul className="space-y-2">{ended.map((e) => <BidRow key={e.listingId} e={e} onTick={tick} />)}</ul>}
        </div>
      )}
    </div>
  );
}
