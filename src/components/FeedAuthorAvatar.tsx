import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { getProfileLook } from '@/lib/profileLook.functions';
import { useAuth } from '@/hooks/useAuth';
import { AvatarLightbox } from './AvatarLightbox';
import { AuthorizedProfileAvatar } from './AuthorizedProfileAvatar';
import { loadPersonalVisitor } from '@/lib/personalProfileVisitor.functions';

export function FeedAuthorAvatar({ userId, username }: { userId: string; username: string }) {
  const { user } = useAuth();
  const look = useServerFn(getProfileLook);
  const visitor = useServerFn(loadPersonalVisitor);
  const query = useQuery({
    queryKey: ['feed-author-picture', user?.id ?? 'guest', userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async () => {
      const [photo, branding, personal] = await Promise.all([
        // The profiles table refuses visitors who are not signed in; they get the store logo or personal picture below.
        user ? supabase.from('profiles').select('avatar_url').eq('id', userId).maybeSingle() : { data: null, error: null },
        look({ data: { userId } }),
        username ? visitor({ data: { username } }) : Promise.resolve(null),
      ]);
      return { fallback: (!photo.error && photo.data?.avatar_url) || branding.store_logo_url || null, mediaId: personal?.media.find(m => m.slot === 'avatar')?.id ?? null };
    },
  });
  const picture = query.data;
  return picture?.mediaId ? <AuthorizedProfileAvatar key={`${user?.id ?? 'guest'}:${picture.mediaId}`} mediaId={picture.mediaId} viewerId={user?.id} username={username} fallback={picture.fallback} /> : <AvatarLightbox key={`${userId}:${picture?.fallback ?? ''}`} src={picture?.fallback} username={username} sizeClass="h-9 w-9" />;
}