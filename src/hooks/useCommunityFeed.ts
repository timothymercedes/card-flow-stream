import { useEffect, useId } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useRealtimeChannel } from '@/lib/realtime';
import { FEED_ACTIVITY_COLUMNS, FEED_COLUMNS, FEED_PAGE_SIZE, escapedFeedSearch, uniqueNewest, type CommunityFeedPost } from '@/lib/communityFeed';
import { communityActivitySchemaMissing } from '@/lib/communityActivity';

/** Only caller-scoped reads. Realtime is a refetch hint, never a source of post bytes. */
export function useCommunityFeed(viewerId: string | undefined, search = '', followingIds: string[] | null = null, /** False while the sign-in is still being read, so the page is not loaded once as a guest and again as the member. */ ready = true) {
  const queryClient = useQueryClient();
  const instance = useId();
  const key = ['community-feed', viewerId ?? 'guest', search.trim(), followingIds?.join(',') ?? 'all'];
  const query = useInfiniteQuery({
    queryKey: key, enabled: ready, initialPageParam: 0, staleTime: 15_000, refetchInterval: 30_000,
    queryFn: async ({ pageParam }) => {
      if (followingIds?.length === 0) return [] as CommunityFeedPost[];
      const page = (columns: string) => {
        let read = supabase.from('posts').select(columns).is('deleted_at', null)
          .order('created_at', { ascending: false }).order('id', { ascending: false })
          .range(pageParam, pageParam + FEED_PAGE_SIZE - 1);
        if (search.trim()) read = read.ilike('caption', `%${escapedFeedSearch(search)}%`);
        if (followingIds) read = read.in('user_id', followingIds);
        return read;
      };
      let result = await page(FEED_ACTIVITY_COLUMNS);
      // Before the activity release is approved, ordinary Community posts keep working unchanged.
      if (result.error && communityActivitySchemaMissing(result.error)) result = await page(FEED_COLUMNS);
      if (result.error) throw new Error('Community posts are unavailable. Please retry.');
      return (result.data ?? []) as unknown as CommunityFeedPost[];
    },
    getNextPageParam: (last, pages) => last.length === FEED_PAGE_SIZE ? pages.length * FEED_PAGE_SIZE : undefined,
  });
  useEffect(() => {
    // Purge the previous viewer's data before it could be used by another account.
    return () => { queryClient.removeQueries({ queryKey: key, exact: true }); };
  }, [viewerId]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void queryClient.invalidateQueries({ queryKey: ['community-feed', viewerId ?? 'guest'] }); }, 250);
    };
    window.addEventListener('community-posts-changed', refresh);
    window.addEventListener('online', refresh);
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearTimeout(timer); window.removeEventListener('community-posts-changed', refresh); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', visible); };
  }, [queryClient, viewerId]);
  useRealtimeChannel({ name: `community-posts-${viewerId ?? 'guest'}-${instance}` }, ch => ch
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, () => {
      window.dispatchEvent(new Event('community-posts-changed'));
    }));
  return { ...query, posts: uniqueNewest(query.data?.pages.flat() ?? []) };
}