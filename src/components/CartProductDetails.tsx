import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldCheck, Star, Truck, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SellerBadge } from "@/components/SellerBadge";
import { cartProductInfo, sellerRating, type CartListingLike, type CartOrderLike, type CartProductInfo } from "@/lib/cartProductInfo";
import { tx } from "@/lib/phase2Text";

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

type Props = {
  order: CartOrderLike | null;
  acceptedOffer?: { offerCents?: number | null; listPriceCents?: number | null } | null;
  /** What the cart already worked out for shipping, e.g. the chosen service; shown as given. */
  shippingNote?: string | null;
  onClose: () => void;
};

/**
 * Product details opened from a cart or checkout line. It only reads: closing it leaves the cart,
 * the shipping choice and any accepted price exactly as they were.
 */
export function CartProductDetails({ order, acceptedOffer, shippingNote, onClose }: Props) {
  const [listing, setListing] = useState<CartListingLike>(null);
  const [rating, setRating] = useState<{ average: number; count: number } | null>(null);
  const [state, setState] = useState<"loading" | "ready">("loading");
  const [photo, setPhoto] = useState(0);
  const orderId = order?.id ?? null;
  const listingId = order?.listing_id ?? null;
  const sellerId = order?.seller_id ?? null;

  useEffect(() => {
    if (!orderId) return;
    let live = true;
    setState("loading"); setListing(null); setRating(null); setPhoto(0);
    void (async () => {
      const [l, r] = await Promise.all([
        listingId ? supabase.from("listings").select("id,title,description,condition,category,price,buy_now_price,image_url,back_image_url,product_details").eq("id", listingId).maybeSingle() : Promise.resolve({ data: null }),
        sellerId ? supabase.from("seller_reviews").select("rating").eq("seller_id", sellerId).limit(500) : Promise.resolve({ data: [] }),
      ]);
      if (!live) return;
      setListing((l.data as CartListingLike) ?? null);
      setRating(sellerRating((r.data as { rating?: number | null }[] | null) ?? []));
      setState("ready");
    })();
    return () => { live = false; };
  }, [orderId, listingId, sellerId]);

  const info: CartProductInfo | null = order ? cartProductInfo(order, listing, acceptedOffer) : null;
  const shown = info?.photos[Math.min(photo, Math.max(0, (info?.photos.length ?? 1) - 1))];

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent data-testid="cart-product-details" className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl p-0 [&>button]:hidden">
        {info && (
          <div>
            <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border/60 bg-card px-4 py-3">
              <DialogTitle className="truncate text-base font-bold">{info.title}</DialogTitle>
              <button type="button" onClick={onClose} aria-label="Close product details" className="rounded-full bg-muted p-2"><X className="h-4 w-4" /></button>
            </div>
            <DialogDescription className="sr-only">{tx("Product details. Closing this keeps your cart and checkout exactly as they are.")}</DialogDescription>
            <div className="space-y-4 p-4">
              {shown ? <StorageImage src={shown} alt={info.title} className="aspect-square w-full rounded-xl bg-muted object-contain" /> : <div className="grid aspect-video w-full place-items-center rounded-xl bg-muted text-xs text-muted-foreground">{tx("No photo available")}</div>}
              {info.photos.length > 1 && (
                <div className="flex gap-2 overflow-x-auto" role="list" aria-label="Product photos">
                  {info.photos.map((p, i) => (
                    <button key={p} type="button" role="listitem" aria-label={`Photo ${i + 1} of ${info.photos.length}`} aria-current={i === photo} onClick={() => setPhoto(i)} className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-2 ${i === photo ? "ring-primary" : "ring-transparent"}`}>
                      <StorageImage src={p} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}

              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-muted/50 p-2.5">
                  <dt className="text-muted-foreground">{info.acceptedOfferCents != null ? "Accepted offer" : "Your price"}</dt>
                  <dd data-testid="cart-details-price" className="text-base font-extrabold text-primary">{money(info.payCents)}</dd>
                </div>
                <div className="rounded-lg bg-muted/50 p-2.5">
                  <dt className="text-muted-foreground">{tx("Listed price")}</dt>
                  <dd data-testid="cart-details-listed" className={`text-base font-bold ${info.acceptedOfferCents != null ? "text-muted-foreground line-through" : ""}`}>{info.listedCents != null ? money(info.listedCents) : "—"}</dd>
                </div>
                <div className="rounded-lg bg-muted/50 p-2.5">
                  <dt className="text-muted-foreground">{tx("Condition")}</dt>
                  <dd className="font-semibold">{info.grading ? `${info.grading.company}${info.grading.grade ? ` ${info.grading.grade}` : ""}` : info.condition ?? "—"}</dd>
                </div>
                <div className="rounded-lg bg-muted/50 p-2.5">
                  <dt className="text-muted-foreground">{tx("Quantity")}</dt>
                  <dd className="font-semibold">{info.quantity}</dd>
                </div>
              </dl>

              {info.grading?.cert && <p className="text-xs text-muted-foreground">{tx("Certificate number:")} <span className="font-semibold text-foreground">{info.grading.cert}</span></p>}

              <section aria-label="Description">
                <h3 className="mb-1 text-xs font-bold">{tx("Description")}</h3>
                {state === "loading" ? <p className="text-xs text-muted-foreground">{tx("Loading details…")}</p>
                  : info.description ? <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{info.description}</p>
                  : <p className="text-xs text-muted-foreground">{info.limited ? "The full listing is no longer open to view. Your order keeps the item, price and photo shown here." : "The seller did not add a description."}</p>}
              </section>

              <section aria-label="Seller" className="rounded-lg bg-muted/50 p-3">
                <h3 className="mb-1.5 text-xs font-bold">Seller</h3>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <div className="min-w-0"><SellerBadge sellerId={info ? sellerId : null} size="md" /></div>
                  <p data-testid="cart-details-rating" className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                    <Star className="h-3.5 w-3.5 text-amber-400" />
                    {rating ? `${rating.average.toFixed(1)} · ${rating.count} review${rating.count === 1 ? "" : "s"}` : "No reviews yet"}
                  </p>
                </div>
              </section>

              <section aria-label="Shipping" className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs">
                <Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="font-bold">Shipping</p>
                  <p className="text-muted-foreground">{shippingNote ?? (info.shippingCents > 0 ? `${money(info.shippingCents)} for this item's share of the package. Items from one seller ship together.` : "Shipping for this seller is shown in your cart total.")}</p>
                </div>
              </section>

              <section aria-label="Returns and protection" className="flex items-start gap-2 rounded-lg border border-border/60 p-3 text-xs">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <div className="min-w-0">
                  <p className="font-bold">{tx("Returns and buyer protection")}</p>
                  <p className="text-muted-foreground">{tx("Sales are final unless the seller or PullBid Live approves a return. Items that never arrive or are not as described are covered by Buyer Protection.")}</p>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    <Link to="/legal/important-notice" target="_blank" className="font-semibold text-primary underline-offset-2 hover:underline">{tx("Final sale and protection policy")}</Link>
                    <Link to="/legal/buyer-terms" target="_blank" className="font-semibold text-primary underline-offset-2 hover:underline">{tx("Buyer terms")}</Link>
                  </p>
                </div>
              </section>

              <button type="button" onClick={onClose} className="w-full rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground">{tx("Back to cart")}</button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
