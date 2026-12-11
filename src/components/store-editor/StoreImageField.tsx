import { useEffect, useRef, useState } from "react";
import { ImagePlus, Move, RotateCcw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { managedStorageUpload } from "@/lib/uploadTasks";
import { croppedImageFile, dragCrop, DEFAULT_CROP, type Crop } from "@/lib/designStudio";
import { STORE_BANNER_BUCKET, brandingImageExtension } from "@/lib/storefrontPresentation";
import { tx } from "@/lib/phase2Text";

/**
 * Upload, replace, crop, zoom, reposition, preview, remove and restore for one store image. The image is stored
 * in the owner's own folder; the new address is only kept in the design, so nothing is public until it is published.
 */
export function StoreImageField({ label, hint, value, original, ratio, name, width, userId, round = "8px", onChange }: {
  label: string; hint?: string; value: string | null; original: string | null; ratio: number; name: string; width: number; userId: string; round?: string; onChange: (url: string | null) => void;
}) {
  const [source, setSource] = useState<string | null>(null);
  const [crop, setCrop] = useState<Crop>({ ...DEFAULT_CROP });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; start: Crop } | null>(null);
  useEffect(() => () => { if (source?.startsWith("blob:")) URL.revokeObjectURL(source); }, [source]);

  const open = (src: string) => { setError(""); setCrop({ ...DEFAULT_CROP }); setSource(src); };
  const pick = (f: File | undefined) => {
    if (!f) return;
    try { brandingImageExtension(f); open(URL.createObjectURL(f)); } catch (e) { setError(e instanceof Error ? e.message : tx("Choose a JPG, PNG or WebP image.")); }
  };
  const apply = async () => {
    if (!source) return;
    setBusy(true); setError("");
    try {
      const out = await croppedImageFile(source, crop, ratio, name, width);
      const path = `${userId}/${name}-${crypto.randomUUID()}.jpg`;
      const { error: failed } = await managedStorageUpload(STORE_BANNER_BUCKET, path, out, { contentType: "image/jpeg", label: tx("Storefront picture") });
      if (failed) throw new Error(failed.message);
      onChange(supabase.storage.from(STORE_BANNER_BUCKET).getPublicUrl(path).data.publicUrl); setSource(null);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : tx("The image could not be saved. Please try again.")); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">{label}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`${label}: ${tx("choose a file")}`} onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      {source ? (
        <div className="space-y-3 rounded-lg border border-primary/40 bg-card p-3">
          <div className="relative w-full touch-none cursor-grab overflow-hidden bg-muted active:cursor-grabbing" style={{ aspectRatio: String(ratio), borderRadius: round, maxHeight: 260, marginInline: "auto", maxWidth: ratio <= 1 ? 220 : undefined }}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, start: crop }; }}
            onPointerMove={e => { const d = drag.current; if (!d) return; const box = e.currentTarget.getBoundingClientRect(); setCrop(dragCrop(d.start, (e.clientX - d.x) / crop.zoom, (e.clientY - d.y) / crop.zoom, box.width, box.height)); }}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <img src={source} alt={tx("Crop preview")} draggable={false} className="pointer-events-none h-full w-full select-none object-cover" style={{ objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom})`, transformOrigin: `${crop.x}% ${crop.y}%` }} />
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground"><Move className="size-3.5" />{tx("Drag the picture to reposition it.")}</p>
          <label className="block text-xs font-medium">{tx("Zoom")}<input type="range" min={1} max={4} step={0.05} value={crop.zoom} onChange={e => setCrop({ ...crop, zoom: Number(e.target.value) })} className="mt-1 w-full accent-[var(--primary)]" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium">{tx("Left to right")}<input type="range" min={0} max={100} value={crop.x} onChange={e => setCrop({ ...crop, x: Number(e.target.value) })} className="mt-1 w-full accent-[var(--primary)]" /></label>
            <label className="block text-xs font-medium">{tx("Top to bottom")}<input type="range" min={0} max={100} value={crop.y} onChange={e => setCrop({ ...crop, y: Number(e.target.value) })} className="mt-1 w-full accent-[var(--primary)]" /></label>
          </div>
          <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={apply}>{busy ? tx("Saving…") : tx("Use this picture")}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setSource(null)}>{tx("Cancel")}</Button></div>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
          <div className="flex shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground" style={{ aspectRatio: String(ratio), height: 64, borderRadius: round }}>
            {value ? <img src={value} alt={label} className="h-full w-full object-cover" /> : <ImagePlus className="size-5" />}
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => file.current?.click()}><Upload />{value ? tx("Replace") : tx("Upload")}</Button>
            {value && <Button size="sm" variant="outline" onClick={() => open(value)}><Move />{tx("Crop")}</Button>}
            {value && <Button size="sm" variant="ghost" onClick={() => onChange(null)}><Trash2 />{tx("Remove")}</Button>}
            {value !== original && <Button size="sm" variant="ghost" onClick={() => onChange(original)}><RotateCcw />{tx("Restore")}</Button>}
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
