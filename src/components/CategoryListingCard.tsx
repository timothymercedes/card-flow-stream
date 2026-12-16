import { StorageImage } from '@/components/StorageMedia';
import { ListingFavoriteButton } from "./ListingFavoriteButton";
import { Link } from '@tanstack/react-router';
import { ImageIcon } from 'lucide-react';
import type { ShoppingListing } from '@/lib/categoryShoppingData';
import { getListingPriceDisplay } from '@/lib/listingDisplay';
import { presentationCover } from '@/lib/listingPresentation';
import { PresentationCoverLabel } from '@/components/PresentationCover';
import { SellerBadge } from '@/components/SellerBadge';
import { isMemberSellerListing } from '@/lib/sellerIdentity';

export function CategoryListingCard({ listing }: { listing: ShoppingListing }) {
  const display = getListingPriceDisplay(listing, true);
  const cover = presentationCover(listing);
  return <div className="group relative min-w-0 overflow-hidden rounded-xl bg-card shadow-[var(--shadow-card)] ring-1 ring-border/60 transition hover:ring-primary/50">
    <div className="absolute right-2 top-2 z-10"><ListingFavoriteButton listingId={listing.id} /></div>
    <Link to="/market/$id" params={{ id: listing.id }} className="block">
    <div className="relative aspect-square overflow-hidden bg-muted">
      {cover || listing.image_url ? <StorageImage src={cover?.url ?? listing.image_url ?? undefined} alt={cover ? `${listing.title} — AI presentation` : listing.title} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105"/> : <div className="flex h-full items-center justify-center"><ImageIcon className="h-8 w-8 text-muted-foreground"/></div>}
      {cover && <PresentationCoverLabel />}
      {listing.is_auction && <span className="absolute bottom-2 right-2 rounded-full bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground">AUCTION</span>}
    </div>
    <div className="px-2.5 pt-2.5">
      <p className="line-clamp-2 min-h-10 text-sm font-semibold">{listing.title}</p>
    </div></Link>
    <div className="px-2.5 pb-2.5">
      {isMemberSellerListing(listing as { channel?: string | null }) && <SellerBadge sellerId={listing.seller_id} username={listing.storefront_username ?? undefined} shopName={listing.storefront_name ?? undefined} size="xs" className="flex-wrap gap-y-1" />}
      <p className="mt-1 text-sm font-bold text-primary">{display.label} {display.suffix}</p>
      {listing.product_details?.condition && <p className="mt-1 text-[10px] text-muted-foreground">{listing.product_details.condition}</p>}
    </div>
  </div>;
}
