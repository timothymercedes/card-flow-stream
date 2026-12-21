import { FeedPhotoItem } from './FeedPhotoItem';
import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { Link } from "@tanstack/react-router";
import { ProfilePostHeader } from "./ProfilePostHeader";

type Post = { id: string; body: string; image_url: string | null; created_at: string; community: { name: string; slug: string } };

/** Community posts shown on the author's profile — the same records the Community feed shows. */
export function CommunityProfilePosts({ posts, username, userId }: { posts: Post[]; username: string; userId?: string | null }) {
  if (!posts.length) return null;
  return (
    <section aria-label="Community posts" className="mt-8 space-y-3" data-testid="community-profile-posts">
      <div className="personal-section-heading"><h2>From the communities.</h2><span>{posts.length} posts</span></div>
      <div className="space-y-3">
        {posts.map((p) => (
          <article id={`post-${p.id}`} key={p.id} className="profile-post-card">
            <ProfilePostHeader userId={userId} username={username} iso={p.created_at} audience="Public"
              context={<span className="font-normal text-muted-foreground"> posted in <Link to="/communities/$slug" params={{ slug: p.community.slug }} className="font-semibold text-primary hover:underline">{p.community.name}</Link></span>} />
            {p.body && <p className="mt-3 whitespace-pre-wrap break-words text-sm">{p.body}</p>}
            {p.image_url && <FeedPhotoItem key={p.image_url} src={p.image_url} caption={p.body} post={{ username, userId: userId ?? null, date: p.created_at, caption: p.body, engagement: { source: 'community', postId: p.id, photoId: p.id } }} />}
            {p.image_url && <PhotoHeart source="community" postId={p.id} photoId={p.id} />}
            <SocialEngagement source="community" postId={p.id} />
          </article>
        ))}
      </div>
    </section>
  );
}
