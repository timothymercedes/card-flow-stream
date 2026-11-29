import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Move, RotateCcw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DEFAULT_CROP, cropRectangle, dragCrop, type Crop } from '@/lib/designStudio';
import { validateProfileImage } from '@/lib/profileImageValidation';

export function ImageCropEditor({ label, src, crop, ratio, onChange, onSource, onRemove }: {
  label: string; src: string | null; crop: Crop; ratio: number; onChange: (crop: Crop) => void;
  onSource: (url: string) => void; onRemove?: () => void;
}) {
  const [dimensions, setDimensions] = useState({ width: 1, height: 1 });
  const [error, setError] = useState('');
  const ownedUrls = useRef<string[]>([]);
  const drag = useRef<{ crop: Crop; x: number; y: number } | null>(null);
  useEffect(() => () => ownedUrls.current.forEach(url => URL.revokeObjectURL(url)), []);
  const box = cropRectangle(dimensions.width, dimensions.height, ratio, crop);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try { await validateProfileImage(file); const url = URL.createObjectURL(file); ownedUrls.current.push(url); onSource(url); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Invalid image.'); }
  };
  const imageStyle: CSSProperties = { width: `${dimensions.width / box.width * 100}%`, height: `${dimensions.height / box.height * 100}%`, left: `${-box.x / box.width * 100}%`, top: `${-box.y / box.height * 100}%`, maxWidth: 'none' };
  return <fieldset className="min-w-0 space-y-3 border-t border-border pt-4">
    <legend className="px-1 text-sm font-semibold">{label}</legend>
    <div className="studio-crop" style={{ aspectRatio: ratio }} aria-label={`${label} crop area`} role="img"
      onPointerDown={e => { if (!src) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { crop, x: e.clientX, y: e.clientY }; }}
      onPointerMove={e => { const d = drag.current; if (!d) return; const rect = e.currentTarget.getBoundingClientRect(); onChange(dragCrop(d.crop, e.clientX - d.x, e.clientY - d.y, rect.width, rect.height)); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {src ? <img src={src} alt={`${label} crop preview`} draggable={false} className="studio-crop-image" style={imageStyle} onLoad={e => setDimensions({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => setError('Image unavailable. Upload an image to edit.')} /> : <span className="text-sm text-muted-foreground">No image selected</span>}
      {src && <Move className="studio-focal-mark" aria-hidden="true" />}
    </div>
    <div className="grid grid-cols-3 gap-3">
      {(['zoom', 'x', 'y'] as const).map(axis => <label key={axis} className="min-w-0 text-xs font-medium">{axis === 'zoom' ? 'Zoom' : axis === 'x' ? 'Horizontal' : 'Vertical'}<input type="range" aria-label={`${label} ${axis}`} min={axis === 'zoom' ? 1 : 0} max={axis === 'zoom' ? 4 : 100} step={axis === 'zoom' ? .05 : 1} value={crop[axis]} disabled={!src} onChange={e => onChange({ ...crop, [axis]: Number(e.target.value) })} className="mt-2 block w-full accent-primary" /><output className="block text-muted-foreground">{axis === 'zoom' ? crop.zoom.toFixed(2) + '×' : Math.round(crop[axis]) + '%'}</output></label>)}
    </div>
    <div className="flex flex-wrap gap-2"><label className="studio-upload"><Upload className="size-4" />Upload<Input type="file" className="sr-only" aria-label={`Upload ${label}`} accept="image/jpeg,image/png,image/webp" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label><label className="studio-upload"><Upload className="size-4" />Camera<Input type="file" capture="environment" className="sr-only" aria-label={`Camera ${label}`} accept="image/jpeg,image/png,image/webp" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label><Button variant="outline" size="sm" disabled={!src} aria-label={`Reset ${label} crop`} onClick={() => onChange({ ...DEFAULT_CROP })}><RotateCcw />Reset crop</Button>{onRemove && <Button variant="ghost" size="sm" disabled={!src} onClick={onRemove}>Remove {label}</Button>}</div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </fieldset>;
}