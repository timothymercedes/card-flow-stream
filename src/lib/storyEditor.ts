import { MAX_DRAW_PATH, MAX_STORY_OVERLAYS, type StoryOverlay } from "./stories";

// Pure editing rules for the Story Studio, kept apart from the screen so they can be tested.

export type History<T> = { past: T[]; future: T[] };
export const emptyHistory = <T,>(): History<T> => ({ past: [], future: [] });
export function remember<T>(h: History<T>, current: T, limit = 60): History<T> {
  return { past: [...h.past, current].slice(-limit), future: [] };
}
export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  const value = h.past.at(-1);
  if (value === undefined) return null;
  return { history: { past: h.past.slice(0, -1), future: [current, ...h.future] }, value };
}
export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  const value = h.future[0];
  if (value === undefined) return null;
  return { history: { past: [...h.past, current], future: h.future.slice(1) }, value };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const placeable = (list: StoryOverlay[]) => list.length < MAX_STORY_OVERLAYS;

export function addOverlay(list: StoryOverlay[], o: StoryOverlay) {
  return placeable(list) ? [...list, o] : list;
}
export function moveOverlay(list: StoryOverlay[], i: number, x: number, y: number) {
  return list.map((o, j) => (j === i ? { ...o, x: clamp(Math.round(x * 10) / 10, 0, 100), y: clamp(Math.round(y * 10) / 10, 0, 100) } : o));
}
export function transformOverlay(list: StoryOverlay[], i: number, scale: number, rotation: number) {
  return list.map((o, j) => (j === i ? { ...o, s: clamp(Math.round(scale * 100) / 100, 0.3, 6), r: Math.round((((rotation % 360) + 540) % 360) - 180) } : o));
}
export function patchOverlay(list: StoryOverlay[], i: number, patch: Partial<StoryOverlay>) {
  return list.map((o, j) => (j === i ? { ...o, ...patch } : o));
}
export function removeOverlay(list: StoryOverlay[], i: number) {
  return list.filter((_, j) => j !== i);
}
/** A copy placed slightly lower right; returns the list and the copy's position in it. */
export function duplicateOverlay(list: StoryOverlay[], i: number): { list: StoryOverlay[]; index: number } {
  const o = list[i];
  if (!o || !placeable(list)) return { list, index: i };
  const copy = { ...o, x: clamp(o.x + 6, 0, 100), y: clamp(o.y + 6, 0, 100) };
  return { list: [...list, copy], index: list.length };
}
/** Moves one step towards the front (1) or back (-1); returns its new position. */
export function reorderOverlay(list: StoryOverlay[], i: number, dir: 1 | -1): { list: StoryOverlay[]; index: number } {
  const j = i + dir;
  if (!list[i] || j < 0 || j >= list.length) return { list, index: i };
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return { list: next, index: j };
}
export function setBackground(list: StoryOverlay[], color: string): StoryOverlay[] {
  return [{ kind: "bg", value: color, x: 0, y: 0 }, ...list.filter((o) => o.kind !== "bg")];
}
/** Adds a point to a drawing path on the 900x1600 canvas, skipping tiny moves and stopping at the size limit. */
export function extendPath(path: string, x: number, y: number) {
  const px = Math.round(clamp(x, 0, 100) * 9), py = Math.round(clamp(y, 0, 100) * 16);
  if (!path) return `M${px} ${py}`;
  const last = path.slice(path.lastIndexOf(path.includes("L") ? "L" : "M") + 1).split(" ").map(Number);
  if (Math.abs((last[0] ?? 0) - px) + Math.abs((last[1] ?? 0) - py) < 8) return path;
  const next = `${path}L${px} ${py}`;
  return next.length > MAX_DRAW_PATH ? path : next;
}
/** Keeps the newest sticker first, without repeats. */
export function pushRecent(recent: string[], sticker: string, limit = 12) {
  return [sticker, ...recent.filter((s) => s !== sticker)].slice(0, limit);
}
