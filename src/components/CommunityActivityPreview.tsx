import { StorageImage } from '@/components/StorageMedia';
import { CalendarDays, ExternalLink, Gem, Package, Paintbrush, Repeat2, Sparkles, Store, Trophy } from "lucide-react";
import { safeCommunityActivityHref, safeCommunityActivityImage, type CommunityActivityPost } from "@/lib/communityActivity";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const ICONS = { vault_announcement: Gem, vault_item: Gem, trade: Repeat2, show: CalendarDays, seller: Store, achievement: Trophy, merchandise: Package, store_design: Paintbrush };

/** A public-safe automatic post preview. It opens the real destination rather than only enlarging the picture. */
export function CommunityActivityPreview({ post, hub = false }: { post: CommunityActivityPost & { caption: string; image_url: string | null }; /** The post is about a PB Store product. */ hub?: boolean }) {
  useTxLanguage();
  const href = safeCommunityActivityHref(post.activity_href);
  if (!post.activity_kind || !href) return null;
  const Icon = ICONS[post.activity_kind as keyof typeof ICONS] ?? Sparkles;
  const image = safeCommunityActivityImage(post.image_url);
  return (
    <a href={href} className="group mt-3 block overflow-hidden rounded-xl border border-primary/25 bg-primary/5 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={hub ? tx("View in PB Store") : tx("Open automatic activity")}>
      <span className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-primary">
        {image && <StorageImage src={image} alt={post.caption} loading="lazy" decoding="async" className="h-14 w-11 shrink-0 rounded-md bg-muted object-contain ring-1 ring-border" data-testid="activity-thumb" />}
        <span className="inline-flex min-w-0 flex-1 items-center gap-2"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{hub ? tx("View in PB Store") : tx("Open activity")}</span>
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      </span>
    </a>
  );
}
