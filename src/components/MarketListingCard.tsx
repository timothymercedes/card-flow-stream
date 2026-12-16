import { StorageImage } from '@/components/StorageMedia';
import { PromoCountdown } from "@/components/PromoCountdown";
import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Clock, Eye, ImageIcon } from "lucide-react";
import { ListingFavoriteButton } from "@/components/ListingFavoriteButton";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { listingChips } from "@/lib/listingChips";
import { presentationCover } from "@/lib/listingPresentation";
import { PresentationCoverLabel } from "@/components/PresentationCover";
import { SellerBadge } from "@/components/SellerBadge";
import { isMemberSellerListing } from "@/lib/sellerIdentity";

export function timeLeft(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Ended";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  if (d > 0) return `${d}d ${h}h left`;
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m left`;
}

/** Marketplace grid card: the whole card opens the listing; the eye button opens a quick look. */
export function MarketListingCard({ listing: l, onQuickView }: { listing: any; onQuickView: (listing: any) => void }) {
  const display = getListingPriceDisplay(l, true);
  const remain = timeLeft(l.is_auction ? l.auction_ends_at : l.expires_at);
  const endingSoon = !!l.auction_ends_at && new Date(l.auction_ends_at).getTime() - Date.now() < 24 * 3600 * 1000;
  const soldOut = !l.is_auction && Number(l.sold_count ?? 0) >= Number(l.quantity ?? 1);
  const chips = listingChips(l, 2);
  const kind = l.is_auction ? "Auction" : display.kind === "trade" ? "Trade" : display.kind === "offer" ? "Offers" : "Buy now";
  const cover = presentationCover(l);

  return (
    <div className="group relative min-w-0 overflow-hidden rounded-xl bg-card shadow-[var(--shadow-card)] ring-1 ring-border/60 transition hover:ring-primary/50">
      <Link to="/market/$id" params={{ id: l.id }} className="block focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary">
        <div className="relative aspect-[4/5] overflow-hidden bg-muted/60">
          {cover || l.image_url ? (
            <StorageImage src={cover?.url ?? l.image_url} loading="lazy" decoding="async" alt={cover ? `${l.title} — AI presentation` : l.title} className="h-full w-full object-contain p-2" />
          ) : (
            <div className="flex h-full items-center justify-center"><ImageIcon className="h-8 w-8 text-muted-foreground" /></div>
          )}
          {cover && <PresentationCoverLabel />}
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
            {(l.sponsored || l.promoted) && <span data-testid="promoted-label" className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">{l.promoted ? "Promoted" : "Sponsored"}</span>}
            <span className="rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-bold text-foreground ring-1 ring-border/60">{kind}</span>
            {l.promoted && l.boost_ends_at && <span className="rounded-full bg-background/90 px-2 py-0.5 ring-1 ring-gold/40"><PromoCountdown endsAt={l.boost_ends_at} /></span>}
            {endingSoon && <span className="rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground">Ending soon</span>}
            {l.is_demo && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground ring-1 ring-border">Demo</span>}
          </div>
          {soldOut && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/70">
              <span className="rounded-full bg-destructive px-3 py-1 text-[11px] font-extrabold text-destructive-foreground">Sold out</span>
            </div>
          )}
        </div>
        <div className="space-y-1.5 p-3">
          <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{l.title}</p>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {chips.map((c) => <span key={c} className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">{c}</span>)}
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2">
            {display.kind === "price" ? (
              <p className="text-base font-bold text-primary">
                {display.label}
                {display.suffix && <span className="ml-1 text-[10px] font-normal text-muted-foreground">{display.suffix}</span>}
              </p>
            ) : display.kind === "offer" ? (
              <p className="text-sm font-bold text-primary">Make an offer</p>
            ) : display.kind === "trade" ? (
              <p className="inline-flex items-center gap-1 text-sm font-bold text-primary"><ArrowLeftRight className="h-3.5 w-3.5" /> Open for trade</p>
            ) : <span />}
            {remain && <p className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"><Clock className="h-3 w-3" /> {remain}</p>}
          </div>
        </div>
      </Link>
      {/* Outside the listing link, so the @username and store name are links of their own. */}
      {l.seller_id && isMemberSellerListing(l) && <div className="min-w-0 px-3 pb-3"><SellerBadge sellerId={l.seller_id} username={l.storefront_username ?? undefined} shopName={l.storefront_name ?? undefined} size="xs" className="flex-wrap gap-y-1" /></div>}
      <div className="absolute right-2 top-2"><ListingFavoriteButton listingId={l.id} /></div>
      <button
        type="button"
        onClick={() => onQuickView(l)}
        aria-label={`Quick view ${l.title}`}
        className="absolute right-2 top-12 inline-flex size-9 items-center justify-center rounded-full bg-background/90 text-foreground ring-1 ring-border/60 transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Eye className="h-4 w-4" />
      </button>
    </div>
  );
}
