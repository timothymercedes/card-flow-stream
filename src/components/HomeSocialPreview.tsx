import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { useEffect, useState } from 'react';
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
import { HomeNote } from './HomeSection';
import { TimeAgo } from './PageKit';
import { HomeReels } from './HomeReels';
import { HOME_EMPTY_TEXT } from '@/lib/homeLayout';

export function HomeSocialPreview({ onEmpty }: { onEmpty?: (empty: boolean) => void } = {}) {
  const { user } = useAuth();
  const { preferences } = useDiscoveryPreferences();
  const feed = useCommunityFeed(user?.id);
  const loadProfiles = useServerFn(loadFeedProfilePosts);
  const profiles = useQuery({ queryKey: ['feed-profile-posts', user?.id ?? 'guest'], queryFn: () => loadProfiles(), staleTime: 30_000, refetchInterval: 60_000 });
  const items = [...feed.posts.map(post => ({ kind: 'feed' as const, post })), ...(profiles.data?.posts ?? []).map(post => ({kind:'personal' as const,post}))]
    .filter(item => discoveryAllowed(preferences, item.post.caption))
    .sort((a,b) => b.post.created_at.localeCompare(a.post.created_at)).slice(0,3);
  const [noReels, setNoReels] = useState(true);
  const settled = !feed.isPending && !feed.isError && !profiles.isPending;
  const none = settled && items.length === 0;
  useEffect(() => { if (settled) onEmpty?.(none); }, [settled, none, onEmpty]);
  return <>
    <div className="mb-3 flex justify-end"><Button variant="ghost" size="sm" aria-label="Refresh homepage community posts" disabled={feed.isFetching} onClick={() => { void feed.refetch(); void profiles.refetch(); }}><RefreshCw />Refresh</Button></div>
    {feed.isPending ? <HomeNote role="status">Loading community posts…</HomeNote> : feed.isError ? <HomeNote role="alert" tone="error">Community posts couldn't load.</HomeNote> : !items.length ? <HomeNote>{HOME_EMPTY_TEXT.community}</HomeNote> :
    <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(({kind,post}) => <article key={`${kind}:${post.id}`} className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-colors hover:border-highlight/40">
      <div className="flex items-center gap-3"><FeedAuthorAvatar userId={post.user_id} username={post.username} /><div className="min-w-0"><Link to="/@{$username}" params={{username:post.username}} className="block truncate text-sm font-semibold text-primary">@{post.username}</Link><TimeAgo iso={post.created_at} /></div></div>
      {kind === 'feed' && post.moderation_status === 'pending' && user?.id === post.user_id && <p className="mt-2 text-xs text-muted-foreground">In review · only you see this</p>}
      <FeedCaption text={post.caption} />
      {kind === 'feed' ? post.image_url && <FeedPhotoItem key={post.image_url} src={post.image_url} caption={post.caption} /> : post.media.map(media => <PersonalVisitorMedia key={media.id} id={media.id} kind={media.kind} viewer={user?.id} />)}
      <SocialEngagement source={kind === 'feed' ? 'feed' : 'personal'} postId={post.id} allowComments={post.allow_comments} />
    </article>)}</div>}
    {/* Reels no longer have a Home section of their own: they show here, inside Community, and open in the Reels viewer. */}
    <div className={noReels ? 'hidden' : 'mt-5'} data-testid="home-community-reels">
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h3 className="text-base font-bold">Reels</h3><Link to="/reels" className="text-xs font-semibold text-primary">Watch Reels</Link></div>
      <HomeReels limit={6} onEmpty={setNoReels} />
    </div>
  </>;
}
