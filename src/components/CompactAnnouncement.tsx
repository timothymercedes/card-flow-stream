import { StorageImage } from '@/components/StorageMedia';
import { PersonalPhotoViewer } from "@/components/PersonalPhotoViewer";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Gem, Store, Trophy, Repeat, Radio, Globe2, Lock } from "lucide-react";
import { pbHubCaption } from "@/lib/pbHubActivity";
import { FeedAuthorAvatar } from "@/components/FeedAuthorAvatar";
import { SocialEngagement } from "@/components/SocialEngagement";
import { PostTime } from "@/components/PageKit";
import { safeCommunityActivityHref, safeCommunityActivityImage, vaultGroupText, merchandiseGroupText, type CommunityActivityPost, type VaultActivityGroup, type MerchandiseActivityGroup } from "@/lib/communityActivity";

/** Presentation scales with the Home rail; other feeds retain their compact layout. */
export function AnnouncementThumb({ src, alt }: { src: string | null; alt: string }) {
  return src
    ? <StorageImage src={src} alt={alt} loading="lazy" decoding="async" className="announcement-thumb h-20 w-20 rounded-md bg-muted object-contain ring-1 ring-border" />
    : <span className="announcement-thumb flex h-20 w-20 items-center justify-center rounded-md bg-muted ring-1 ring-border"><Gem className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></span>;
}

/**
 * The compact social-style announcement used for grouped Public Vault activity, Public Vault discovery
 * and promoted Marketplace items: the member's own picture and name, one sentence, at most three small
 * pictures, the rest as "+N", and one action. It stays short (about 150–180px) so it never floods a feed.
 */
