import { EarlyMemberMark } from "@/components/EarlyMemberMark";
import { WithActivity } from "@/components/ActivityDot";
import { StorageImage } from '@/components/StorageMedia';
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BadgeCheck, ShieldCheck, Store as StoreIcon } from "lucide-react";
import { loadSellerIdentity, peekSellerIdentity, sellerPicture } from "@/lib/sellerIdentity";
import { PROFILE_CHANGED_EVENT } from "@/lib/profileChanged";

type Props = {
  sellerId?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
  shopName?: string | null;
  size?: "xs" | "sm" | "md";
  /** If false, render as plain text (use when nested inside another Link). */
  linkable?: boolean;
  className?: string;
};
type Shown = { username: string; picture: string | null; shop_name: string | null; verified: boolean; trusted: boolean };

/**
 * A seller's identity wherever a seller-owned product is shown: current picture (or store logo), @username opening
 * the personal profile, store name opening the storefront, and the Verified / Trusted badges. Values passed in are
 * shown at once and replaced by the seller's current details as soon as they load.
 */
export function SellerBadge({ sellerId, username, avatarUrl, shopName, size = "sm", linkable = true, className = "" }: Props) {
  const initial = (): Shown | null => {
    const known = sellerId ? peekSellerIdentity(sellerId) : null;
    if (known?.username) return { username: known.username, picture: sellerPicture(known), shop_name: known.shop_name, verified: known.verified, trusted: known.trusted };
    return username ? { username, picture: avatarUrl ?? null, shop_name: shopName ?? null, verified: false, trusted: false } : null;
  };
  const [data, setData] = useState<Shown | null>(initial);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    window.addEventListener(PROFILE_CHANGED_EVENT, again);
    return () => window.removeEventListener(PROFILE_CHANGED_EVENT, again);
  }, []);
  useEffect(() => {
    if (!sellerId) return;
    let live = true;
    void loadSellerIdentity(sellerId).then((s) => {
      if (live && s?.username) setData({ username: s.username, picture: sellerPicture(s), shop_name: s.shop_name, verified: s.verified, trusted: s.trusted });
    });
    return () => { live = false; };
  }, [sellerId, version]);

  if (!data?.username) return null;

  const avatarSize = size === "md" ? "h-7 w-7" : size === "xs" ? "h-4 w-4" : "h-5 w-5";
  const textSize = size === "md" ? "text-sm" : size === "xs" ? "text-[11px]" : "text-xs";

  const face = data.picture
    ? <StorageImage src={data.picture} loading="lazy" className={`${avatarSize} shrink-0 rounded-full object-cover`} alt="" />
    : <span aria-hidden="true" className={`${avatarSize} flex shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-bold text-muted-foreground`}>{data.username[0]?.toUpperCase()}</span>;
  const picture = <WithActivity userId={sellerId}>{face}</WithActivity>;
  const name = <span className={`${textSize} min-w-0 truncate font-semibold text-foreground`}>@{data.username}</span>;
  const badges = (data.verified || data.trusted) && (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {data.verified && <BadgeCheck className="h-3.5 w-3.5 text-gold" aria-label="Verified seller" />}
      {data.trusted && <ShieldCheck className="h-3.5 w-3.5 text-gold" aria-label="Trusted seller" />}
    </span>
  );
  const shop = data.shop_name && (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 ${textSize} font-bold text-primary`}>
      <StoreIcon className="h-3 w-3 shrink-0" aria-hidden="true" /> <span className="truncate">{data.shop_name}</span>
    </span>
  );

  if (!linkable) {
    return (
      <div className={`inline-flex min-w-0 max-w-full items-center gap-2 ${className}`} data-testid="seller-identity">
        <span className="flex min-w-0 items-center gap-1.5">{picture}{name}{badges}<EarlyMemberMark userId={sellerId} interactive={false} /></span>
        {shop}
      </div>
    );
  }
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div className={`inline-flex min-w-0 max-w-full items-center gap-2 ${className}`} data-testid="seller-identity">
      <Link to="/@{$username}" params={{ username: data.username }} aria-label={`@${data.username} — profile`} className="flex min-w-0 items-center gap-1.5 hover:opacity-80" onClick={stop}>
        {picture}{name}{badges}
      </Link>
      <EarlyMemberMark userId={sellerId} />
      {shop && (
        <Link to="/seller/$username" params={{ username: data.username }} aria-label={`${data.shop_name} — store`} className="min-w-0 hover:opacity-80" onClick={stop}>
          {shop}
        </Link>
      )}
    </div>
  );
}
