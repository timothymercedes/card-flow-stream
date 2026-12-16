import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Monitor, Move, RotateCcw, Smartphone, Tablet, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { managedStorageUpload } from '@/lib/uploadTasks';
import { croppedImageFile, DEFAULT_CROP, dragCrop, type Crop } from '@/lib/designStudio';
import { brandingImageExtension } from '@/lib/storefrontPresentation';
import { WALLPAPER_ATTACHMENTS, WALLPAPER_FITS, WALLPAPER_GALLERY, wallpaperGalleryUrl, type PageWallpaper, type WallpaperGalleryId } from '@/lib/pageWallpaper';
import { WallpaperBackdrop } from './WallpaperBackdrop';

const defaultDesign = (source: PageWallpaper['source'], accent = '#d4af37'): PageWallpaper => ({ enabled: true, source, zoom: 100, x: 50, y: 50, brightness: 100, dimming: 38, opacity: 100, blur: 0, cardOpacity: 82, fit: 'cover', attachment: 'scroll', accent });

function Range({ label, value, min, max, unit = '%', onChange }: { label: string; value: number; min: number; max: number; unit?: string; onChange: (value: number) => void }) {
  return <label className="block text-xs font-medium text-muted-foreground"><span className="flex justify-between gap-3"><span>{label}</span><output className="text-foreground">{value}{unit}</output></span><input type="range" min={min} max={max} value={value} onChange={event => onChange(Number(event.target.value))} className="mt-2 min-h-6 w-full accent-primary" /></label>;
}

