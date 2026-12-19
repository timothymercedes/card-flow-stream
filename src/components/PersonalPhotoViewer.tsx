import { StorageImage } from '@/components/StorageMedia';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { MediaCaption, type MediaKind } from './MediaCaption';

export type PhotoMeta = { username?: string | null; kind: MediaKind; date?: string | null };

/** Uses only the image already authorized by its caller; no alternate media URL. */
export function PersonalPhotoViewer({ src, alt, caption, onError, meta }: { src: string; alt: string; caption?: string; onError?: () => void; meta?: PhotoMeta }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant="ghost" className="personal-photo-trigger" aria-label={`Enlarge ${alt.toLowerCase()}`} onClick={() => setOpen(true)}>
      <StorageImage src={src} alt={alt} loading="lazy" onError={onError} />
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="personal-profile-theme w-[min(94vw,900px)] max-w-[94vw] p-4">
        <DialogTitle>{alt}</DialogTitle>
        <DialogDescription>{caption || 'Full photograph'}</DialogDescription>
        <StorageImage src={src} alt={alt} onError={onError} className="mx-auto max-h-[72dvh] w-full object-contain" />
        {meta && <MediaCaption {...meta} onNavigate={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  </>;
}