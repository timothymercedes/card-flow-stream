import { AutoLoadMore } from "@/components/AutoLoadMore";
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { WithActivity } from '@/components/ActivityDot';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { FOLLOW_LIST_PAGE_SIZE, loadProfileFollowList, type FollowListKind } from '@/lib/profileFollowLists';

export function ProfileFollowCounts({ userId, followers, following, layout = 'inline' }: {
  userId: string; followers: number | null | undefined; following: number | null | undefined;
  /** 'card' is the two-column layout of the Community sidebar; 'inline' the profile page row. */
  layout?: 'inline' | 'card';
}) {
  const { user } = useAuth();
  // Remount on profile/session changes, so another viewer never inherits an open list.
  return <FollowCounts key={`${userId}:${user?.id ?? 'guest'}`} userId={userId} viewerId={user?.id ?? 'guest'} followers={followers} following={following} layout={layout} />;
}

function FollowCounts({ userId, viewerId, followers, following, layout }: {
  userId: string; viewerId: string; followers: number | null | undefined; following: number | null | undefined; layout: 'inline' | 'card';
}) {
  const [kind, setKind] = useState<FollowListKind | null>(null);
  const query = useInfiniteQuery({
    queryKey: ['profile-follow-list', viewerId, userId, kind],
    initialPageParam: 0,
    enabled: kind !== null,
    queryFn: ({ pageParam }) => {
      if (!kind) throw new Error('No list selected');
      return loadProfileFollowList(userId, kind, pageParam);
    },
    getNextPageParam: (last, pages) => last.length === FOLLOW_LIST_PAGE_SIZE ? pages.length * FOLLOW_LIST_PAGE_SIZE : undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const people = query.data?.pages.flat() ?? [];
  const title = kind === 'following' ? 'Following' : 'Followers';
  return <>
    {layout === 'card' ? <div className="mt-3 grid grid-cols-2 divide-x divide-border/70 text-center">
      {(['followers', 'following'] as const).map(k => <button key={k} type="button" aria-label={`View ${k}`} onClick={() => setKind(k)}
        className="flex min-h-11 flex-col items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
        <span className="text-[11px] text-muted-foreground">{k === 'followers' ? 'Followers' : 'Following'}</span>
        <strong className="text-base font-black tabular-nums">{(k === 'followers' ? followers : following) ?? '—'}</strong>
      </button>)}
    </div> : <div className="personal-counts">
      <Button variant="ghost" aria-label="View followers" className="!h-auto !min-h-11 !flex-row !items-baseline !gap-2 !px-0" onClick={() => setKind('followers')}><strong>{followers ?? '—'}</strong><span>Followers</span></Button>
      <Button variant="ghost" aria-label="View following" className="!h-auto !min-h-11 !flex-row !items-baseline !gap-2 !px-0" onClick={() => setKind('following')}><strong>{following ?? '—'}</strong><span>Following</span></Button>
    </div>}
    <Dialog open={kind !== null} onOpenChange={open => { if (!open) setKind(null); }}>
      <DialogContent className="personal-profile-theme max-w-md">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">{title} list</DialogDescription>
        <div className="max-h-[60dvh] overflow-y-auto overscroll-contain">
          {query.isPending && <p role="status" className="py-6 text-center text-muted-foreground">Loading…</p>}
          {query.isError && <div role="alert" className="space-y-3 py-4"><p className="text-muted-foreground">{query.error.message}</p><Button variant="outline" onClick={() => void query.refetch()}>Try again</Button></div>}
          {!query.isPending && !query.isError && !people.length && <p className="py-6 text-center text-muted-foreground">No visible {kind} to show.</p>}
          <ul className="divide-y divide-border">
            {people.map(person => <li key={person.id}>
              {person.username ? <Link to="/@{$username}" params={{ username: person.username }} onClick={() => setKind(null)} className="flex min-h-16 items-center gap-3 rounded-md px-2 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
                <WithActivity userId={person.id}><Avatar className="size-11"><AvatarImage src={person.avatar_url || undefined} alt={`@${person.username}`} className="object-contain" /><AvatarFallback>{person.username.slice(0, 2).toUpperCase()}</AvatarFallback></Avatar></WithActivity>
                <span className="min-w-0 break-all text-sm font-semibold">@{person.username}</span>
              </Link> : <p className="px-2 py-3 text-sm text-muted-foreground">Profile unavailable</p>}
            </li>)}
          </ul>
          <AutoLoadMore hasMore={!!query.hasNextPage} loading={query.isFetchingNextPage} onLoad={() => query.fetchNextPage()} />
        </div>
      </DialogContent>
    </Dialog>
  </>;
}