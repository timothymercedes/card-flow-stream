// How a buyer looks at one camera of a show. The seller's cameras reach viewers as ONE combined picture, so a
// buyer's choice never asks the seller or the video service for anything: it enlarges that camera's area of the
// picture on the buyer's own screen. Sound, the auction timer, chat and bidding are untouched, and no other viewer
// (or the broadcast) can be affected.

export type Rect = { x: number; y: number; w: number; h: number };
export type CameraTile = Rect & { key: string; name: string; z: number };
export type StageRow = { source_key?: unknown; label?: unknown; source_type?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown; z?: unknown; hidden?: unknown };

/** Keys the broadcast page generates itself. Device identifiers (older rows) are never accepted or shown. */
const SAFE_KEY = /^(cam|scr|ext)-[0-9a-f-]{8,}$|^cohost:[0-9a-f-]{8,}$/i;
/** Wording that gives away a device: maker and model names, connection types, hardware ids. */
const HARDWARE = /\([0-9a-f]{4}:[0-9a-f]{4}\)|\b(usb|webcam|facetime|integrated|built-?in|logitech|logi|razer|elgato|obs|virtual|droidcam|iriun|camo|hd pro|uvc|capture|microsoft|lifecam|brio|c9\d\d|front camera|back camera|camera2 \d|facing (front|back))\b|[0-9a-f]{16,}/i;

/** The name buyers see for a camera: what the seller typed, or "Camera 1", never a device name. */
export function publicCameraName(label: unknown, position: number, kind: unknown = "camera"): string {
  const fallback = kind === "screen" ? "Screen" : kind === "cohost" ? `Guest ${position}` : `Camera ${position}`;
  if (typeof label !== "string") return fallback;
  const name = label.replace(/[^\p{L}\p{N} &'+.\-!#]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 24).trim();
  if (name.length < 2 || HARDWARE.test(label)) return fallback;
  return name;
}

const unit = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);

/** The cameras a buyer can pick, from the layout the seller's page publishes. Fewer than two means nothing to pick. */
export function cameraTiles(rows: readonly StageRow[] | null | undefined): CameraTile[] {
  const tiles: CameraTile[] = [];
  for (const row of rows ?? []) {
    if (row.hidden === true || typeof row.source_key !== "string" || !SAFE_KEY.test(row.source_key)) continue;
    const x = unit(row.x), y = unit(row.y), w = unit(row.w), h = unit(row.h);
    if (x === null || y === null || w === null || h === null || w < 0.05 || h < 0.05) continue;
    tiles.push({ key: row.source_key, name: "", x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y), z: typeof row.z === "number" ? row.z : 0 });
  }
  tiles.sort((a, b) => a.x - b.x || a.y - b.y || a.key.localeCompare(b.key));
  const rowOf = new Map((rows ?? []).map((r) => [r.source_key, r]));
  let cameras = 0, guests = 0;
  const used = new Set<string>();
  for (const tile of tiles) {
    const row = rowOf.get(tile.key);
    const kind = row?.source_type === "screen" ? "screen" : row?.source_type === "cohost" ? "cohost" : "camera";
    const position = kind === "cohost" ? ++guests : kind === "camera" ? ++cameras : 1;
    let name = publicCameraName(row?.label, position, kind);
    if (used.has(name.toLowerCase())) name = `${name} ${position}`;
    used.add(name.toLowerCase());
    tile.name = name;
  }
  return tiles.length >= 2 ? tiles : [];
}

/** The camera under a point of the picture (0..1 across and down); the one drawn on top wins. */
export function cameraAt(tiles: readonly CameraTile[], px: number, py: number): CameraTile | null {
  let hit: CameraTile | null = null;
  for (const t of tiles) if (px >= t.x && px <= t.x + t.w && py >= t.y && py <= t.y + t.h && (!hit || t.z >= hit.z)) hit = t;
  return hit;
}

