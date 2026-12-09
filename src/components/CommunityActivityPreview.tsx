import { CalendarDays, ExternalLink, Gem, Package, Repeat2, Sparkles, Store, Trophy } from "lucide-react";
import { safeCommunityActivityHref, safeCommunityActivityImage, type CommunityActivityPost } from "@/lib/communityActivity";
import { tx, useTxLanguage } from "@/lib/phase2Text";

const ICONS = { vault_announcement: Gem, vault_item: Gem, trade: Repeat2, show: CalendarDays, seller: Store, achievement: Trophy, merchandise: Package };

/** A public-safe automatic post preview. It opens the real destination rather than only enlarging the picture. */
export function CommunityActivityPreview({ post }: { post: CommunityActivityPost & { caption: string; image_url: string | null } }) {
  useTxLanguage();
  const href = safeCommunityActivityHref(post.activity_href);
  if (!post.activity_kind || !href) return null;
  const Icon = ICONS[post.activity_kind as keyof typeof ICONS] ?? Sparkles;
  const image = safeCommunityActivityImage(post.image_url);
  return (
    <a href={href} className="group mt-3 block overflow-hidden rounded-xl border border-primary/25 bg-primary/5 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={tx("Open automatic activity")}>
      {image && <div className="aspect-[16/9] max-h-72 overflow-hidden bg-muted"><img src={image} alt={post.caption} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" /></div>}
      <span className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-sm font-bold text-primary">
        <span className="inline-flex items-center gap-2"><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{tx("Open activity")}</span>
        <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      </span>
    </a>
  );
}
