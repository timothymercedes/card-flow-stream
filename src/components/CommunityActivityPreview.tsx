import { StorageImage } from '@/components/StorageMedia';
import { CalendarDays, ExternalLink, Gem, ImageIcon, Package, Paintbrush, Repeat2, Sparkles, Store, Trophy, UserRound } from "lucide-react";
import { isPictureActivity, safeCommunityActivityHref, safeCommunityActivityImage, type CommunityActivityPost } from "@/lib/communityActivity";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const ICONS = { vault_announcement: Gem, vault_item: Gem, trade: Repeat2, show: CalendarDays, seller: Store, achievement: Trophy, merchandise: Package, store_design: Paintbrush, profile_picture: UserRound, cover_photo: ImageIcon, store_logo: Store, store_banner: Store };

/** A public-safe automatic post preview. It opens the real destination rather than only enlarging the picture. */
export function CommunityActivityPreview({ post, hub = false, sold = false }: { post: CommunityActivityPost & { caption: string; image_url: string | null }; /** The post is about a PB Store product. */ hub?: boolean; /** The source listing has sold. */ sold?: boolean }) {
  useTxLanguage();
  const href = safeCommunityActivityHref(post.activity_href);
  if (!post.activity_kind || !href) return null;
  const Icon = ICONS[post.activity_kind as keyof typeof ICONS] ?? Sparkles;
  const image = safeCommunityActivityImage(post.image_url);
  // A picture update shows the picture itself, complete and at a readable size, and opens the profile or store.
  if (isPictureActivity(post.activity_kind)) {
    const label = href.startsWith("/seller/") ? tx("View Store") : tx("View Profile");
    return (
      <a href={href} data-testid="picture-update" className="group mt-3 block overflow-hidden rounded-xl border border-border bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={label}>
        {image && <StorageImage src={image} alt={post.caption} loading="lazy" decoding="async" className={post.activity_kind === "store_banner" ? "aspect-[3/1] w-full bg-muted object-cover" : "mx-auto max-h-96 w-full bg-muted object-contain"} />}
        <span className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-primary"><span className="inline-flex min-w-0 items-center gap-2"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</span><ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /></span>
      </a>
    );
  }
  return (
    <a href={href} className="group mt-3 block overflow-hidden rounded-xl border border-primary/25 bg-primary/5 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={hub ? tx("View in PB Store") : tx("Open automatic activity")}>
      <span className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-primary">
        {image && <StorageImage src={image} alt={post.caption} loading="lazy" decoding="async" className={`h-14 w-11 shrink-0 rounded-md bg-muted object-contain ring-1 ring-border${sold ? " opacity-75" : ""}`} data-testid="activity-thumb" />}
        <span className="inline-flex min-w-0 flex-1 items-center gap-2"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{hub ? tx("View in PB Store") : tx("Open activity")}{sold && <span data-testid="activity-sold" className="rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-destructive-foreground">{tx("Sold")}</span>}</span>
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      </span>
    </a>
  );
}
