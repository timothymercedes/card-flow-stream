import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { getProfileLook } from '@/lib/profileLook.functions';
import { useAuth } from '@/hooks/useAuth';
import { AvatarLightbox } from './AvatarLightbox';
import { AuthorizedProfileAvatar } from './AuthorizedProfileAvatar';
import { loadPersonalVisitor } from '@/lib/personalProfileVisitor.functions';

export function FeedAuthorAvatar({ userId, username, sizeClass = 'h-9 w-9' }: { userId: string; username: string; sizeClass?: string }) {
  const { user } = useAuth();
  const look = useServerFn(getProfileLook);
  const visitor = useServerFn(loadPersonalVisitor);
  const query = useQuery({
    queryKey: ['feed-author-picture', user?.id ?? 'guest', userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async () => {
      const [photo, branding, personal] = await Promise.allSettled([
        // The profiles table refuses visitors who are not signed in; they get the store logo or personal picture below.
        user ? supabase.from('profiles').select('avatar_url').eq('id', userId).maybeSingle() : { data: null, error: null },
        look({ data: { userId } }),
        username ? visitor({ data: { username } }) : Promise.resolve(null),
      ]);
      const profile = photo.status === 'fulfilled' ? photo.value : null;
      const appearance = branding.status === 'fulfilled' ? branding.value : null;
      const social = personal.status === 'fulfilled' ? personal.value : null;
      return { fallback: (!profile?.error && profile?.data?.avatar_url) || appearance?.store_logo_url || null, mediaId: social?.media.find(m => m.slot === 'avatar')?.id ?? null };
    },
  });
  const picture = query.data;
  return picture?.mediaId ? <AuthorizedProfileAvatar key={`${user?.id ?? 'guest'}:${picture.mediaId}`} mediaId={picture.mediaId} viewerId={user?.id} username={username} fallback={picture.fallback} sizeClass={sizeClass} /> : <AvatarLightbox key={`${userId}:${picture?.fallback ?? ''}`} src={picture?.fallback} username={username} sizeClass={sizeClass} />;
}