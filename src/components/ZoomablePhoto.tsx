import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus, RotateCcw, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { StorageImage } from "@/components/StorageMedia";
import { clampPhotoView, DOUBLE_TAP_ZOOM, MAX_PHOTO_ZOOM, PHOTO_VIEW_RESET, type PhotoView } from "@/lib/photoZoom";

type Gesture = { view: PhotoView; x: number; y: number; distance: number; moved: boolean };
const control = "flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-40";

/** Full-screen photo that can be pinched, double-tapped, scrolled or zoomed with buttons, and dragged while enlarged. */
export function ZoomablePhotoDialog({ src, alt, open, onOpenChange }: { src: string; alt: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [view, setView] = useState<PhotoView>(PHOTO_VIEW_RESET);
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef(0);
  const current = useRef(view); current.current = view;
  useEffect(() => { if (!open) { setView(PHOTO_VIEW_RESET); pointers.current.clear(); gesture.current = null; } }, [open, src]);

  const apply = (next: PhotoView) => { const r = frame.current?.getBoundingClientRect(); setView(clampPhotoView(next, r?.width ?? 0, r?.height ?? 0)); };
  const zoomTo = (scale: number) => apply({ ...current.current, scale });
  function begin() {
    const pts = [...pointers.current.values()]; const a = pts[0]; const b = pts[1];
    if (!a) { gesture.current = null; return; }
    gesture.current = { view: current.current, x: b ? (a.x + b.x) / 2 : a.x, y: b ? (a.y + b.y) / 2 : a.y, distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, moved: gesture.current?.moved ?? false };
  }
  function down(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = null;
    begin();
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current; const pts = [...pointers.current.values()]; const a = pts[0]; const b = pts[1];
    if (!g || !a) return;
    const x = b ? (a.x + b.x) / 2 : a.x; const y = b ? (a.y + b.y) / 2 : a.y;
    if (Math.hypot(x - g.x, y - g.y) > 6) g.moved = true;
    const scale = b && g.distance > 0 ? g.view.scale * (Math.hypot(a.x - b.x, a.y - b.y) / g.distance) : g.view.scale;
    if (b) g.moved = true;
    apply({ scale, x: g.view.x + (x - g.x), y: g.view.y + (y - g.y) });
  }
  function up(e: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    const tapped = pointers.current.size === 0 && gesture.current && !gesture.current.moved;
    if (pointers.current.size === 0) gesture.current = null; else begin();
    if (!tapped) return;
    const now = Date.now();
    if (now - lastTap.current < 320) { lastTap.current = 0; apply(current.current.scale > 1 ? PHOTO_VIEW_RESET : { ...PHOTO_VIEW_RESET, scale: DOUBLE_TAP_ZOOM }); }
    else lastTap.current = now;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="zoomable-photo" className="pb-zoom-photo">
        <DialogTitle className="sr-only">Photo</DialogTitle>
        <div ref={frame} data-testid="zoomable-photo-frame" className="relative min-h-0 flex-1 touch-none select-none overflow-hidden"
          style={{ cursor: view.scale > 1 ? "grab" : "zoom-in" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onWheel={(e) => zoomTo(current.current.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}>
          <StorageImage src={src} alt={alt} draggable={false} data-testid="zoomable-photo-image"
            className="pointer-events-none h-full w-full object-contain will-change-transform"
            style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }} />
        </div>
        <div className="flex shrink-0 items-center justify-center gap-3 bg-black/80 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className={control} aria-label="Zoom out" disabled={view.scale <= 1} onClick={() => zoomTo(view.scale - 0.5)}><Minus className="h-5 w-5" /></button>
          <span className="min-w-14 text-center text-sm font-bold tabular-nums text-white" aria-live="polite">{Math.round(view.scale * 100)}%</span>
          <button type="button" className={control} aria-label="Zoom in" disabled={view.scale >= MAX_PHOTO_ZOOM} onClick={() => zoomTo(view.scale + 0.5)}><Plus className="h-5 w-5" /></button>
          <button type="button" className={control} aria-label="Reset zoom" disabled={view.scale === 1} onClick={() => setView(PHOTO_VIEW_RESET)}><RotateCcw className="h-5 w-5" /></button>
          <DialogClose asChild><button type="button" className={control} aria-label="Close photo"><X className="h-5 w-5" /></button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
