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
import { RefreshCw, Plus } from 'lucide-react';
import { HomeNote } from './HomeSection';

export function HomeSocialPreview() {
  const { user } = useAuth();
  const feed = useCommunityFeed(user?.id);
  const loadProfiles = useServerFn(loadFeedProfilePosts);
  const profiles = useQuery({ queryKey: ['feed-profile-posts', user?.id ?? 'guest'], queryFn: () => loadProfiles(), staleTime: 30_000, refetchInterval: 60_000 });
  const items = [...feed.posts.map(post => ({ kind: 'feed' as const, post })), ...(profiles.data?.posts ?? []).map(post => ({kind:'personal' as const,post}))]
    .sort((a,b) => b.post.created_at.localeCompare(a.post.created_at)).slice(0,6);
  return <>
    <div className="mb-4 flex items-center justify-between gap-2"><Button asChild variant="outline" size="sm"><Link to="/feed" hash="feed-composer"><Plus />Share a post</Link></Button><Button variant="ghost" size="icon" aria-label="Refresh homepage community posts" disabled={feed.isFetching} onClick={() => { void feed.refetch(); void profiles.refetch(); }}><RefreshCw /></Button></div>
    {feed.isPending ? <HomeNote role="status">Loading community posts…</HomeNote> : feed.isError ? <HomeNote role="alert" tone="error">Community posts couldn't load.</HomeNote> : !items.length ? <HomeNote>No community posts yet.</HomeNote> :
    <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.map(({kind,post}) => <article key={`${kind}:${post.id}`} className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-colors hover:border-highlight/40">
      <div className="flex items-center gap-3"><FeedAuthorAvatar userId={post.user_id} username={post.username} /><div className="min-w-0"><Link to="/@{$username}" params={{username:post.username}} className="block truncate text-sm font-semibold text-primary">@{post.username}</Link><time dateTime={post.created_at} className="text-xs text-muted-foreground">{new Date(post.created_at).toLocaleString()}</time></div></div>
      {kind === 'feed' && post.moderation_status === 'pending' && user?.id === post.user_id && <p className="mt-2 text-xs text-muted-foreground">In review · only you see this</p>}
      <FeedCaption text={post.caption} />
      {kind === 'feed' ? post.image_url && <FeedPhotoItem key={post.image_url} src={post.image_url} caption={post.caption} /> : post.media.map(media => <PersonalVisitorMedia key={media.id} id={media.id} kind={media.kind} viewer={user?.id} />)}
      <SocialEngagement source={kind === 'feed' ? 'feed' : 'personal'} postId={post.id} allowComments={post.allow_comments} />
    </article>)}</div>}
    <div className="mt-5 flex justify-center"><Button asChild variant="outline" size="sm"><Link to="/feed">View All Community Posts</Link></Button></div>
  </>;
}
