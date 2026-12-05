import { supabase } from '@/integrations/supabase/client';

export type FollowListKind = 'followers' | 'following';
export const FOLLOW_LIST_PAGE_SIZE = 50;

/** Existing RPCs enforce list visibility and blocks; never fall back to table reads. */
export async function loadProfileFollowList(userId: string, kind: FollowListKind, offset: number) {
  const { data, error } = await supabase.rpc(kind === 'followers' ? 'list_followers' : 'list_following', { _user: userId })
    .range(offset, offset + FOLLOW_LIST_PAGE_SIZE - 1);
  if (error) throw new Error('This list could not load. Please try again.');
  return data ?? [];
}