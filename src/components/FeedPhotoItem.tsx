import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { useState } from 'react';
import { ImageOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { isFeedVideoUrl } from '@/lib/feedVideo';
import { PictureDialog, type PicturePost } from './PictureDetails';

/** A regular video post: plays in place with the dark player, loads only its first details until played. */
export function FeedVideoItem({ src, caption = '' }: { src: string; caption?: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  return <div className="mt-3" data-testid="feed-video">
    {failed ? <div role="status" className="flex min-h-32 items-center justify-center gap-3 rounded-lg bg-muted p-4 text-muted-foreground"><ImageOff /><span className="text-sm">Video unavailable</span><Button variant="outline" size="icon" aria-label="Retry video" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}><RefreshCw /></Button></div> :
      <StorageVideo key={`${src}:${attempt}`} src={src} controls playsInline preload="metadata" aria-label={caption || 'Community post video'} onError={() => setFailed(true)} className="pb-video" />}
  </div>;
}

/** Uses only the supplied authorized source; never substitutes storage/signed URLs. */
/** post: who posted it and its post, so the opened photo shows the author, caption, reactions and comments. */
export function FeedPhotoItem({ post, ...props }: { src: string; caption?: string; post?: PicturePost | null | undefined }) {
  return isFeedVideoUrl(props.src) ? <FeedVideoItem {...props} /> : <FeedPhoto {...props} post={post} />;
}

function FeedPhoto({ src, caption = '', post }: { src: string; caption?: string; post?: PicturePost | null | undefined }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  return <div className="mt-3">
    {failed ? <div role="status" className="flex min-h-32 items-center justify-center gap-3 rounded-lg bg-muted p-4 text-muted-foreground"><ImageOff /><span className="text-sm">Photo unavailable</span><Button variant="outline" size="icon" aria-label="Retry photo" onClick={() => { setFailed(false); setLoading(true); setAttempt(n => n + 1); }}><RefreshCw /></Button></div> :
      <Button variant="ghost" className="relative h-auto min-h-32 w-full overflow-hidden rounded-lg bg-muted p-0" aria-label="Enlarge post photo" onClick={() => setOpen(true)}>
        {loading && <span className="absolute inset-0 animate-pulse bg-muted" aria-label="Loading photo" />}
        <StorageImage key={`${src}:${attempt}`} src={src} alt={caption || 'Community post photo'} loading="lazy" onLoad={() => setLoading(false)} onError={() => { setFailed(true); setLoading(false); }} className="max-h-96 w-full object-contain" />
      </Button>}
    {post ? <PictureDialog open={open} onOpenChange={setOpen} src={src} alt={caption || 'Community post photo'} post={post} /> : <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-w-[min(94vw,960px)]"><DialogTitle>Post photo</DialogTitle><DialogDescription>{caption || 'Community photograph'}</DialogDescription><StorageImage src={src} alt={caption || 'Community post photo'} className="max-h-[72dvh] w-full object-contain" /></DialogContent></Dialog>}
  </div>;
}