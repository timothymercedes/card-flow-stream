import { StorageImage } from '@/components/StorageMedia';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Move, RotateCcw, Upload, Minus, Plus, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DEFAULT_CROP, cropRectangle, dragCrop, type Crop } from '@/lib/designStudio';
import { prepareProfileImage } from '@/lib/profileImagePrepare';

export function ImageCropEditor({ label, src, crop, ratio, onChange, onSource, onRemove, circularMask = false, disabled = false, disabledReason = '' }: {
  label: string; src: string | null; crop: Crop; ratio: number; onChange: (crop: Crop) => void;
  onSource: (url: string) => void; onRemove?: () => void;
  circularMask?: boolean; disabled?: boolean; disabledReason?: string;
}) {
  const [dimensions, setDimensions] = useState({ width: 1, height: 1 });
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const ownedUrls = useRef<string[]>([]);
  const drag = useRef<{ crop: Crop; x: number; y: number } | null>(null);
  useEffect(() => () => ownedUrls.current.forEach(url => URL.revokeObjectURL(url)), []);
  const box = cropRectangle(dimensions.width, dimensions.height, ratio, crop);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setProcessing(true);
    try { const ready = await prepareProfileImage(file); const url = URL.createObjectURL(ready); ownedUrls.current.push(url); onSource(url); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'This picture cannot be used. Choose another one.'); }
    finally { setProcessing(false); }
  };
  const imageStyle: CSSProperties = { width: `${dimensions.width / box.width * 100}%`, height: `${dimensions.height / box.height * 100}%`, left: `${-box.x / box.width * 100}%`, top: `${-box.y / box.height * 100}%`, maxWidth: 'none' };
  return <fieldset className="min-w-0 space-y-3 border-t border-border pt-4" disabled={disabled}>
    <legend className="px-1 text-sm font-semibold">{label}</legend>
    {disabled && <p className="studio-disabled-note" role="status">{disabledReason || 'Setup is required before this image can be changed.'}</p>}
    <div className="flex flex-wrap gap-2"><label className="studio-upload"><Upload className="size-4" />Upload<Input type="file" className="sr-only" aria-label={`Upload ${label}`} accept="image/jpeg,image/png,image/webp" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label><label className="studio-upload"><Upload className="size-4" />Camera<Input type="file" capture="environment" className="sr-only" aria-label={`Camera ${label}`} accept="image/jpeg,image/png,image/webp" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>{processing && <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Preparing picture…</span>}</div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className={`studio-crop ${circularMask ? 'studio-crop--circle' : ''}`} style={{ aspectRatio: ratio }} aria-label={`${label} crop area`} role="img" tabIndex={0}
      onKeyDown={e => { if (disabled || !src) return; const axis = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 'x' : e.key === 'ArrowUp' || e.key === 'ArrowDown' ? 'y' : null; if (!axis) return; e.preventDefault(); const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1; onChange({ ...crop, [axis]: Math.min(100, Math.max(0, crop[axis] + step * (e.shiftKey ? 10 : 1))) }); }}
      onPointerDown={e => { if (disabled || !src) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { crop, x: e.clientX, y: e.clientY }; }}
      onPointerMove={e => { const d = drag.current; if (!d) return; const rect = e.currentTarget.getBoundingClientRect(); onChange(dragCrop(d.crop, e.clientX - d.x, e.clientY - d.y, rect.width, rect.height)); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {src && failedSource !== src ? <StorageImage fullSize src={src} alt={`${label} crop preview`} draggable={false} className="studio-crop-image" style={imageStyle} onLoad={e => setDimensions({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => { setFailedSource(src); setError('Image unavailable. Upload an image to edit.'); }} /> : <span className="text-sm text-muted-foreground">{src ? 'Picture unavailable — upload a new one' : 'No picture yet — tap Upload or Camera'}</span>}
      {circularMask && src && <span className="studio-circular-mask" aria-hidden="true" />}
      {src && <Move className="studio-focal-mark" aria-hidden="true" />}
    </div>
    <div className="flex items-center gap-2"><Button size="icon" variant="outline" aria-label={`Zoom out ${label}`} disabled={disabled || !src || crop.zoom <= 1} onClick={() => onChange({ ...crop, zoom: Math.max(1, crop.zoom - .1) })}><Minus /></Button><Button size="icon" variant="outline" aria-label={`Zoom in ${label}`} disabled={disabled || !src || crop.zoom >= 4} onClick={() => onChange({ ...crop, zoom: Math.min(4, crop.zoom + .1) })}><Plus /></Button></div>
    <div className="grid grid-cols-3 gap-3">
      {(['zoom', 'x', 'y'] as const).map(axis => <label key={axis} className="min-w-0 text-xs font-medium">{axis === 'zoom' ? 'Zoom' : axis === 'x' ? 'Horizontal' : 'Vertical'}<input type="range" aria-label={`${label} ${axis}`} min={axis === 'zoom' ? 1 : 0} max={axis === 'zoom' ? 4 : 100} step={axis === 'zoom' ? .05 : 1} value={crop[axis]} disabled={disabled || !src} onChange={e => onChange({ ...crop, [axis]: Number(e.target.value) })} className="mt-2 block w-full accent-primary" /><output className="block text-muted-foreground">{axis === 'zoom' ? crop.zoom.toFixed(2) + '×' : Math.round(crop[axis]) + '%'}</output></label>)}
    </div>
    <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={disabled || !src} aria-label={`Reset ${label} crop`} onClick={() => onChange({ ...DEFAULT_CROP })}><RotateCcw />Reset crop</Button>{onRemove && <Button variant="ghost" size="sm" disabled={disabled || !src} onClick={onRemove}>Remove {label}</Button>}</div>
  </fieldset>;
}