/** Shared store/personal wallpaper controls. Values are normalized again on the server before saving. */
export function WallpaperControls({ value, onChange, userId, bucket, scope, onBusyChange, draft }: { value: PageWallpaper | null; onChange: (design: PageWallpaper | null) => void; userId: string; bucket: 'listing-images' | 'personal-profile-media'; scope: 'personal' | 'store'; onBusyChange?: (busy: boolean) => void; /** Read the uploaded picture from the saved draft instead of the published design. */ draft?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop>({ ...DEFAULT_CROP });
  const [busy, setBusy] = useState(false);
  const [uploadComplete, setUploadComplete] = useState(false);
  // The picture just uploaded from this device, so the preview shows it immediately (before saving or publishing).
  const [local, setLocal] = useState<{ url: string; src: string } | null>(null);
  useEffect(() => () => { if (local) URL.revokeObjectURL(local.src); }, [local]);
  const [error, setError] = useState('');
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const drag = useRef<{ x: number; y: number; start: Crop } | null>(null);
  useEffect(() => () => { if (source?.startsWith('blob:')) URL.revokeObjectURL(source); }, [source]);
  const design = value ?? defaultDesign({ kind: 'gallery', id: 'black-marble-gold' });
  const patch = (next: Partial<PageWallpaper>) => onChange({ ...design, ...next, enabled: true });
  const choose = (file: File | undefined) => {
    if (!file) return;
    try { brandingImageExtension(file); if (source?.startsWith('blob:')) URL.revokeObjectURL(source); setCrop({ ...DEFAULT_CROP }); setSource(URL.createObjectURL(file)); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Choose a JPG, PNG or WebP image.'); }
  };
  const upload = async () => {
    if (!source) return;
    setBusy(true); onBusyChange?.(true); setUploadComplete(false); setError('');
    try {
      const image = await croppedImageFile(source, crop, 16 / 9, 'wallpaper', 1920);
      const path = `${userId}/wallpaper-${crypto.randomUUID()}.jpg`;
      const uploaded = await managedStorageUpload(bucket, path, image, { contentType: 'image/jpeg', cacheControl: '0', label: 'Page wallpaper' });
      if (uploaded.error) throw new Error(uploaded.error.message);
      const url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
      setLocal({ url, src: URL.createObjectURL(image) });
      onChange({ ...design, enabled: true, source: { kind: 'upload', url } });
      setSource(null); setUploadComplete(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The wallpaper could not be uploaded. Please try again.'); }
    finally { setBusy(false); onBusyChange?.(false); }
  };
  const deviceWidth = device === 'desktop' ? '100%' : device === 'tablet' ? '72%' : '42%';
  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-primary">Full-page photographic wallpaper</h3><p className="mt-1 text-xs text-muted-foreground">Independent of the avatar/logo and cover/banner. Basic customization is free.</p></div>{value && <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}><Trash2 />Remove</Button>}</div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Built-in wallpaper gallery">
      {WALLPAPER_GALLERY.map(item => <button key={item.id} type="button" aria-pressed={value?.source.kind === 'gallery' && value.source.id === item.id} onClick={() => onChange(defaultDesign({ kind: 'gallery', id: item.id as WallpaperGalleryId }, design.accent))} className={`group overflow-hidden rounded-xl border text-left transition ${value?.source.kind === 'gallery' && value.source.id === item.id ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/60'}`}>
        <img src={wallpaperGalleryUrl(item.id)} alt="" loading="lazy" className="aspect-video w-full object-cover transition group-hover:scale-[1.02]" />
        <span className="block px-2 py-1.5 text-xs font-semibold">{item.label}</span>
      </button>)}
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Upload wallpaper photo" onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
    {source ? <div className="space-y-3 rounded-xl border border-primary/40 bg-card p-3">
      <div className="relative mx-auto aspect-video w-full touch-none cursor-grab overflow-hidden rounded-lg bg-muted active:cursor-grabbing" onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, start: crop }; }} onPointerMove={event => { const current = drag.current; if (!current) return; const box = event.currentTarget.getBoundingClientRect(); setCrop(dragCrop(current.start, (event.clientX - current.x) / crop.zoom, (event.clientY - current.y) / crop.zoom, box.width, box.height)); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <img src={source} alt="Wallpaper crop preview" draggable={false} className="pointer-events-none size-full select-none object-cover" style={{ objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom})`, transformOrigin: `${crop.x}% ${crop.y}%` }} />
      </div>
      <p className="flex items-center gap-1 text-xs text-muted-foreground"><Move className="size-3.5" />Drag to reposition. The photo is compressed before upload.</p>
      <Range label="Crop zoom" min={100} max={400} value={Math.round(crop.zoom * 100)} onChange={zoom => setCrop({ ...crop, zoom: zoom / 100 })} />
      <div className="grid grid-cols-2 gap-3"><Range label="Horizontal crop" min={0} max={100} value={crop.x} onChange={x => setCrop({ ...crop, x })} /><Range label="Vertical crop" min={0} max={100} value={crop.y} onChange={y => setCrop({ ...crop, y })} /></div>
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={upload}><Upload />{busy ? 'Uploading…' : 'Use this photo'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setSource(null)}>Cancel</Button></div>
    </div> : <Button type="button" variant="outline" onClick={() => input.current?.click()}><ImagePlus />Upload your own photo</Button>}
    {uploadComplete && <p role="status" className="text-xs text-emerald-400">Photo uploaded and shown in the preview. Choose Publish Changes to put it on your page.</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {value && <>
      <div className="grid gap-3 sm:grid-cols-2"><Range label="Wallpaper zoom" min={100} max={250} value={design.zoom} onChange={zoom => patch({ zoom })} /><Range label="Horizontal position" min={0} max={100} value={design.x} onChange={x => patch({ x })} /><Range label="Vertical position" min={0} max={100} value={design.y} onChange={y => patch({ y })} /><Range label="Photo brightness" min={30} max={140} value={design.brightness} onChange={brightness => patch({ brightness })} /><Range label="Dimming" min={0} max={85} value={design.dimming} onChange={dimming => patch({ dimming })} /><Range label="Photo opacity" min={20} max={100} value={design.opacity} onChange={opacity => patch({ opacity })} /><Range label="Blur" min={0} max={16} value={design.blur} unit="px" onChange={blur => patch({ blur })} /><Range label="Card opacity" min={35} max={100} value={design.cardOpacity} onChange={cardOpacity => patch({ cardOpacity })} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted-foreground">Image fit<select className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-foreground" value={design.fit} onChange={event => patch({ fit: event.target.value as PageWallpaper['fit'] })}>{WALLPAPER_FITS.map(fit => <option key={fit} value={fit}>{fit === 'cover' ? 'Fit / cover' : fit === 'contain' ? 'Fit entire photo' : 'Repeating pattern'}</option>)}</select></label>
        <label className="text-xs font-medium text-muted-foreground">Page behavior<select className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-foreground" value={design.attachment} onChange={event => patch({ attachment: event.target.value as PageWallpaper['attachment'] })}>{WALLPAPER_ATTACHMENTS.map(option => <option key={option} value={option}>{option === 'fixed' ? 'Fixed while scrolling' : 'Scrolls with page'}</option>)}</select></label>
        <label className="text-xs font-medium text-muted-foreground">Accessible accent<input type="color" aria-label="Wallpaper accent color" value={design.accent} onChange={event => patch({ accent: event.target.value })} className="mt-1 block h-11 w-full cursor-pointer rounded-lg border border-border bg-background p-1" /></label>
        <div className="flex items-end"><Button type="button" variant="outline" className="w-full" onClick={() => onChange(defaultDesign(design.source, design.accent))}><RotateCcw />Reset adjustments</Button></div>
      </div>
      <div className="rounded-xl border border-border bg-card/50 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">Responsive preview</p><div className="flex gap-1" role="group" aria-label="Wallpaper preview size">{([{ id: 'desktop', icon: Monitor }, { id: 'tablet', icon: Tablet }, { id: 'mobile', icon: Smartphone }] as const).map(item => <Button key={item.id} type="button" size="icon" variant={device === item.id ? 'default' : 'ghost'} aria-label={`${item.id} wallpaper preview`} aria-pressed={device === item.id} onClick={() => setDevice(item.id)}><item.icon /></Button>)}</div></div>
        <div className="relative mx-auto h-56 overflow-hidden rounded-lg border border-border bg-background transition-[width]" style={{ width: deviceWidth, maxWidth: '100%' }}><WallpaperBackdrop design={design} ownerId={userId} scope={scope} draft={draft ?? scope === 'store'} localSrc={design.source.kind === 'upload' && local?.url === design.source.url ? local.src : null} /><div className="wallpaper-demo-panels relative z-[1] flex h-full flex-col justify-end gap-2 p-3"><div className="rounded-lg bg-card p-3 text-xs font-bold text-card-foreground">Name, bio and statistics</div><div className="rounded-lg bg-card p-3 text-xs text-card-foreground">Tabs, posts and products stay readable</div></div></div>
      </div>
    </>}
  </div>;
}
