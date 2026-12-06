import { supabase } from "@/integrations/supabase/client";
import { mediaReference, storageObjectPath } from "./securityMediaPolicy";

/**
 * One thing placed on a story. x/y are the centre in percent of the 9:16 stage.
 * s = size multiplier, r = rotation in degrees, c = colour, f = text look, w = brush width.
 * "draw" holds a path on a 900x1600 canvas; "bg" holds the colour behind the media.
 */
export type StoryOverlay = {
  kind: "text" | "sticker" | "draw" | "bg"; value: string; x: number; y: number;
  s?: number; r?: number; c?: string; f?: "plain" | "box" | "fill"; w?: number;
};
export const STORY_COLORS = ["#ffffff", "#0b0f14", "#2dd4bf", "#a78bfa", "#f43f5e", "#facc15", "#38bdf8", "#fb923c"] as const;
export const MAX_STORY_OVERLAYS = 40;
export const MAX_DRAW_PATH = 6000;
const HEX = /^#[0-9a-fA-F]{6}$/;
const PATH = /^[ML0-9 ]+$/;
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

/** Stored overlays are member-written data: keep only known shapes and safe values before drawing them. */
export function normalizeOverlays(raw: unknown): StoryOverlay[] {
  if (!Array.isArray(raw)) return [];
  const out: StoryOverlay[] = [];
  for (const item of raw.slice(0, MAX_STORY_OVERLAYS)) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const kind = o["kind"], value = o["value"];
    if (typeof value !== "string" || (kind !== "text" && kind !== "sticker" && kind !== "draw" && kind !== "bg")) continue;
    if (kind === "bg") { if (HEX.test(value)) out.push({ kind, value, x: 0, y: 0 }); continue; }
    const c = typeof o["c"] === "string" && HEX.test(o["c"]) ? o["c"] : undefined;
    if (kind === "draw") {
      if (!value || value.length > MAX_DRAW_PATH || !PATH.test(value)) continue;
      out.push({ kind, value, x: 0, y: 0, w: num(o["w"], 2, 60, 10), ...(c ? { c } : {}) });
      continue;
    }
    if (!value.trim()) continue;
    const f = o["f"] === "plain" || o["f"] === "fill" || o["f"] === "box" ? o["f"] : undefined;
    out.push({ kind, value: value.slice(0, 200), x: num(o["x"], 0, 100, 50), y: num(o["y"], 0, 100, 50),
      s: num(o["s"], 0.3, 6, 1), r: num(o["r"], -360, 360, 0), ...(c ? { c } : {}), ...(f ? { f } : {}) });
  }
  return out;
}
export function storyBackground(overlays: StoryOverlay[]) {
  return overlays.find((o) => o.kind === "bg")?.value ?? "#000000";
}
export type Story = {
  id: string; user_id: string; username: string; avatar_url: string | null; image_url: string;
  caption: string | null; visibility: string; created_at: string; expires_at: string;
  media_type: string; sequence_id: string | null; overlays: StoryOverlay[];
};

export const STORY_REACTIONS = [
  { key: "love", emoji: "❤️" }, { key: "fire", emoji: "🔥" }, { key: "eyes", emoji: "👀" },
  { key: "laugh", emoji: "😂" }, { key: "wow", emoji: "😮" }, { key: "money", emoji: "💯" },
] as const;
export const STORY_STICKERS = ["🔥", "💎", "🃏", "⚡", "🏆", "❤️", "😍", "🎉", "👑", "✨", "💯", "📦", "😂", "😮", "🤝", "👀", "🚀", "💰", "🎁", "⭐", "🥇", "📣", "🛒", "🎯", "🧨", "🍀", "😎", "🙌", "💥", "📸"];
export const MAX_STORY_ITEMS = 10;
export const IMAGE_SECONDS = 5;
export const MAX_VIDEO_SECONDS = 60;

export function storyPath(url: string) {
  return storageObjectPath(url, "stories") ?? "";
}

/** Compatibility name: all media authorization happens at the byte-serving endpoint. */
export async function signStories(rows: any[]): Promise<Story[]> {
  return rows.map((r) => ({ ...r, image_url: mediaReference("story", r.id),
    overlays: normalizeOverlays(r.overlays), media_type: r.media_type || "image" }));
}

/** Group by creator, oldest first inside a group; groups with unseen stories come first. */
export function groupStories(stories: Story[], seen: Set<string>, me?: string) {
  const map = new Map<string, Story[]>();
  for (const s of [...stories].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))) {
    if (!map.has(s.user_id)) map.set(s.user_id, []);
    map.get(s.user_id)!.push(s);
  }
  const groups = [...map.values()].map((g) => ({ stories: g, unread: g.some((s) => !seen.has(s.id)) }));
  return groups.sort((a, b) => {
    const am = a.stories[0]!.user_id === me ? 0 : 1, bm = b.stories[0]!.user_id === me ? 0 : 1;
    if (am !== bm) return am - bm;
    if (a.unread !== b.unread) return a.unread ? -1 : 1;
    return +new Date(b.stories.at(-1)!.created_at) - +new Date(a.stories.at(-1)!.created_at);
  });
}

export function firstUnreadIndex(group: Story[], seen: Set<string>) {
  const i = group.findIndex((s) => !seen.has(s.id));
  return i === -1 ? 0 : i;
}

export function isStoryActive(s: Pick<Story, "expires_at">, now = Date.now()) {
  return +new Date(s.expires_at) > now;
}

export async function loadSeen(userId: string | undefined, ids: string[]) {
  if (!userId || !ids.length) return new Set<string>();
  const { data } = await supabase.from("story_views").select("story_id").eq("viewer_id", userId).in("story_id", ids);
  return new Set((data || []).map((r: any) => r.story_id as string));
}
