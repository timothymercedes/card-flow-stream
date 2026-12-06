import { useEffect, useId } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useRealtimeChannel } from '@/lib/realtime';
import { FEED_COLUMNS, FEED_PAGE_SIZE, escapedFeedSearch, uniqueNewest, type CommunityFeedPost } from '@/lib/communityFeed';

/** Only caller-scoped reads. Realtime is a refetch hint, never a source of post bytes. */
export function useCommunityFeed(viewerId: string | undefined, search = '', followingIds: string[] | null = null) {
  const queryClient = useQueryClient();
  const instance = useId();
  const key = ['community-feed', viewerId ?? 'guest', search.trim(), followingIds?.join(',') ?? 'all'];
  const query = useInfiniteQuery({
    queryKey: key, initialPageParam: 0, staleTime: 15_000, refetchInterval: 30_000,
    queryFn: async ({ pageParam }) => {
      if (followingIds?.length === 0) return [] as CommunityFeedPost[];
      let read = supabase.from('posts').select(FEED_COLUMNS).is('deleted_at', null)
        .order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(pageParam, pageParam + FEED_PAGE_SIZE - 1);
      if (search.trim()) read = read.ilike('caption', `%${escapedFeedSearch(search)}%`);
      if (followingIds) read = read.in('user_id', followingIds);
      const result = await read;
      if (result.error) throw new Error('Community posts are unavailable. Please retry.');
      return (result.data ?? []) as CommunityFeedPost[];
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