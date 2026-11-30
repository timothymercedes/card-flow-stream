import type { SupabaseClient } from '@supabase/supabase-js';

export type CommunityProfilePost = { id: string; body: string; image_url: string | null; created_at: string; community: { name: string; slug: string } };

/**
 * The author's own Community posts, read from the same community_posts rows the feed uses
 * (no copies). Only posts in official (public) communities are returned.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadCommunityPostsFor(db: SupabaseClient<any>, userId: string, limit = 50): Promise<CommunityProfilePost[]> {
  const posts = await db.from('community_posts').select('id,body,image_url,created_at,community_id').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
  if (posts.error || !posts.data?.length) return [];
  const ids = [...new Set(posts.data.map((p: any) => p.community_id as string))];
  const comms = await db.from('communities').select('id,name,slug,is_official').in('id', ids).eq('is_official', true);
  if (comms.error) return [];
  const map = new Map((comms.data ?? []).map((c: any) => [c.id as string, { name: c.name as string, slug: c.slug as string }]));
  return posts.data.flatMap((p: any) => {
    const community = map.get(p.community_id);
    return community ? [{ id: p.id as string, body: (p.body as string) ?? '', image_url: (p.image_url as string | null) ?? null, created_at: p.created_at as string, community }] : [];
  });
}