export type Box = { w: number; h: number };
/** Where the whole picture sits inside the video area when shown complete (letterboxed). */
export function pictureBox(area: Box, picture: Box): Rect {
  if (area.w <= 0 || area.h <= 0 || picture.w <= 0 || picture.h <= 0) return { x: 0, y: 0, w: area.w, h: area.h };
  const scale = Math.min(area.w / picture.w, area.h / picture.h);
  const w = picture.w * scale, h = picture.h * scale;
  return { x: (area.w - w) / 2, y: (area.h - h) / 2, w, h };
}

/** A point of the video area as a position in the picture (0..1), or null in the black bars. */
export function pointInPicture(area: Box, picture: Box, px: number, py: number): { x: number; y: number } | null {
  const box = pictureBox(area, picture);
  if (box.w <= 0 || box.h <= 0) return null;
  const x = (px - box.x) / box.w, y = (py - box.y) / box.h;
  return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
}

/**
 * How to move and enlarge the complete picture (shown letterboxed, origin top-left) so one camera fills the video
 * area: as large as fits without cutting any of that camera off, centred.
 */
export function focusTransform(area: Box, picture: Box, tile: Rect): { scale: number; x: number; y: number } {
  const box = pictureBox(area, picture);
  const tw = tile.w * box.w, th = tile.h * box.h;
  if (tw <= 0 || th <= 0) return { scale: 1, x: 0, y: 0 };
  const scale = Math.min(area.w / tw, area.h / th);
  const cx = box.x + (tile.x + tile.w / 2) * box.w, cy = box.y + (tile.y + tile.h / 2) * box.h;
  return { scale, x: area.w / 2 - scale * cx, y: area.h / 2 - scale * cy };
}

/**
 * The part of the picture the seller's cameras occupy (0..1), from the layout the seller's page publishes. The whole
 * picture when nothing is published or the cameras already reach its edges.
 */
export function contentRect(rows: readonly StageRow[] | null | undefined): Rect {
  let left = 1, top = 1, right = 0, bottom = 0;
  for (const row of rows ?? []) {
    if (row.hidden === true) continue;
    const x = unit(row.x), y = unit(row.y), w = unit(row.w), h = unit(row.h);
    if (x === null || y === null || w === null || h === null || w < 0.05 || h < 0.05) continue;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, Math.min(1, x + w)); bottom = Math.max(bottom, Math.min(1, y + h));
  }
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : { x: 0, y: 0, w: 1, h: 1 };
}

/**
 * Whether Fill must protect the seller's cameras: yes when there are several cameras or the cameras do not reach the
 * edges of the picture. One camera filling the whole picture keeps the ordinary Fill the viewer asked for.
 */
export function needsCameraSafeFill(rows: readonly StageRow[] | null | undefined): boolean {
  let tiles = 0;
  for (const row of rows ?? []) {
    if (row.hidden === true) continue;
    const w = unit(row.w), h = unit(row.h);
    if (unit(row.x) !== null && unit(row.y) !== null && w !== null && h !== null && w >= 0.05 && h >= 0.05) tiles += 1;
  }
  const c = contentRect(rows);
  return tiles >= 2 || (tiles === 1 && (c.w < 0.98 || c.h < 0.98));
}

/**
 * "Fill" on a viewer's screen without losing a camera. The complete picture (shown letterboxed, origin top-left) is
 * enlarged towards filling the screen, but only as far as every camera of the seller stays whole, and it is moved so
 * the cameras are centred. A seller who placed a camera at the left or right edge on a computer is therefore never
 * cut off on an upright phone; when the cameras span the whole picture the result is the complete picture.
 */
export function fillTransform(area: Box, picture: Box, content: Rect): { scale: number; x: number; y: number } {
  const box = pictureBox(area, picture);
  const cw = content.w * box.w, ch = content.h * box.h;
  if (box.w <= 0 || box.h <= 0 || cw <= 0 || ch <= 0) return { scale: 1, x: 0, y: 0 };
  const cover = Math.max(area.w / box.w, area.h / box.h);
  const keep = Math.min(area.w / cw, area.h / ch);
  const scale = Math.max(1, Math.min(cover, keep));
  const place = (areaSize: number, boxStart: number, boxSize: number, contentStart: number, contentSize: number) => {
    const centred = areaSize / 2 - scale * (boxStart + (contentStart + contentSize / 2) * boxSize);
    const scaled = scale * boxSize;
    // A picture smaller than the screen in this direction is centred; a larger one never shows a gap at an edge.
    if (scaled <= areaSize) return (areaSize - scaled) / 2 - scale * boxStart;
    return Math.min(-scale * boxStart, Math.max(areaSize - scale * (boxStart + boxSize), centred));
  };
  return { scale, x: place(area.w, box.x, box.w, content.x, content.w), y: place(area.h, box.y, box.h, content.y, content.h) };
}

