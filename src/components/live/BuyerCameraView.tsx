// A buyer's own view controls and the second-camera window. Everything here draws from the one picture this
// buyer already receives; nothing is sent to the seller, the video service or any other viewer.
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { clampInset, cropRect, MAX_ZOOM, type Box, type CameraTile, type Inset, type ViewMode, type ViewerView } from "@/lib/liveCameraView";
import { tx } from "@/lib/phase2Text";

/** A second camera in its own window: the right half (side by side) or a small window the buyer moves and resizes. */
export function SecondCamera(props: { getVideo: () => HTMLVideoElement | null; tile: CameraTile; mode: ViewMode; area: Box; inset: Inset; onInset: (next: Inset) => void; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { getVideo, tile } = props;
  useEffect(() => {
    let frame = 0, stopped = false;
    const draw = () => {
      if (stopped) return;
      const canvas = canvasRef.current, video = getVideo();
      if (canvas && video && video.videoWidth > 0) {
        const crop = cropRect({ w: video.videoWidth, h: video.videoHeight }, tile);
        if (canvas.width !== crop.sw || canvas.height !== crop.sh) { canvas.width = crop.sw; canvas.height = crop.sh; }
        try { canvas.getContext("2d")?.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh); } catch { /* the picture is between two connections */ }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { stopped = true; cancelAnimationFrame(frame); };
  }, [getVideo, tile.x, tile.y, tile.w, tile.h]);

  const aspect = (tile.w * 16) / (tile.h * 9);
  const split = props.mode === "split";
  const box = clampInset(props.inset, props.area, aspect);
  const drag = (kind: "move" | "size") => (e: React.PointerEvent) => {
    if (split) return;
    e.preventDefault(); e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY, box };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) / Math.max(1, props.area.w), dy = (ev.clientY - start.y) / Math.max(1, props.area.h);
      props.onInset(clampInset(kind === "move" ? { ...start.box, x: start.box.x + dx, y: start.box.y + dy } : { ...start.box, w: start.box.w + dx }, props.area, aspect));
    };
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  const style: React.CSSProperties = split
    ? { left: "50%", top: 0, width: "50%", height: "100%" }
    : { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, aspectRatio: String(aspect) };
  return (
    <div data-testid="second-camera" onClick={(e) => e.stopPropagation()} className={`pointer-events-auto absolute overflow-hidden bg-black ${split ? "border-l border-white/20" : "rounded-xl shadow-2xl ring-1 ring-white/30"}`} style={style}>
      <canvas ref={canvasRef} onPointerDown={drag("move")} className={`h-full w-full object-contain ${split ? "" : "cursor-move touch-none"}`} aria-label={tx('{{name}} (second camera)', { name: props.tile.name })} />
      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white">{props.tile.name}</span>
      <button type="button" onClick={props.onClose} aria-label={tx("Close the second camera")} className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white"><X className="h-3.5 w-3.5" /></button>
      {!split && <div onPointerDown={drag("size")} role="separator" aria-label={tx("Drag to resize")} title={tx("Drag to resize")} className="absolute bottom-0 right-0 h-6 w-6 cursor-se-resize touch-none rounded-tl-lg bg-white/35" />}
    </div>
  );
}

