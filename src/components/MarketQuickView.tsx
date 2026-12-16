/**
 * MarketQuickView — a quick look at a marketplace listing without leaving the
 * grid: uncropped photos, seller, key facts, and a button that continues to
 * the listing page, where buying, bidding and offers happen.
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Clock } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SellerBadge } from "@/components/SellerBadge";
import { FollowSuggestion } from "@/components/FollowSuggestion";
import { MoreFromSeller } from "@/components/MoreFromSeller";
import { ListingFavoriteButton } from "@/components/ListingFavoriteButton";
import { timeLeft } from "@/components/MarketListingCard";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { galleryWithPresentation } from "@/lib/listingPresentation";
import { PresentationCoverLabel } from "@/components/PresentationCover";
import { listingChips } from "@/lib/listingChips";
import { categoryLabel } from "@/lib/listingCategories";

export function MarketQuickView({ listing, open, onOpenChange }: {
  listing: any | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  if (!listing) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] max-w-lg flex-col overflow-hidden p-0 md:max-w-3xl">
        <DialogTitle className="sr-only">{listing.title}</DialogTitle>
        <QuickViewBody key={listing.id} listing={listing} close={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function QuickViewBody({ listing, close }: { listing: any; close: () => void }) {
  const [photoIdx, setPhotoIdx] = useState(0);
  const galleryView = galleryWithPresentation(listing);
  const gallery = galleryView.entries;
  const display = getListingPriceDisplay(listing);
  const remain = timeLeft(listing.is_auction ? listing.auction_ends_at : listing.expires_at);
  const soldOut = !listing.is_auction && Number(listing.sold_count ?? 0) >= Number(listing.quantity ?? 1);
  const chips = listingChips(listing, 5);
  const hasPrice = display.kind === "price";
  const primary = soldOut ? "View listing" : listing.is_auction ? "Place a bid" : hasPrice ? "Buy now" : display.kind === "trade" ? "Propose a trade" : "Make an offer";
  const offerToo = !soldOut && !listing.is_auction && hasPrice && listing.accepts_offers;
  const shownIndex = Math.min(photoIdx, Math.max(gallery.length - 1, 0));
  const shown = gallery[shownIndex];

  return (
    <div className="overflow-y-auto overscroll-contain">
      <div className="grid md:grid-cols-2">
        <div className="bg-muted/60 p-3">
          <div className="relative aspect-[4/5] overflow-hidden rounded-lg">
            {shown ? (
              <img src={shown} alt={shownIndex === galleryView.coverIndex ? `${listing.title} — AI presentation` : `${listing.title} — authentic item photo ${shownIndex + 1}`} className="h-full w-full object-contain" />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No photo yet</div>
            )}
            {shownIndex === galleryView.coverIndex && <PresentationCoverLabel />}
            {soldOut && (
              <div className="absolute inset-0 flex items-center justify-center bg-background/70">
                <span className="rounded-full bg-destructive px-4 py-1.5 text-sm font-extrabold text-destructive-foreground">Sold out</span>
              </div>
            )}
          </div>
          {gallery.length > 1 && (
            <div className="mt-2 flex gap-2 overflow-x-auto" role="list" aria-label="Listing photos">
              {gallery.map((g, i) => (
                <button key={g} type="button" role="listitem" aria-label={i === galleryView.coverIndex ? 'Show AI presentation cover' : `Show authentic photo ${i + 1}`} onClick={() => setPhotoIdx(i)}
                  className={`h-14 w-14 shrink-0 overflow-hidden rounded-md bg-card ring-2 ${i === photoIdx ? "ring-primary" : "ring-transparent"}`}>
                  <img src={g} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-3 p-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 pr-6">
            <div className="min-w-0">
              {listing.category && <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{categoryLabel(listing.category)}</p>}
              <h2 className="break-words text-lg font-bold leading-tight">{listing.title}</h2>
            </div>
            <ListingFavoriteButton listingId={listing.id} />
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {hasPrice ? (
              <p className="text-2xl font-bold text-primary">
                {display.label}
                {display.suffix && <span className="ml-1 text-xs font-normal text-muted-foreground">{display.suffix}</span>}
              </p>
            ) : (
              <p className="text-base font-bold text-primary">{display.kind === "trade" ? "Open for trade" : "Accepts offers"}</p>
            )}
            {remain && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3 w-3" /> {remain}</p>}
          </div>

          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c) => <span key={c} className="rounded-md bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">{c}</span>)}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-2 ring-1 ring-border/60">
            <SellerBadge sellerId={listing.seller_id} username={listing.storefront_username ?? undefined} shopName={listing.storefront_name ?? undefined} size="md" className="flex-wrap" />
            <FollowSuggestion userId={listing.seller_id} size="sm" />
          </div>

          {listing.description && <p className="line-clamp-5 whitespace-pre-line text-sm text-muted-foreground">{listing.description}</p>}

          <div className="space-y-2 pt-1">
            <Button asChild className="w-full" size="lg">
              <Link to="/market/$id" params={{ id: listing.id }} onClick={close}>{primary} <ArrowRight className="h-4 w-4" /></Link>
            </Button>
            {offerToo && (
              <Button asChild variant="outline" className="w-full">
                <Link to="/market/$id" params={{ id: listing.id }} onClick={close}>Make an offer</Link>
              </Button>
            )}
            <p className="text-center text-[11px] text-muted-foreground">You'll finish on the listing page, with shipping and all photos.</p>
          </div>
        </div>
      </div>

      <div className="border-t border-border/60 px-4 pb-4">
        <MoreFromSeller sellerId={listing.seller_id} category={listing.category} excludeId={listing.id} />
      </div>
    </div>
  );
}