export type StageScene = "solo" | "split" | "grid" | "freeform";
/**
 * Where each camera is really drawn in the combined picture (0..1), matching the broadcast's own drawing rules.
 * Cameras that are not on screen in the current layout are left out, so a buyer is never offered one they cannot see.
 */
export function stageRects(input: { scene: StageScene; visibleIds: readonly string[]; activeId: string | null; expandedId: string | null; layouts: Readonly<Record<string, Rect & { z?: number }>> }): Record<string, Rect & { z: number }> {
  const ids = input.visibleIds;
  const out: Record<string, Rect & { z: number }> = {};
  const first = ids[0];
  if (first === undefined) return out;
  const full = (id: string) => { out[id] = { x: 0, y: 0, w: 1, h: 1, z: 1 }; };
  if (input.expandedId && ids.includes(input.expandedId)) { full(input.expandedId); return out; }
  if (input.scene === "freeform") {
    for (const id of ids) { const l = input.layouts[id]; if (l) out[id] = { x: l.x, y: l.y, w: l.w, h: l.h, z: l.z ?? 0 }; }
    return out;
  }
  const featured = input.activeId && ids.includes(input.activeId) ? input.activeId : first;
  return presetRects(input.scene, [featured, ...ids.filter((id) => id !== featured)]);
}

/** The most cameras Grid shows at once. A Flex room holds up to eight people. */
export const GRID_MAX = 9;
/**
 * The windows of Solo, Split and Grid (0..1 of the picture sent to viewers), chosen camera first. The broadcast
 * draws from this and buyers are told this, so the two can never disagree. Windows never overlap and never leave
 * the picture; each camera keeps its own shape inside its window (Fit) unless the host chose Fill for it.
 */
export function presetRects(scene: Exclude<StageScene, "freeform">, ids: readonly string[]): Record<string, Rect & { z: number }> {
  const out: Record<string, Rect & { z: number }> = {};
  const put = (id: string | undefined, x: number, y: number, w: number, h: number) => { if (id !== undefined) out[id] = { x, y, w, h, z: 1 }; };
  if (ids.length === 0) return out;
  if (scene === "solo" || ids.length === 1) { put(ids[0], 0, 0, 1, 1); return out; }
  if (scene === "split" || ids.length === 2) { put(ids[0], 0, 0, 0.5, 1); put(ids[1], 0.5, 0, 0.5, 1); return out; }
  const all = ids.slice(0, GRID_MAX);
  if (all.length === 3) { put(all[0], 0, 0, 2 / 3, 1); put(all[1], 2 / 3, 0, 1 / 3, 0.5); put(all[2], 2 / 3, 0.5, 1 / 3, 0.5); return out; }
  // Four share two rows of two; five to nine share rows of three. A short last row is centred.
  const cols = all.length <= 4 ? 2 : 3, rows = Math.ceil(all.length / cols), w = 1 / cols, h = 1 / rows;
  all.forEach((id, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? all.length - row * cols : cols;
    put(id, (i % cols) * w + ((cols - inRow) * w) / 2, row * h, w, h);
  });
  return out;
}

// ── A buyer's own view of the show ─────────────────────────────────────────────────────────────────────────────
// Everything below changes only what this buyer's screen draws from the one picture it already receives. Nothing
// is sent anywhere, so the seller's broadcast and every other viewer are unaffected.

export type ViewMode = "seller" | "single" | "split" | "pip";
/** A second camera shown in its own small window; x, y and w are fractions of the video area. */
export type Inset = { x: number; y: number; w: number };
export type ViewerView = { mode: ViewMode; main: string | null; second: string | null; zoom: number; panX: number; panY: number; inset: Inset; pinned: boolean };

