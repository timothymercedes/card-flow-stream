import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { AvatarLightbox } from './AvatarLightbox';
import { AuthorizedProfileAvatar } from './AuthorizedProfileAvatar';
import { loadAuthorPictures } from '@/lib/personalProfileVisitor.functions';
import { createAuthorPictureBatcher } from '@/lib/authorPictures';

// Every author picture drawn in the same moment shares one request (see src/lib/authorPictures.ts).
const askForPicture = createAuthorPictureBatcher((usernames) => loadAuthorPictures({ data: { usernames } }));

export function FeedAuthorAvatar({ userId, username, sizeClass = 'h-9 w-9' }: { userId: string; username: string; sizeClass?: string }) {
  const { user } = useAuth();
  const viewer = user?.id ?? 'guest';
  const query = useQuery({
    queryKey: ['feed-author-picture', viewer, userId, username],
    enabled: !!userId && !!username,
    staleTime: 30_000,
    // A person's picture is their own profile picture, or their initials. A store logo belongs to the store
    // and is never shown as the person: it made members appear with a picture they never chose.
    queryFn: async () => { const picture = await askForPicture(viewer, username); return { fallback: picture.avatar_url, mediaId: picture.mediaId }; },
  });
  const picture = query.data;
  return picture?.mediaId ? <AuthorizedProfileAvatar key={`${viewer}:${picture.mediaId}`} mediaId={picture.mediaId} viewerId={user?.id} username={username} fallback={picture.fallback} sizeClass={sizeClass} userId={userId} /> : <AvatarLightbox key={`${userId}:${picture?.fallback ?? ''}`} src={picture?.fallback} username={username} sizeClass={sizeClass} userId={userId} />;
}
