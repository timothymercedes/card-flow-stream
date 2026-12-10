import { PostTime } from "@/components/PageKit";
import { SocialEngagement, PhotoHeart } from "./SocialEngagement";
import { Link } from "@tanstack/react-router";
import { Users } from "lucide-react";

type Post = { id: string; body: string; image_url: string | null; created_at: string; community: { name: string; slug: string } };

/** Community posts shown on the author's profile — the same records the Community feed shows. */
export function CommunityProfilePosts({ posts, username }: { posts: Post[]; username: string }) {
  if (!posts.length) return null;
  return (
    <section aria-label="Community posts" className="mt-8 space-y-3" data-testid="community-profile-posts">
      <div className="personal-section-heading"><h2>From the communities.</h2><span>{posts.length} posts</span></div>
      <div className="space-y-3">
        {posts.map((p) => (
          <article id={`post-${p.id}`} key={p.id} className="rounded-2xl border border-border bg-card p-4">
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              <span>@{username} posted in</span>
              <Link to="/communities/$slug" params={{ slug: p.community.slug }} className="font-semibold text-primary hover:underline">{p.community.name}</Link>
              <span>· <PostTime iso={p.created_at} /></span>
            </p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{p.body}</p>
            {p.image_url && <img src={p.image_url} alt="" loading="lazy" className="mt-2 max-h-80 rounded-lg object-contain" />}
            {p.image_url && <PhotoHeart source="community" postId={p.id} photoId={p.id} />}
            <SocialEngagement source="community" postId={p.id} />
          </article>
        ))}
      </div>
    </section>
  );
}
