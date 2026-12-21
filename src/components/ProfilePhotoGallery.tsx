import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, MoreVertical } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { StorageImage } from '@/components/StorageMedia';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { MediaCaption } from '@/components/MediaCaption';
import { PhotoHeart, SocialEngagement } from '@/components/SocialEngagement';
import { PHOTO_CATEGORIES, PHOTO_USE_LABEL, categoryCounts, inCategory, type GalleryRecord, type PhotoCategory } from '@/lib/photoGallery';
import { tx, useTxLanguage } from '@/lib/phase2Text';

export type PhotoAction = {
  key: string; label: string; icon?: ReactNode; destructive?: boolean;
  /** Asked before the action runs: permanent deletion, or a picture that is in use and must be changed first. */
  confirm?: { title: string; text: string; action: string; destructive?: boolean };
  run: () => Promise<void> | void;
};
export type GalleryPhoto = GalleryRecord<PhotoAction, (mode: 'thumb' | 'full') => ReactNode>;

/**
 * The one Photos gallery of a personal profile, for its owner and for visitors: category filters, square thumbnails
 * (three across on phones), a three-dot menu for the owner on every picture and a full-screen viewer. It decides
 * nothing about who may see or change a picture; it shows the pictures and actions it is given.
 */
export function ProfilePhotoGallery({ photos, username, empty }: { photos: GalleryPhoto[]; username: string; empty?: ReactNode }) {
  useTxLanguage();
  const [category, setCategory] = useState<PhotoCategory>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ photo: GalleryPhoto; action: PhotoAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const counts = useMemo(() => categoryCounts(photos), [photos]);
  const shown = useMemo(() => photos.filter((p) => inCategory(p, category)), [photos, category]);
  const index = shown.findIndex((p) => p.key === openKey);
  const open = index >= 0 ? shown[index] ?? null : null;
  // A picture that was deleted, or filtered away, closes its viewer instead of leaving an empty window.
  useEffect(() => { if (openKey && index < 0) setOpenKey(null); }, [openKey, index]);

  const perform = async (action: PhotoAction) => {
    setBusy(true);
    try { await action.run(); }
    catch (e) { toast.error(e instanceof Error ? e.message : tx('That could not be done. Please try again.')); }
    finally { setBusy(false); setAsking(null); }
  };
  const choose = (photo: GalleryPhoto, action: PhotoAction) => { if (action.confirm) setAsking({ photo, action }); else void perform(action); };
  const title = (p: GalleryPhoto) => p.uses.map((u) => tx(PHOTO_USE_LABEL[u])).join(' · ');
  const menu = (p: GalleryPhoto, view: boolean) => p.actions.length ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" data-testid="photo-menu" aria-label={`${tx('Manage picture')}: ${title(p)}`} disabled={busy} className={view ? 'pb-photo-menu absolute right-0 top-0' : 'pb-photo-menu'}>
          <span aria-hidden="true"><MoreVertical className="h-4 w-4" /></span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="personal-profile-theme z-[320] min-w-56">
        {view && <DropdownMenuItem className="min-h-11" onSelect={() => setOpenKey(p.key)}><Eye className="h-4 w-4" />{tx('View picture')}</DropdownMenuItem>}
        {p.actions.map((a) => <DropdownMenuItem key={a.key} data-action={a.key} className={`min-h-11 ${a.destructive ? 'text-destructive focus:text-destructive' : ''}`} onSelect={() => choose(p, a)}>{a.icon}{tx(a.label)}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;
  const badges = (p: GalleryPhoto) => <>
    {p.inUse.length > 0 && <span data-testid="photo-in-use" className="pb-photo-badge bg-primary text-primary-foreground">{tx('In use now')}</span>}
    {p.hidden && <span data-testid="photo-hidden" className="pb-photo-badge bg-background/85 text-foreground"><EyeOff className="h-3 w-3" aria-hidden="true" />{tx('Only you')}</span>}
  </>;

  return <section aria-label={tx('Photos')} data-testid="profile-photo-gallery" className="min-w-0">
    <div role="tablist" aria-label={tx('Photo categories')} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
      {PHOTO_CATEGORIES.map((c) => <button key={c.key} type="button" role="tab" aria-selected={category === c.key} data-category={c.key} onClick={() => setCategory(c.key)}
        className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold ${category === c.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`}>
        {tx(c.label)}<span className="tabular-nums opacity-75">{counts[c.key]}</span>
      </button>)}
    </div>
    {shown.length === 0
      ? <div className="personal-empty" data-testid="photo-gallery-empty">{photos.length === 0 && empty ? empty : <p>{tx('No pictures here yet.')}</p>}</div>
      : <ul className="pb-photo-grid mt-2 grid grid-cols-3 gap-1.5 sm:gap-2 md:grid-cols-4 xl:grid-cols-5">
        {shown.map((p) => <li key={p.key} data-testid="photo-tile" data-uses={p.uses.join(' ')} className="relative aspect-square min-w-0 overflow-hidden rounded-lg bg-muted">
          <button type="button" aria-label={`${tx('View picture')}: ${title(p)}`} className="pb-photo-thumb block h-full w-full" onClick={() => setOpenKey(p.key)}>{p.image?.('thumb')}</button>
          <div className="pointer-events-none absolute bottom-1 left-1 flex max-w-[calc(100%-0.5rem)] flex-wrap gap-1">{badges(p)}</div>
          {menu(p, true)}
        </li>)}
      </ul>}

    <Dialog open={!!open} onOpenChange={(v) => { if (!v) setOpenKey(null); }}>
      {open && <DialogContent data-testid="photo-viewer" className="personal-profile-theme pb-photo-viewer">
        <div className="flex min-w-0 items-center gap-2 pr-10">
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base">{title(open)}</DialogTitle>
            <DialogDescription className="sr-only">{tx('Full picture')}</DialogDescription>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">{badges(open)}</div>
          {menu(open, false)}
        </div>
        <div className="pb-photo-stage relative">
          {open.image?.('full')}
          {index > 0 && <Button type="button" variant="secondary" size="icon" aria-label={tx('Previous picture')} className="absolute left-1 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full" onClick={() => setOpenKey(shown[index - 1]?.key ?? null)}><ChevronLeft /></Button>}
          {index < shown.length - 1 && <Button type="button" variant="secondary" size="icon" aria-label={tx('Next picture')} className="absolute right-1 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full" onClick={() => setOpenKey(shown[index + 1]?.key ?? null)}><ChevronRight /></Button>}
        </div>
        <div className="space-y-2 px-1">
          {open.uses.map((u) => <MediaCaption key={u} username={username} kind={u === 'uploaded' ? 'photo' : u} date={open.date} onNavigate={() => setOpenKey(null)} />)}
          {!open.date && <p className="text-xs text-muted-foreground">{tx('Date not recorded')}</p>}
          {open.caption && <p className="whitespace-pre-wrap break-words text-sm">{open.caption}</p>}
          {open.engagement
            ? <div data-testid="picture-engagement" key={`${open.engagement.source}:${open.engagement.postId}`}>
                {open.engagement.photoId && <PhotoHeart source={open.engagement.source} postId={open.engagement.postId} photoId={open.engagement.photoId} />}
                <SocialEngagement source={open.engagement.source} postId={open.engagement.postId} allowComments={open.engagement.allowComments} defaultOpen />
              </div>
            : <p className="text-xs text-muted-foreground">{tx('Reactions and comments appear here once this picture is in Community.')}</p>}
        </div>
      </DialogContent>}
    </Dialog>

    <AlertDialog open={!!asking} onOpenChange={(v) => { if (!v && !busy) setAsking(null); }}>
      {asking && <AlertDialogContent data-testid="photo-confirm" className="personal-profile-theme z-[330]">
        <AlertDialogHeader>
          <AlertDialogTitle>{tx(asking.action.confirm?.title ?? '')}</AlertDialogTitle>
          <AlertDialogDescription>{tx(asking.action.confirm?.text ?? '')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className="min-h-11">{tx('Keep')}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} className={`min-h-11 ${asking.action.confirm?.destructive ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}`} onClick={(e) => { e.preventDefault(); void perform(asking.action); }}>{busy ? tx('Working…') : tx(asking.action.confirm?.action ?? '')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>}
    </AlertDialog>
  </section>;
}

/** A square thumbnail or the whole picture, from an address the caller is already allowed to show. */
export function GalleryImage({ src, alt, mode, onError }: { src: string; alt: string; mode: 'thumb' | 'full'; onError?: () => void }) {
  return <StorageImage src={src} alt={alt} loading={mode === 'thumb' ? 'lazy' : undefined} onError={onError} fullSize={mode === 'full'} className={mode === 'thumb' ? 'h-full w-full object-cover' : 'pb-photo-full'} />;
}
