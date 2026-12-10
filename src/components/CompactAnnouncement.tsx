import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Gem, Store } from "lucide-react";
import { pbHubCaption } from "@/lib/pbHubActivity";
import { FeedAuthorAvatar } from "@/components/FeedAuthorAvatar";
import { SocialEngagement } from "@/components/SocialEngagement";
import { PostTime } from "@/components/PageKit";
import { safeCommunityActivityHref, safeCommunityActivityImage, vaultGroupText, type CommunityActivityPost, type VaultActivityGroup } from "@/lib/communityActivity";

/** Presentation scales with the Home rail; other feeds retain their compact layout. */
export function AnnouncementThumb({ src, alt }: { src: string | null; alt: string }) {
  return src
    ? <img src={src} alt={alt} loading="lazy" decoding="async" className="announcement-thumb h-20 w-20 rounded-md bg-muted object-contain ring-1 ring-border" />
    : <span className="announcement-thumb flex h-20 w-20 items-center justify-center rounded-md bg-muted ring-1 ring-border"><Gem className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></span>;
}

/**
 * The compact social-style announcement used for grouped Public Vault activity, Public Vault discovery
 * and promoted Marketplace items: the member's own picture and name, one sentence, at most three small
 * pictures, the rest as "+N", and one action. It stays short (about 150–180px) so it never floods a feed.
 */
export function CompactAnnouncement({ avatar, name, when, badge, text, note, thumbs, extra = 0, action, footer, testId }: {
  avatar: ReactNode; name: ReactNode; when?: string | null; badge?: ReactNode; text: string;
  /** A short line under the sentence, such as a countdown. */ note?: ReactNode;
  thumbs: ReactNode[]; extra?: number; action: ReactNode; footer?: ReactNode; testId?: string;
}) {
  return (
    <article data-testid={testId} className="announcement-card min-w-0 rounded-xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
      <div className="announcement-header grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <span className="announcement-avatar shrink-0">{avatar}</span>
        <div className="min-w-0">
          <div className="announcement-name truncate text-sm font-semibold">{name}</div>
          {when && <PostTime iso={when} />}
        </div>
        {badge}
      </div>
      <p className="announcement-description mt-2 line-clamp-2 text-sm leading-5">{text}</p>
      {note && <div className="mt-1">{note}</div>}
      <div className="announcement-body mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <div className="announcement-thumbs flex min-w-0 items-center gap-1.5">
          {thumbs.slice(0, 3)}
          {extra > 0 && <span className="flex h-[4.25rem] min-w-[3.25rem] items-center justify-center rounded-md bg-muted px-2 text-xs font-bold text-muted-foreground ring-1 ring-border" aria-label={`${extra} more`}>+{extra}</span>}
        </div>
        <span className="announcement-action shrink-0">{action}</span>
      </div>
      {footer && <div className="announcement-engagement">{footer}</div>}
    </article>
  );
}

const ACTION = "inline-flex min-h-9 items-center rounded-full bg-primary px-3 text-xs font-bold text-primary-foreground";
export const announcementActionClass = ACTION;

/** One member's Public Vault activity as a single compact announcement. Reactions and comments belong to its newest post. */
export function VaultGroupCard<P extends CommunityActivityPost & { id: string; user_id: string; username: string; created_at: string; image_url: string | null; allow_comments?: boolean }>({ group, engagement = true }: { group: VaultActivityGroup<P>; engagement?: boolean }) {
  const p = group.anchor;
  const open = { to: "/vault/discover" as const, search: { owner: p.username } };
  return (
    <CompactAnnouncement
      testId="vault-announcement"
      avatar={<FeedAuthorAvatar userId={p.user_id} username={p.username} />}
      name={<Link to="/@{$username}" params={{ username: p.username }} className="text-primary">@{p.username}</Link>}
      when={p.created_at}
      text={vaultGroupText(`@${p.username}`, group.count)}
      thumbs={group.thumbs.map((src) => <Link key={src} {...open} aria-label="View Vault"><AnnouncementThumb src={src} alt="" /></Link>)}
      extra={group.extra}
      action={<Link {...open} className={ACTION}>View Vault</Link>}
      footer={engagement ? <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments ?? true} /> : undefined}
    />
  );
}

/** Marks official PB Hub store news in the Community Feed and on Home. */
export function PbHubBadge() {
  return <span data-testid="pb-hub-badge" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold ring-1 ring-gold/25"><Store className="h-3 w-3" aria-hidden="true" />PB Hub</span>;
}

const ACTIVITY_ACTIONS: Array<[RegExp, string]> = [[/^\/market\//, "View Item"], [/^\/shows\//, "View Show"], [/^\/seller\//, "View Store"], [/^\/vault\//, "View Vault"], [/^\/rewards/, "View Rewards"]];

/**
 * Any other automatic announcement (shared merchandise, a scheduled show, a new store, an achievement, a trade
 * item) in the same compact layout, also when it is about a single item: small picture, the member's own
 * picture and name, the sentence and one button to the exact destination. Never a full-size post picture.
 */
export function ActivityCard<P extends CommunityActivityPost & { id: string; user_id: string; username: string; created_at: string; caption: string; image_url: string | null; allow_comments?: boolean }>({ post, engagement = true, hub = false }: { post: P; engagement?: boolean; /** The post is about a PB Hub product. */ hub?: boolean }) {
  const href = safeCommunityActivityHref(post.activity_href), image = safeCommunityActivityImage(post.image_url);
  const label = hub ? "View in PB Hub" : ACTIVITY_ACTIONS.find(([re]) => href && re.test(href))?.[1] ?? "Open";
  const thumb = image ? <AnnouncementThumb src={image} alt="" /> : null;
  return (
    <CompactAnnouncement
      testId={hub ? "pb-hub-announcement" : "activity-announcement"}
      badge={hub ? <PbHubBadge /> : undefined}
      avatar={<FeedAuthorAvatar userId={post.user_id} username={post.username} />}
      name={<Link to="/@{$username}" params={{ username: post.username }} className="text-primary">@{post.username}</Link>}
      when={post.created_at}
      text={hub ? pbHubCaption(post.caption) : post.caption}
      thumbs={thumb ? [href ? <a key="thumb" href={href} aria-label={label}>{thumb}</a> : <span key="thumb">{thumb}</span>] : []}
      action={href ? <a href={href} className={ACTION}>{label}</a> : null}
      footer={engagement ? <SocialEngagement source="feed" postId={post.id} allowComments={post.allow_comments ?? true} /> : undefined}
    />
  );
}
