import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Monitor, Smartphone, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { ImageCropEditor } from './ImageCropEditor';
import { DEFAULT_CROP, cropRectangle, type Crop } from '@/lib/designStudio';
import { validateProfileImage } from '@/lib/profileImageValidation';
import { removePersonalMedia } from '@/lib/personalProfileCandidate.functions';
import { savePersonalLook } from '@/lib/personalCustomization.functions';
import { toast } from 'sonner';
import { queueCoverPhoto, queueFeedPhoto, queueProfilePicture } from '@/lib/uploadTasks';
import { feedPhotoPath } from '@/lib/feedPhoto';
import { syncProfilePictureAlbum } from '@/lib/memberPhotoAlbum.functions';

type Media = { id: string; slot: string; object_path: string };
type Layout = 'classic' | 'centered' | 'compact';
const OVERLAYS = { none: 0, soft: 0.25, strong: 0.5 } as const;
type Overlay = keyof typeof OVERLAYS;
const COVER_RATIO = 2.8;
const COVER_SLOTS = ['cover0', 'cover1', 'cover2'] as const;
type CoverTarget = 'single' | (typeof COVER_SLOTS)[number];

/** Draws exactly what the editor shows: the cropped area, plus the readability shade for covers. */
async function renderCrop(src: string, crop: Crop, ratio: number, width: number, shade: number) {
  const image = new Image(); image.crossOrigin = 'anonymous'; image.src = src;
  await image.decode().catch(() => { throw new Error('This picture cannot be re-framed here. Upload a new one to change it.'); });
  const box = cropRectangle(image.naturalWidth, image.naturalHeight, ratio, crop);
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = Math.round(width / ratio);
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Image editing is unavailable in this browser.');
  ctx.drawImage(image, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  if (shade > 0) {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, `rgba(0,0,0,${shade * 0.35})`); g.addColorStop(1, `rgba(0,0,0,${shade})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}
const toFile = (canvas: HTMLCanvasElement, name: string) => new Promise<File>((resolve, reject) =>
  canvas.toBlob(b => b ? resolve(new File([b], `${name}.jpg`, { type: 'image/jpeg' })) : reject(new Error('Image export failed.')), 'image/jpeg', 0.9));

/**
 * One editor per image. `mode` decides everything it reads and writes, so the profile
 * picture and the cover can never replace, change or open each other.
 */
export function PersonalImageEditor({ mode, ownerId, media, avatarUrl, layout, coverPosition, refresh, close }: {
  mode: 'avatar' | 'cover'; ownerId: string; media: Media[]; avatarUrl: string | null;
  layout: Layout; coverPosition: number; refresh: () => Promise<unknown>; close: () => void;
}) {
  const remove = useServerFn(removePersonalMedia), saveLook = useServerFn(savePersonalLook);
  const existingCovers = COVER_SLOTS.filter(s => media.some(m => m.slot === s));
  const [target, setTarget] = useState<CoverTarget>(existingCovers.length > 1 ? 'cover0' : 'single');
  const slot = mode === 'avatar' ? 'avatar' : target === 'single' ? 'cover0' : target;
  const ratio = mode === 'avatar' ? 1 : COVER_RATIO;
  const [src, setSrc] = useState<string | null>(null);
  const [picked, setPicked] = useState(false);
  const [crop, setCrop] = useState<Crop>({ ...DEFAULT_CROP });
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [look, setLook] = useState<Layout>(layout);
  const [focal, setFocal] = useState(coverPosition);
  const [shareToFeed, setShareToFeed] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const saving = useRef(false);

  // Load the image currently saved for this slot only.
  useEffect(() => {
    let cancelled = false; let url: string | null = null;
    setSrc(null); setPicked(false); setCrop({ ...DEFAULT_CROP }); setError('');
    void (async () => {
      const row = media.find(m => m.slot === slot);
      if (row) {
        const { data } = await supabase.storage.from('personal-profile-media').download(row.object_path);
        if (cancelled || !data) return;
        url = URL.createObjectURL(data); setSrc(url);
      } else if (mode === 'avatar' && avatarUrl) setSrc(avatarUrl);
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, ownerId]);

  // Live preview of the exact result.
  useEffect(() => {
    if (!src) { setPreview(null); return; }
    let cancelled = false;
    const t = window.setTimeout(() => { void renderCrop(src, crop, ratio, mode === 'avatar' ? 320 : 840, mode === 'cover' ? OVERLAYS[overlay] : 0)
      .then(c => { if (!cancelled) setPreview(c.toDataURL('image/jpeg', 0.8)); }).catch(() => { if (!cancelled) setPreview(null); }); }, 120);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [src, crop, overlay, ratio, mode]);

  const hasSaved = mode === 'avatar' ? !!avatarUrl || media.some(m => m.slot === 'avatar') : existingCovers.length > 0;
  const imageChanged = picked || crop.x !== DEFAULT_CROP.x || crop.y !== DEFAULT_CROP.y || crop.zoom !== DEFAULT_CROP.zoom || (mode === 'cover' && overlay !== 'none');
  const lookChanged = mode === 'cover' && (look !== layout || focal !== coverPosition);
  const nothingToSave = !imageChanged && !lookChanged;

  async function save() {
    if (saving.current) return; saving.current = true; setError('');
    try {
      if (imageChanged) {
        if (!src) throw new Error('Choose a picture first.');
        setBusy('Preparing picture…');
        const file = await toFile(await renderCrop(src, crop, ratio, mode === 'avatar' ? 800 : 1680, mode === 'cover' ? OVERLAYS[overlay] : 0), mode);
        await validateProfileImage(file);
        // The upload continues in the background: the editor closes and the member can keep browsing.
        // The profile refreshes itself when the upload manager reports the picture stored and saved.
        const replaces = (slots: readonly string[]) => media.filter(m => slots.includes(m.slot)).map(m => m.id);
        if (mode === 'avatar') queueProfilePicture({ userId: ownerId, image: file, replaceIds: replaces(['avatar']) });
        else queueCoverPhoto({ userId: ownerId, image: file, slot, replaceIds: replaces(target === 'single' ? COVER_SLOTS : [slot]), look: lookChanged ? { profile_layout: look, profile_cover_position: focal } : null });
        // The member's own choice, off unless ticked: the same picture also goes to the Community Feed as an ordinary
        // public Feed post, which is checked and shown under the Feed's own rules (never wider than a Feed post).
        if (shareToFeed) queueFeedPhoto({ userId: ownerId, photo: file, path: feedPhotoPath(ownerId, crypto.randomUUID(), 'jpg'), caption: mode === 'avatar' ? 'Updated my profile picture' : 'Updated my cover photo', allowComments: true });
        toast.message(`Your ${mode === 'avatar' ? 'profile picture' : 'cover photo'} is uploading. You can keep browsing — we'll tell you when it's saved.`);
        close();
        return;
      }
      if (lookChanged) { setBusy('Saving…'); await saveLook({ data: { profile_layout: look, profile_cover_position: focal } }); }
      await refresh();
      if (mode === 'avatar') window.dispatchEvent(new Event('pb:profile-changed'));
      close();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Your edits are still here — try again.'); }
    finally { saving.current = false; setBusy(null); }
  }

  async function removeSaved() {
    if (saving.current) return; saving.current = true; setError(''); setBusy('Removing…');
    try {
      const slots: string[] = mode === 'avatar' ? ['avatar'] : target === 'single' ? [...COVER_SLOTS] : [slot];
      for (const m of media.filter(m => slots.includes(m.slot))) await remove({ data: { id: m.id } });
      if (mode === 'avatar') {
        const cleared = await supabase.from('profiles').update({ avatar_url: null }).eq('id', ownerId).select('id').single();
        if (cleared.error) throw new Error('Your picture could not be removed. Try again.');
        // A removed picture is no longer the one in use; it goes private in the member's Photos until they show or delete it.
        await syncProfilePictureAlbum().catch(() => {});
        window.dispatchEvent(new Event('pb:profile-changed'));
      }
      await refresh(); close();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not remove.'); }
    finally { saving.current = false; setBusy(null); setConfirmRemove(false); }
  }

  const label = mode === 'avatar' ? 'Profile picture' : 'Cover photo';
  return <div className="min-w-0 space-y-4" data-image-editor={mode}>
    {mode === 'cover' && <label className="block text-sm font-semibold">Cover layout
      <select aria-label="Cover layout" value={target} disabled={!!busy} onChange={e => setTarget(e.target.value as CoverTarget)} className="mt-1 block w-full rounded-md border border-border bg-background p-2 text-sm font-normal">
        <option value="single">One full-width cover</option><option value="cover0">Collage — large panel</option><option value="cover1">Collage — top right panel</option><option value="cover2">Collage — bottom right panel</option>
      </select></label>}
    <ImageCropEditor label={label} circularMask={mode === 'avatar'} src={src} crop={crop} ratio={ratio} onChange={setCrop} onSource={url => { setSrc(url); setPicked(true); setCrop({ ...DEFAULT_CROP }); }} />
    {mode === 'cover' && <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm font-semibold">Cover height
        <select aria-label="Cover height" value={look} disabled={!!busy} onChange={e => setLook(e.target.value as Layout)} className="mt-1 block w-full rounded-md border border-border bg-background p-2 text-sm font-normal"><option value="classic">Standard</option><option value="centered">Tall, centered name</option><option value="compact">Short</option></select></label>
      <label className="text-sm font-semibold">Readability shade
        <select aria-label="Readability shade" value={overlay} disabled={!!busy || !src} onChange={e => setOverlay(e.target.value as Overlay)} className="mt-1 block w-full rounded-md border border-border bg-background p-2 text-sm font-normal"><option value="none">None</option><option value="soft">Soft</option><option value="strong">Strong</option></select></label>
      <label className="text-sm font-semibold">Focal position on small screens
        <input type="range" aria-label="Cover focal position" min={0} max={100} value={focal} disabled={!!busy} onChange={e => setFocal(Number(e.target.value))} className="mt-3 block w-full accent-primary" /><output className="text-xs font-normal text-muted-foreground">{focal}%</output></label>
    </div>}
    <div aria-label={`${label} preview`} className="space-y-2">
      <p className="text-sm font-semibold">Preview</p>
      {mode === 'avatar'
        ? <div className="flex items-center gap-4">{[96, 56, 32].map(size => <span key={size} className="block shrink-0 overflow-hidden rounded-full bg-muted" style={{ width: size, height: size }}>{preview && <StorageImage src={preview} alt={size === 96 ? 'Profile picture preview' : ''} className="h-full w-full object-cover" />}</span>)}<span className="text-xs text-muted-foreground">How it looks on your profile, posts and comments.</span></div>
        : <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <figure className="min-w-0"><div className="overflow-hidden rounded-md bg-muted" style={{ aspectRatio: look === 'compact' ? 6.5 : look === 'centered' ? 3.7 : 4.5 }}>{preview && <StorageImage src={preview} alt="Desktop cover preview" className="h-full w-full object-cover" style={{ objectPosition: `50% ${focal}%` }} />}</div><figcaption className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Monitor className="size-3.5" />Desktop</figcaption></figure>
            <figure className="min-w-0"><div className="overflow-hidden rounded-md bg-muted" style={{ aspectRatio: look === 'compact' ? 2.4 : look === 'centered' ? 1.57 : 1.8 }}>{preview && <StorageImage src={preview} alt="Phone cover preview" className="h-full w-full object-cover" style={{ objectPosition: `50% ${focal}%` }} />}</div><figcaption className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Smartphone className="size-3.5" />Phone</figcaption></figure>
          </div>}
    </div>
    {imageChanged && !confirmRemove && <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
      <input type="checkbox" data-testid="share-to-feed" checked={shareToFeed} disabled={!!busy} onChange={e => setShareToFeed(e.target.checked)} className="mt-0.5" />
      <span><span className="font-semibold">Also share this to the Community Feed</span><span className="block text-xs text-muted-foreground">Optional. Posts the new {label.toLowerCase()} as a public Feed post that anyone can see. Leave it off to change your {label.toLowerCase()} quietly.</span></span>
    </label>}
    {error && confirmRemove && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {confirmRemove
      ? <div role="alertdialog" aria-label={`Remove ${label.toLowerCase()}`} className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-3 text-sm"><span className="min-w-0 flex-1">Remove your {label.toLowerCase()}? This can't be undone.</span><Button variant="outline" disabled={!!busy} onClick={() => setConfirmRemove(false)}>Keep it</Button><Button variant="destructive" disabled={!!busy} onClick={() => void removeSaved()}>Remove</Button></div>
      : <div className="personal-dialog-footer">
          {error && <p role="alert" className="text-destructive">{error}</p>}
          {!error && !busy && nothingToSave && <p id={`save-hint-${mode}`} role="status" className="text-muted-foreground">{src ? `To save, upload a new ${label.toLowerCase()} or move and zoom this one.` : `Tap Upload or Camera above to choose your ${label.toLowerCase()}.`}</p>}
          <Button type="button" variant="outline" disabled={!!busy} onClick={close}>Cancel</Button>
          <Button type="button" disabled={!!busy || nothingToSave} aria-describedby={nothingToSave ? `save-hint-${mode}` : undefined} onClick={() => void save()}>{busy ? <><Loader2 className="animate-spin" />{busy}</> : `Save ${label.toLowerCase()}`}</Button>
        </div>}
    {!confirmRemove && hasSaved && <Button type="button" variant="ghost" className="w-full text-destructive" disabled={!!busy} onClick={() => setConfirmRemove(true)}><Trash2 />Remove {label.toLowerCase()}</Button>}
  </div>;
}