/** The buyer's View panel: layout, cameras, zoom, pin and reset. */
export function BuyerViewPanel(props: { view: ViewerView; cameras: readonly CameraTile[]; onChange: (next: ViewerView) => void; onReset: () => void; onClose: () => void; fit: "fit" | "fill"; onFit: () => void }) {
  const { view, cameras } = props;
  const many = cameras.length >= 2;
  const first = cameras[0]?.key ?? null;
  const pick = (mode: ViewMode) => {
    if (mode === "seller") return props.onChange({ ...view, mode: "seller", main: null, second: null, pinned: false });
    const main = view.main ?? first;
    const second = view.second && view.second !== main ? view.second : cameras.find((c) => c.key !== main)?.key ?? null;
    props.onChange({ ...view, mode, main, second: mode === "single" ? null : second });
  };
  const btn = (on: boolean) => `min-h-9 rounded-full px-3 text-[11px] font-bold ${on ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20"}`;
  const changed = view.mode !== "seller" || view.zoom > 1;
  return (
    <div data-testid="buyer-view-panel" role="dialog" aria-label={tx("Your view")} onClick={(e) => e.stopPropagation()} className="pointer-events-auto absolute bottom-14 left-2 z-10 max-h-[calc(100%-4.5rem)] w-[min(20rem,calc(100%-1rem))] space-y-2 overflow-y-auto rounded-2xl border border-white/15 bg-black/90 p-3 text-white shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-extrabold">{tx("Your view")}</p>
        <button type="button" onClick={props.onClose} aria-label={tx("Close")} className="rounded-full p-1 hover:bg-white/15"><X className="h-4 w-4" /></button>
      </div>
      <p className="text-[10px] leading-snug text-white/60">{tx("Only your screen changes. The seller and other viewers see nothing different.")}</p>
      {many ? (
        <>
          <div role="group" aria-label={tx("Layout")} className="flex flex-wrap gap-1">
            <button type="button" className={btn(view.mode === "seller")} aria-pressed={view.mode === "seller"} onClick={() => pick("seller")}>{tx("Seller's layout")}</button>
            <button type="button" className={btn(view.mode === "single")} aria-pressed={view.mode === "single"} onClick={() => pick("single")}>{tx("One camera")}</button>
            <button type="button" className={btn(view.mode === "split")} aria-pressed={view.mode === "split"} onClick={() => pick("split")}>{tx("Side by side")}</button>
            <button type="button" className={btn(view.mode === "pip")} aria-pressed={view.mode === "pip"} onClick={() => pick("pip")}>{tx("Small window")}</button>
          </div>
          {view.mode !== "seller" && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wide text-white/55">{tx("Main camera")}</p>
              <div className="flex flex-wrap gap-1">{cameras.map((c) => <button key={c.key} type="button" className={btn(view.main === c.key)} aria-pressed={view.main === c.key} onClick={() => props.onChange({ ...view, main: c.key, second: view.second === c.key ? view.main : view.second })}>{c.name}</button>)}</div>
              {(view.mode === "split" || view.mode === "pip") && (
                <>
                  <p className="pt-1 text-[10px] font-bold uppercase tracking-wide text-white/55">{tx("Second camera")}</p>
                  <div className="flex flex-wrap gap-1">{cameras.filter((c) => c.key !== view.main).map((c) => <button key={c.key} type="button" className={btn(view.second === c.key)} aria-pressed={view.second === c.key} onClick={() => props.onChange({ ...view, second: c.key })}>{c.name}</button>)}</div>
                  {view.mode === "pip" && <p className="text-[10px] text-white/60">{tx("Drag the small window to move it; drag its corner to resize it.")}</p>}
                </>
              )}
              <label className="flex min-h-9 items-center gap-2 pt-1 text-[11px] font-semibold">
                <input type="checkbox" checked={view.pinned} onChange={(e) => props.onChange({ ...view, pinned: e.target.checked })} className="h-4 w-4" />
                {tx("Keep this camera when I come back to this show")}
              </label>
            </div>
          )}
        </>
      ) : (
        <p data-testid="single-feed-note" className="rounded-lg bg-white/10 p-2 text-[11px] leading-snug">{tx("This show arrives as one picture, so there are no separate cameras to pick, move or pin. You can still zoom, switch between fit and fill, pop the video out and go full screen.")}</p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={btn(false)} disabled={view.zoom <= 1} onClick={() => props.onChange({ ...view, zoom: view.zoom - 0.5 })} aria-label={tx("Zoom out")}>−</button>
        <span className="min-w-12 text-center text-[11px] font-bold tabular-nums" aria-live="polite">{Math.round(view.zoom * 100)}%</span>
        <button type="button" className={btn(false)} disabled={view.zoom >= MAX_ZOOM} onClick={() => props.onChange({ ...view, zoom: view.zoom + 0.5 })} aria-label={tx("Zoom in")}>+</button>
        {view.mode === "seller" && <button type="button" className={btn(false)} onClick={props.onFit}>{props.fit === "fit" ? tx("Fit (whole picture)") : tx("Fill (crop edges)")}</button>}
      </div>
      {view.zoom > 1 && <p className="text-[10px] text-white/60">{tx("Drag the picture to look around.")}</p>}
      <button type="button" disabled={!changed} onClick={props.onReset} data-testid="reset-view" className="min-h-9 w-full rounded-full bg-primary px-3 text-[11px] font-bold text-primary-foreground disabled:opacity-50">{tx("Reset to the seller's layout")}</button>
    </div>
  );
}
