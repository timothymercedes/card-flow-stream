import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { featuredFirst } from '@/lib/featuredPosts';
import { searchEmptyText, searchMatches, useSearchTerm } from "@/lib/searchTerm";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useCommunityFeed } from '@/hooks/useCommunityFeed';
import { loadFeedProfilePosts } from '@/lib/feedProfilePosts.functions';
import { FeedAuthorAvatar } from './FeedAuthorAvatar';
import { FeedCaption } from './FeedCaption';
import { FeedPhotoItem } from './FeedPhotoItem';
import { PersonalVisitorMedia } from './PersonalVisitorMedia';
import { SocialEngagement } from './SocialEngagement';
import { Button } from './ui/button';
import { RefreshCw } from 'lucide-react';
import { HomeNote, HOME_ROW_POST, RailEnd } from './HomeSection';
import { PostTime } from './PageKit';
import { ActivityCard, VaultGroupCard } from './CompactAnnouncement';
import { groupVaultActivity } from '@/lib/communityActivity';
import { usePbHubPosts } from '@/hooks/usePbHubPosts';
import { isReelPost } from '@/lib/reels';
import { HOME_EMPTY_TEXT } from '@/lib/homeLayout';

export function HomeSocialPreview({ onEmpty, onShown }: { onEmpty?: (empty: boolean) => void; /** What this section shows, so later Home sections can avoid repeating it. */ onShown?: (keys: string[]) => void } = {}) {
  const { user } = useAuth();
  const { preferences } = useDiscoveryPreferences();
  const feed = useCommunityFeed(user?.id);
  const loadProfiles = useServerFn(loadFeedProfilePosts);
  const profiles = useQuery({ queryKey: ['feed-profile-posts', user?.id ?? 'guest'], queryFn: () => loadProfiles(), staleTime: 30_000, refetchInterval: 60_000 });
  // A member's Public Vault activity shows as one compact announcement, so it can never fill the preview.
  const hubPosts = usePbHubPosts(feed.posts);
  const grouped = groupVaultActivity(feed.posts);
  const vaultGroups = new Map(grouped.flatMap(g => g.type === 'vault' ? [[g.group.anchor.id, g.group] as const] : []));
  const ordered = [...grouped.map(g => ({ kind: 'feed' as const, post: g.type === 'vault' ? g.group.anchor : g.post })), ...(profiles.data?.posts ?? []).filter(post => !isReelPost(post)).map(post => ({kind:'personal' as const,post}))]
    .filter(item => discoveryAllowed(preferences, preferences.search ? `${item.post.caption} @${item.post.username}` : item.post.caption))
    .sort((a,b) => b.post.created_at.localeCompare(a.post.created_at));
  // The Owner's featured post comes first while its time runs (src/lib/featuredPosts.ts).
  const items = featuredFirst(ordered, item => item.post.id, Date.now()).slice(0,10);
  // A burst of one member's Vault posts folds into a single card, so read further until the row is filled.
  const short = items.length < 10 && feed.hasNextPage && !feed.isFetching && !feed.isError && (feed.data?.pages.length ?? 0) < 6;
  const fetchMore = feed.fetchNextPage;
  useEffect(() => { if (short) void fetchMore(); }, [short, fetchMore]);
  const settled = !feed.isPending && !feed.isError && !profiles.isPending && !short && !feed.isFetchingNextPage;
  const none = settled && items.length === 0;
  useEffect(() => { if (settled) onEmpty?.(none); }, [settled, none, onEmpty]);
  const shownKeys = items.flatMap(({kind,post}) => kind === 'feed' && vaultGroups.has(post.id) ? [`vault:${post.username.toLowerCase()}`] : []).join('\n');
  useEffect(() => { if (settled) onShown?.(shownKeys ? shownKeys.split('\n') : []); }, [settled, shownKeys, onShown]);
  return <>
    <div className="mb-3 flex justify-end"><Button variant="ghost" size="sm" aria-label="Refresh homepage community posts" disabled={feed.isFetching} onClick={() => { void feed.refetch(); void profiles.refetch(); }}><RefreshCw />Refresh</Button></div>
    {feed.isPending ? <HomeNote role="status">Loading community posts…</HomeNote> : feed.isError ? <HomeNote role="alert" tone="error">Community posts couldn't load.</HomeNote> : !items.length ? <HomeNote>{searchEmptyText(preferences.search, HOME_EMPTY_TEXT.community)}</HomeNote> :
    <div className={HOME_ROW_POST} data-testid="home-community">{items.map(({kind,post}) => {
      const vaultGroup = kind === 'feed' ? vaultGroups.get(post.id) : undefined;
      if (vaultGroup) return <VaultGroupCard key={`vault:${post.id}`} group={vaultGroup} />;
      if (kind === 'feed' && post.activity_kind) return <ActivityCard key={`activity:${post.id}`} post={post} hub={!!post.activity_source_id && hubPosts.has(post.activity_source_id)} />;
      return <article key={`${kind}:${post.id}`} data-testid="home-post" className="home-social-card flex min-h-80 min-w-0 flex-col rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-colors hover:border-highlight/40">
      <div className="flex items-center gap-3"><FeedAuthorAvatar userId={post.user_id} username={post.username} sizeClass="h-12 w-12" /><div className="min-w-0"><Link to="/@{$username}" params={{username:post.username}} className="block truncate text-base font-semibold text-primary">@{post.username}</Link><PostTime iso={post.created_at} /></div></div>
      {kind === 'feed' && post.moderation_status === 'pending' && user?.id === post.user_id && <p className="mt-2 text-xs text-muted-foreground">In review · only you see this</p>}
      <div className="home-social-caption my-2 line-clamp-3 text-base leading-6"><FeedCaption text={post.caption} /></div>
      {/* Home shows a compact, evenly sized preview; the full picture or video is in the Community Feed. */}
      <div className="home-social-media max-h-32 overflow-hidden rounded-lg">{kind === 'feed' ? post.image_url && <FeedPhotoItem key={post.image_url} src={post.image_url} caption={post.caption} post={{ username: post.username, userId: post.user_id, date: post.created_at, caption: post.caption, engagement: { source: 'feed', postId: post.id, photoId: post.id, allowComments: post.allow_comments } }} /> : post.media.slice(0, 1).map(media => <PersonalVisitorMedia key={media.id} id={media.id} kind={media.kind} viewer={user?.id} post={{ username: post.username, userId: post.user_id, date: post.created_at, caption: post.caption, engagement: { source: 'personal', postId: post.id, photoId: media.id, allowComments: post.allow_comments } }} />)}</div>
      <div className="mt-auto"><SocialEngagement source={kind === 'feed' ? 'feed' : 'personal'} postId={post.id} allowComments={post.allow_comments} /></div>
    </article>})}<RailEnd className="w-40!" /></div>}
  </>;
}
