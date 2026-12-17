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
  const others = ids.filter((id) => id !== featured);
  if (input.scene === "solo" || ids.length === 1) { full(featured); return out; }
  const put = (id: string | undefined, x: number, y: number, w: number, h: number) => { if (id !== undefined) out[id] = { x, y, w, h, z: 1 }; };
  const all = [featured, ...others].slice(0, 4);
  if (input.scene === "split" || all.length === 2) { put(featured, 0, 0, 0.5, 1); put(others[0], 0.5, 0, 0.5, 1); return out; }
  if (all.length === 3) { put(all[0], 0, 0, 2 / 3, 1); put(all[1], 2 / 3, 0, 1 / 3, 0.5); put(all[2], 2 / 3, 0.5, 1 / 3, 0.5); return out; }
  put(all[0], 0, 0, 0.5, 0.5); put(all[1], 0.5, 0, 0.5, 0.5); put(all[2], 0, 0.5, 0.5, 0.5); put(all[3], 0.5, 0.5, 0.5, 0.5);
  return out;
}
