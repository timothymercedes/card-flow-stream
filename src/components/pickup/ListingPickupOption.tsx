import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { MapPin } from "lucide-react";
import { useServerLoad } from "@/components/pickup/PickupKit";
import { getListingPickupFn } from "@/lib/pickupSelling.functions";

/** True when the seller offers this listing for Local Pickup only, so shipping buttons must not show. */
export function useListingPickupOnly(listingId: string, signedIn: boolean): boolean {
  const read = useServerFn(getListingPickupFn);
  const { data } = useServerLoad(() => read({ data: { listingIds: [listingId] } }), signedIn);
  return data?.[listingId]?.mode === "pickup";
}

/**
 * Shown on a listing only when its seller offers Local Pickup: the public area (never the address) and the way into
 * pickup checkout. Renders nothing while Local Pickup is not available or the listing does not offer it.
 */
export function ListingPickupOption({ listingId, signedIn }: { listingId: string; signedIn: boolean }) {
  const read = useServerFn(getListingPickupFn);
  const { data } = useServerLoad(() => read({ data: { listingIds: [listingId] } }), signedIn);
  const option = data?.[listingId];
  if (!option) return null;
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <p className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span className="min-w-0"><span className="font-bold">Local Pickup available</span> near {option.areaLabel}. No shipping charge; a 2% Local Pickup Protection fee (up to $10.00) applies.{option.mode === "pickup" ? " This item is pickup only." : ""}</span></p>
      <Link to="/pickup/checkout/$listingId" params={{ listingId }} className="mt-2 inline-block rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Pick up in person</Link>
    </div>
  );
}
