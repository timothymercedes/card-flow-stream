import { StorageImage } from '@/components/StorageMedia';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { MediaCaption, type MediaKind } from './MediaCaption';
import { SocialEngagement } from './SocialEngagement';
import { PictureDialog, type PicturePost } from './PictureDetails';

export type PhotoMeta = { username?: string | null; kind: MediaKind; date?: string | null };

/** Uses only the image already authorized by its caller; no alternate media URL. */
/** postId: the picture's own Community post; its reactions and comments are the same here and in the feed. */
/** post: who posted the picture, its caption and its post; the opened picture then shows all of them with reactions and comments. */
/** trigger: a caller's own small picture to tap (an announcement thumbnail); the full picture still opens here. */
export function PersonalPhotoViewer({ src, alt, caption, onError, meta, postId, trigger, post }: { post?: PicturePost | null | undefined; src: string; alt: string; caption?: string; onError?: () => void; meta?: PhotoMeta; postId?: string | null; trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    {trigger
      ? <button type="button" data-testid="picture-open" className="rounded-xl focus-visible:outline-2 focus-visible:outline-primary" aria-label={`Enlarge ${alt.toLowerCase()}`} onClick={() => setOpen(true)}>{trigger}</button>
      : <Button type="button" variant="ghost" className="personal-photo-trigger" aria-label={`Enlarge ${alt.toLowerCase()}`} onClick={() => setOpen(true)}>
      <StorageImage src={src} alt={alt} loading="lazy" onError={onError} />
    </Button>}
    {post ? <PictureDialog open={open} onOpenChange={setOpen} src={src} alt={alt} post={post} onError={onError} themed /> : <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="personal-profile-theme max-h-[92dvh] w-[min(94vw,900px)] max-w-[94vw] overflow-y-auto p-4">
        <DialogTitle>{alt}</DialogTitle>
        <DialogDescription>{caption || 'Full photograph'}</DialogDescription>
        <StorageImage src={src} alt={alt} onError={onError} className={`mx-auto w-full object-contain ${postId ? 'max-h-[52dvh]' : 'max-h-[72dvh]'}`} />
        {meta && <MediaCaption {...meta} onNavigate={() => setOpen(false)} />}
        {postId && open && <div data-testid="picture-engagement"><SocialEngagement source="feed" postId={postId} allowComments /></div>}
      </DialogContent>
    </Dialog>}
  </>;
}