export function CompactAnnouncement({ avatar, name, when, audience, badge, controls, text, note, thumbs, extra = 0, action, footer, testId }: {
  avatar: ReactNode; name: ReactNode; when?: string | null; badge?: ReactNode; text: string;
  /** Who can see it, shown beside the time on profiles. */ audience?: string | null; /** Permitted owner controls. */ controls?: ReactNode;
  /** A short line under the sentence, such as a countdown. */ note?: ReactNode;
  thumbs: ReactNode[]; extra?: number; action: ReactNode; footer?: ReactNode; testId?: string;
}) {
  return (
    <article data-testid={testId} className="announcement-card min-w-0 rounded-xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
      <div className="announcement-header grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <span className="announcement-avatar shrink-0">{avatar}</span>
        <div className="min-w-0">
          <div className="announcement-name truncate text-sm font-semibold">{name}</div>
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">{when && <PostTime iso={when} />}{audience && <><span aria-hidden="true">·</span><span className="inline-flex items-center gap-1">{audience === "Public" ? <Globe2 className="h-3 w-3" aria-hidden="true" /> : <Lock className="h-3 w-3" aria-hidden="true" />}{audience}</span></>}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{badge}{controls}</div>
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
type GroupPost = CommunityActivityPost & { id: string; user_id: string; username: string; created_at: string; image_url: string | null; caption?: string | null; allow_comments?: boolean };
type ProfileExtras<P> = { /** Who can see it; profiles show this beside the time. */ audience?: string | null; /** Owner controls for each folded post. */ rowControls?: (post: P) => ReactNode };

/** Every post folded into a compact announcement, each opening its own listing or Vault item. */
export function AnnouncementItems<P extends GroupPost>({ posts, rowControls }: { posts: P[]; rowControls?: (post: P) => ReactNode }) {
  return (
    <details className="mt-2 text-xs" data-testid="announcement-items">
      <summary className="cursor-pointer py-2 font-semibold text-primary">Show all {posts.length}</summary>
      <ul className="divide-y divide-border">
        {posts.map((p) => {
          const href = safeCommunityActivityHref(p.activity_href), image = safeCommunityActivityImage(p.image_url);
          const body = <>{image ? <StorageImage src={image} alt="" loading="lazy" className="h-10 w-10 rounded bg-muted object-contain" /> : <span className="flex h-10 w-10 items-center justify-center rounded bg-muted"><Gem className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></span>}<span className="min-w-0"><span className="line-clamp-1 text-sm">{p.caption || "Vault item"}</span><PostTime iso={p.created_at} /></span></>;
          return <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5">{href ? <a href={href} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2">{body}</a> : <span className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2">{body}</span>}{rowControls?.(p)}</li>;
        })}
      </ul>
    </details>
  );
}

/** A member's newly shared merchandise as one compact announcement; each small picture opens its own listing. */
export function MerchandiseGroupCard<P extends GroupPost>({ group, audience, rowControls }: { group: MerchandiseActivityGroup<P> } & ProfileExtras<P>) {
  const p = group.anchor, first = group.items[0]?.href ?? null;
  return (
    <CompactAnnouncement
      testId="merchandise-announcement"
      avatar={<FeedAuthorAvatar userId={p.user_id} username={p.username} />}
      name={<Link to="/@{$username}" params={{ username: p.username }} className="text-primary">@{p.username}</Link>}
      when={p.created_at} audience={audience}
      text={group.count === 1 ? (p.caption ?? "") : merchandiseGroupText(`@${p.username}`, group.count)}
      thumbs={group.items.map((item, i) => item.href ? <a key={i} href={item.href} aria-label="View Item"><AnnouncementThumb src={item.image} alt="" /></a> : <span key={i}><AnnouncementThumb src={item.image} alt="" /></span>)}
      extra={group.extra}
      action={group.count === 1 && first ? <a href={first} className={ACTION}>View Item</a> : null}
      footer={<>{(group.posts.length > 1 || rowControls) && <AnnouncementItems posts={group.posts} rowControls={rowControls} />}<SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments ?? true} /></>}
    />
  );
}

export function VaultGroupCard<P extends GroupPost>({ group, engagement = true, audience, rowControls }: { group: VaultActivityGroup<P>; engagement?: boolean } & ProfileExtras<P>) {
  const p = group.anchor;
  const open = { to: "/vault/discover" as const, search: { owner: p.username } };
  return (
    <CompactAnnouncement
      testId="vault-announcement"
      avatar={<FeedAuthorAvatar userId={p.user_id} username={p.username} />}
      name={<Link to="/@{$username}" params={{ username: p.username }} className="text-primary">@{p.username}</Link>}
      when={p.created_at} audience={audience}
      text={vaultGroupText(`@${p.username}`, group.count)}
      thumbs={group.thumbs.map((src, i) => { const item = group.links[i]; return item ? <a key={src} href={item} aria-label="View Vault item"><AnnouncementThumb src={src} alt="" /></a> : <Link key={src} {...open} aria-label="View Vault"><AnnouncementThumb src={src} alt="" /></Link>; })}
      extra={group.extra}
      action={<Link {...open} className={ACTION}>View Vault</Link>}
      footer={engagement || rowControls ? <>{rowControls && <AnnouncementItems posts={group.posts} rowControls={rowControls} />}{engagement && <SocialEngagement source="feed" postId={p.id} allowComments={p.allow_comments ?? true} />}</> : undefined}
    />
  );
}

const KIND_ICONS: Record<string, typeof Trophy> = { achievement: Trophy, seller: Store, trade: Repeat, show: Radio };

/** Marks official PB Store store news in the Community Feed and on Home. */
export function PbHubBadge() {
  return <span data-testid="pb-hub-badge" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold ring-1 ring-gold/25"><Store className="h-3 w-3" aria-hidden="true" />PB Store</span>;
}

const ACTIVITY_ACTIONS: Array<[RegExp, string]> = [[/^\/market\//, "View Item"], [/^\/shows\//, "View Show"], [/^\/seller\//, "View Store"], [/^\/@/, "View Profile"], [/^\/vault\//, "View Vault"], [/^\/rewards/, "View Rewards"]];

/**
 * Any other automatic announcement (shared merchandise, a scheduled show, a new store, an achievement, a trade
 * item) in the same compact layout, also when it is about a single item: small picture, the member's own
 * picture and name, the sentence and one button to the exact destination. Never a full-size post picture.
 */
export function ActivityCard<P extends CommunityActivityPost & { id: string; user_id: string; username: string; created_at: string; caption: string; image_url: string | null; allow_comments?: boolean }>({ post, engagement = true, hub = false, audience, controls }: { post: P; engagement?: boolean; /** The post is about a PB Store product. */ hub?: boolean; audience?: string | null; controls?: ReactNode }) {
  const href = safeCommunityActivityHref(post.activity_href), image = safeCommunityActivityImage(post.image_url);
  // A profile announcement (new profile picture or cover) always leads to the member's current profile: the saved
  // link and sentence keep the name the member had that day, which opened "profile not available" after a rename.
  const aboutProfile = !hub && !!href && /^\/@/.test(href);
  const label = hub ? "View in PB Store" : ACTIVITY_ACTIONS.find(([re]) => href && re.test(href))?.[1] ?? "Open";
  const KindIcon = post.activity_kind ? KIND_ICONS[post.activity_kind] : undefined;
  const thumb = image ? <AnnouncementThumb src={image} alt="" /> : KindIcon ? <span data-testid="announcement-icon" className="flex h-12 w-12 items-center justify-center rounded-full bg-gold/15 text-gold ring-1 ring-gold/25"><KindIcon className="h-6 w-6" aria-hidden="true" /></span> : null;
  return (
    <CompactAnnouncement
      testId={hub ? "pb-hub-announcement" : "activity-announcement"}
      badge={hub ? <PbHubBadge /> : undefined}
      avatar={<FeedAuthorAvatar userId={post.user_id} username={post.username} />}
      name={<Link to="/@{$username}" params={{ username: post.username }} className="text-primary">@{post.username}</Link>}
      when={post.created_at} audience={audience} controls={controls}
      text={hub ? pbHubCaption(post.caption) : aboutProfile ? post.caption.replace(/^@[A-Za-z0-9_.]+/, `@${post.username}`) : post.caption}
      thumbs={thumb ? [aboutProfile && image
        // The picture opens full size with this post's reactions, comments and sharing; the button goes to the profile.
        ? <PersonalPhotoViewer key="thumb" src={image} alt="Profile picture update" caption={post.caption.replace(/^@[A-Za-z0-9_.]+/, `@${post.username}`)} postId={engagement ? post.id : null} trigger={thumb} post={{ username: post.username, userId: post.user_id, date: post.created_at, caption: post.caption.replace(/^@[A-Za-z0-9_.]+/, `@${post.username}`), engagement: engagement ? { source: 'feed', postId: post.id, allowComments: post.allow_comments ?? true } : null }} />
        : href ? <a key="thumb" href={href} aria-label={label}>{thumb}</a> : <span key="thumb">{thumb}</span>] : []}
      action={aboutProfile ? <Link to="/@{$username}" params={{ username: post.username }} className={ACTION}>{label}</Link> : href ? <a href={href} className={ACTION}>{label}</a> : null}
      footer={engagement ? <SocialEngagement source="feed" postId={post.id} allowComments={post.allow_comments ?? true} /> : undefined}
    />
  );
}
