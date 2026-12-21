import { Link } from '@tanstack/react-router';
import { StorageImage } from '@/components/StorageMedia';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FeedAuthorAvatar } from '@/components/FeedAuthorAvatar';
import { FeedCaption } from '@/components/FeedCaption';
import { PostTime } from '@/components/PageKit';
import { PhotoHeart, SocialEngagement } from '@/components/SocialEngagement';
import type { SocialSource } from '@/lib/socialInteractions';

/** What an opened picture shows with it: who posted it, when, its caption and the post it belongs to. */
export type PicturePost = {
  username?: string | null | undefined; userId?: string | null | undefined; date?: string | null | undefined; caption?: string | null | undefined;
  /** The post the picture belongs to. Reactions and comments are the post's own, so they match everywhere it appears. */
  engagement?: { source: SocialSource; postId: string; photoId?: string | undefined; allowComments?: boolean | undefined } | null | undefined;
};

/** Under every opened picture: the member who posted it, the caption, reactions and comments. It decides nothing about access. */
export function PictureDetails({ post, onNavigate }: { post: PicturePost; onNavigate?: () => void }) {
  const name = (post.username ?? '').replace(/^@/, '').trim();
  const e = post.engagement;
  return <div data-testid="picture-details" className="min-w-0 space-y-2">
    {name && <div data-testid="picture-author" className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
      {post.userId ? <FeedAuthorAvatar userId={post.userId} username={name} sizeClass="h-10 w-10" /> : <span className="h-10 w-10 rounded-full bg-muted" aria-hidden="true" />}
      <div className="min-w-0">
        <Link to="/@{$username}" params={{ username: name }} {...(onNavigate ? { onClick: onNavigate } : {})} className="block truncate text-sm font-semibold text-primary hover:underline">@{name}</Link>
        {post.date && <PostTime iso={post.date} />}
      </div>
    </div>}
    {post.caption?.trim() && <div data-testid="picture-caption"><FeedCaption text={post.caption} /></div>}
    {e && <div data-testid="picture-engagement" key={`${e.source}:${e.postId}`}>
      {e.photoId && <PhotoHeart source={e.source} postId={e.postId} photoId={e.photoId} />}
      <SocialEngagement source={e.source} postId={e.postId} allowComments={e.allowComments ?? true} defaultOpen />
    </div>}
  </div>;
}

/** The one window an enlarged post picture opens in, with the picture already authorized by its caller. */
export function PictureDialog({ open, onOpenChange, src, alt, post, onError, themed = false }: { open: boolean; onOpenChange: (open: boolean) => void; src: string; alt: string; post: PicturePost; onError?: (() => void) | undefined; themed?: boolean }) {
  const name = (post.username ?? '').replace(/^@/, '').trim();
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent data-testid="picture-dialog" className={`${themed ? 'personal-profile-theme ' : ''}max-h-[92dvh] w-[min(94vw,900px)] max-w-[94vw] overflow-y-auto p-4`}>
      <DialogTitle className="sr-only">{name ? `${alt} · @${name}` : alt}</DialogTitle>
      <DialogDescription className="sr-only">Full picture with who posted it, the caption, reactions and comments.</DialogDescription>
      <StorageImage src={src} alt={alt} {...(onError ? { onError } : {})} className={`mx-auto mt-6 w-full object-contain ${post.engagement ? 'max-h-[52dvh]' : 'max-h-[70dvh]'}`} />
      {open && <PictureDetails post={post} onNavigate={() => onOpenChange(false)} />}
    </DialogContent>
  </Dialog>;
}