export const MAX_ZOOM = 4;
export const DEFAULT_INSET: Inset = { x: 0.64, y: 0.06, w: 0.32 };
export const SELLER_VIEW: ViewerView = { mode: "seller", main: null, second: null, zoom: 1, panX: 0, panY: 0, inset: DEFAULT_INSET, pinned: false };

const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(1, Math.round(z * 100) / 100));

/** Keeps the small window fully inside the video area, between a fifth and three fifths of its width. */
export function clampInset(inset: Partial<Inset> | null | undefined, area: Box, tileAspect = 16 / 9): Inset {
  const w = Math.min(0.6, Math.max(0.2, num(inset?.w, DEFAULT_INSET.w)));
  const hFrac = area.w > 0 && area.h > 0 ? Math.min(1, (w * area.w) / tileAspect / area.h) : w;
  return { w, x: Math.min(1 - w, Math.max(0, num(inset?.x, DEFAULT_INSET.x))), y: Math.min(1 - hFrac, Math.max(0, num(inset?.y, DEFAULT_INSET.y))) };
}

/**
 * A saved or current view checked against the cameras that exist now. A camera the seller removed is dropped: the
 * view falls back one step (two cameras → one → the seller's layout), so a buyer is never left looking at nothing.
 * Zoom and a pinned camera survive rotation, reconnection and the seller rearranging the other cameras.
 */
export function sanitizeView(raw: unknown, tiles: readonly Pick<CameraTile, "key">[]): ViewerView {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ViewerView>;
  const has = (k: unknown): k is string => typeof k === "string" && tiles.some((t) => t.key === k);
  const zoom = clampZoom(num(r.zoom, 1));
  const base = { zoom, panX: zoom > 1 ? num(r.panX, 0) : 0, panY: zoom > 1 ? num(r.panY, 0) : 0, inset: { x: num(r.inset?.x, DEFAULT_INSET.x), y: num(r.inset?.y, DEFAULT_INSET.y), w: num(r.inset?.w, DEFAULT_INSET.w) } };
  const main = has(r.main) ? r.main : null;
  if (!main || r.mode === "seller" || !["single", "split", "pip"].includes(String(r.mode))) return { ...SELLER_VIEW, ...base };
  const second = has(r.second) && r.second !== main ? r.second : tiles.find((t) => t.key !== main)?.key ?? null;
  const two = (r.mode === "split" || r.mode === "pip") && second !== null;
  return { ...base, mode: two ? (r.mode as ViewMode) : "single", main, second: two ? second : null, pinned: r.pinned === true };
}

/** The part of the incoming picture one camera occupies, in picture pixels (what the small window draws). */
export function cropRect(picture: Box, tile: Rect): { sx: number; sy: number; sw: number; sh: number } {
  return { sx: Math.round(tile.x * picture.w), sy: Math.round(tile.y * picture.h), sw: Math.max(1, Math.round(tile.w * picture.w)), sh: Math.max(1, Math.round(tile.h * picture.h)) };
}

/**
 * Zoom about the centre of the video area, with the drag offset limited so the enlarged picture always covers the
 * area: zooming can never slide the picture out of its own box or over another part of the screen.
 */
export function zoomTransform(area: Box, zoom: number, panX: number, panY: number): { scale: number; x: number; y: number; panX: number; panY: number } {
  const z = clampZoom(zoom);
  const maxX = (area.w * (z - 1)) / 2, maxY = (area.h * (z - 1)) / 2;
  const px = Math.min(maxX, Math.max(-maxX, panX)), py = Math.min(maxY, Math.max(-maxY, panY));
  return { scale: z, x: (area.w * (1 - z)) / 2 + px, y: (area.h * (1 - z)) / 2 + py, panX: px, panY: py };
}

/** The area the main camera fills: the whole video area, or its left half when two cameras sit side by side. */
export const mainArea = (area: Box, mode: ViewMode): Box => (mode === "split" ? { w: area.w / 2, h: area.h } : area);
