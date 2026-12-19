/**
 * Where Flex Live participants sit. Up to eight people broadcast together. Positions are fractions of the stage
 * (0 to 1), so the same rule works on a phone, a tablet and a computer, upright or sideways.
 */
export const FLEX_MAX_PARTICIPANTS = 8;
export type Tile = { x: number; y: number; w: number; h: number };

/** Columns and rows for everyone in one grid. Sideways screens grow wider first, upright screens grow taller first. */
export function gridShape(count: number, landscape: boolean): { cols: number; rows: number } {
  const n = Math.max(1, Math.min(FLEX_MAX_PARTICIPANTS, Math.floor(count)));
  if (n === 1) return { cols: 1, rows: 1 };
  if (n === 2) return landscape ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
  if (n <= 4) return { cols: 2, rows: 2 };
  if (n <= 6) return landscape ? { cols: 3, rows: 2 } : { cols: 2, rows: 3 };
  return landscape ? { cols: 4, rows: 2 } : { cols: 2, rows: 4 };
}
/** Grid view: equal tiles that fill the stage; a short last row is centred. Tiles never overlap or leave the stage. */
export function gridTiles(count: number, landscape: boolean, gap = 0.01): Tile[] {
  const n = Math.max(0, Math.min(FLEX_MAX_PARTICIPANTS, Math.floor(count)));
  if (!n) return [];
  const { cols, rows } = gridShape(n, landscape);
  const w = (1 - gap * (cols + 1)) / cols, h = (1 - gap * (rows + 1)) / rows;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols), inRow = row === rows - 1 ? n - row * cols : cols, col = i - row * cols;
    const offset = ((cols - inRow) * (w + gap)) / 2;
    return { x: gap + offset + col * (w + gap), y: gap + row * (h + gap), w, h };
  });
}
/** Spotlight view: one large picture with everyone else in a strip (below when upright, at the side when sideways). */
export function spotlightTiles(count: number, landscape: boolean, gap = 0.01): Tile[] {
  const n = Math.max(0, Math.min(FLEX_MAX_PARTICIPANTS, Math.floor(count)));
  if (!n) return [];
  if (n === 1) return [{ x: gap, y: gap, w: 1 - 2 * gap, h: 1 - 2 * gap }];
  const others = n - 1, strip = 0.2;
  if (landscape) {
    const h = (1 - gap * (others + 1)) / others, mainW = 1 - strip - 3 * gap;
    return [{ x: gap, y: gap, w: mainW, h: 1 - 2 * gap }, ...Array.from({ length: others }, (_, i) => ({ x: mainW + 2 * gap, y: gap + i * (h + gap), w: strip, h }))];
  }
  const w = (1 - gap * (others + 1)) / others, mainH = 1 - strip - 3 * gap;
  return [{ x: gap, y: gap, w: 1 - 2 * gap, h: mainH }, ...Array.from({ length: others }, (_, i) => ({ x: gap + i * (w + gap), y: mainH + 2 * gap, w, h: strip }))];
}
/**
 * Small guest windows down the right edge over a main picture. One column for up to four; two narrower columns
 * for five to seven, so no window is ever placed on top of another (the old rule stacked every window after the
 * fourth in the same spot).
 */
export function railTile(index: number, total: number): Tile {
  const n = Math.max(1, Math.min(FLEX_MAX_PARTICIPANTS - 1, Math.floor(total)));
  const i = Math.max(0, Math.min(n - 1, Math.floor(index)));
  const top = 0.05, gap = 0.02;
  if (n <= 4) { const w = 0.24, h = 0.2; return { x: 0.74, y: top + i * (h + gap), w, h }; }
  const perCol = Math.ceil(n / 2), w = 0.17, h = Math.min(0.2, (0.9 - gap * (perCol - 1)) / perCol);
  const col = Math.floor(i / perCol), row = i % perCol;
  return { x: 0.98 - (2 - col) * w - (1 - col) * gap, y: top + row * (h + gap), w, h };
}
export const tilesOverlap = (a: Tile, b: Tile) => a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;
export const tileInside = (t: Tile) => t.x >= -1e-9 && t.y >= -1e-9 && t.x + t.w <= 1 + 1e-9 && t.y + t.h <= 1 + 1e-9 && t.w > 0 && t.h > 0;
