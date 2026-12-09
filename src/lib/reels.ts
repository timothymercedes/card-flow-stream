import type { FeedProfilePost } from "./feedProfilePosts";
import { REEL_CATEGORY_LIST, TAG_TO_CATEGORY, reelCategoryLabel } from "./reelCategories";

export type Reel = { id: string; mediaId: string; postId: string; userId: string; username: string; caption: string; createdAt: string; mine: boolean; allowComments: boolean; rating?: 'pg13' | 'r' | null };

/**
 * Reels are the videos inside profile posts the viewer is already allowed to see in the
 * Community Feed. They add no audience of their own: a post missing from that list never appears here.
 */
export function reelsFromPosts(posts: FeedProfilePost[]): Reel[] {
  return posts.flatMap((p) => p.media.filter((m) => m.kind === "video").map((m) => ({
    id: `${p.id}:${m.id}`, mediaId: m.id, postId: p.id, userId: p.user_id, username: p.username, caption: p.caption,
    createdAt: p.created_at, mine: p.mine, allowComments: p.allow_comments, rating: m.rating ?? null,
  }))).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/** Splits a caption into plain text and hashtag pieces so hashtags can link to search. */
export function captionParts(text: string): { text: string; tag?: string }[] {
  const out: { text: string; tag?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(/#([\p{L}][\p{L}\p{N}_]{0,49})/gu)) {
    const i = m.index ?? 0;
    if (i > 0 && /[\p{L}\p{N}_]/u.test(text[i - 1] ?? "")) continue;
    if (i > last) out.push({ text: text.slice(last, i) });
    out.push({ text: m[0], tag: (m[1] ?? "").normalize("NFKC").toLowerCase() });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Reel topics. A reel joins a topic through a hashtag in its caption, so no topic is forced on anyone. */
export const REEL_CATEGORIES = REEL_CATEGORY_LIST;
export const reelTags = (caption: string) => [...new Set(captionParts(caption).flatMap((p) => (p.tag ? [p.tag] : [])))];
/** Named topics a reel belongs to; "other" when its caption names none of them. */
export function reelCategoryKeys(caption: string): string[] {
  const keys = [...new Set(reelTags(caption).flatMap((t) => { const k = TAG_TO_CATEGORY.get(t); return k ? [k] : []; }))];
  return keys.length ? keys : ["other"];
}
/** Topics members made themselves: hashtags in use that are not one of the named topics, most used first. */
export function customReelTopics(reels: Pick<Reel, "caption">[], limit = 8): string[] {
  const count = new Map<string, number>();
  for (const r of reels) for (const t of reelTags(r.caption)) if (!TAG_TO_CATEGORY.has(t)) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t);
}
/** topic is "all", a named key, "other", or "#tag" for a member-made topic. */
export function reelsInTopic<T extends Pick<Reel, "caption">>(reels: T[], topic: string): T[] {
  if (topic === "all") return reels;
  if (topic.startsWith("#")) return reels.filter((r) => reelTags(r.caption).includes(topic.slice(1).toLowerCase()));
  return reels.filter((r) => reelCategoryKeys(r.caption).includes(topic));
}

/** Pages loaded one after another can repeat a reel; each reel is kept once, in first-seen order. */
export function mergeReelPages(pages: Reel[][]): Reel[] {
  const seen = new Set<string>(); const out: Reel[] = [];
  for (const page of pages) for (const r of page) if (!seen.has(r.id)) { seen.add(r.id); out.push(r); }
  return out;
}

export type FeedReason = "interest" | "following" | "discover";
export type RankedReel = Reel & { reason: FeedReason; matched: string[] };
const newest = (a: Reel, b: Reel) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
/** Unwatched reels come before ones already watched in this visit, so the feed does not repeat itself. */
const unseenFirst = <T extends Reel>(list: T[], seen: ReadonlySet<string>) => [...list.filter((r) => !seen.has(r.id)), ...list.filter((r) => seen.has(r.id))];
function seededOrder<T>(list: T[], seed: number): T[] {
  let a = (seed >>> 0) || 1;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); const x = out[i] as T; out[i] = out[j] as T; out[j] = x; }
  return out;
}

/**
 * For You: reels matching the member's chosen interests first, then creators they follow, then everything
 * else so the feed never runs dry. Random order is used only for that last group.
 */
export function forYouFeed(reels: Reel[], opts: { interests: readonly string[]; following: readonly string[]; seen?: ReadonlySet<string>; seed?: number }): RankedReel[] {
  const interests = new Set(opts.interests), following = new Set(opts.following), seen = opts.seen ?? new Set<string>();
  const matched: RankedReel[] = [], followed: RankedReel[] = [], rest: RankedReel[] = [];
  for (const r of [...reels].sort(newest)) {
    const hit = reelCategoryKeys(r.caption).filter((k) => interests.has(k));
    if (hit.length) matched.push({ ...r, reason: "interest", matched: hit });
    else if (following.has(r.userId)) followed.push({ ...r, reason: "following", matched: [] });
    else rest.push({ ...r, reason: "discover", matched: [] });
  }
  return [...unseenFirst(matched, seen), ...unseenFirst(followed, seen), ...unseenFirst(seededOrder(rest, opts.seed ?? 1), seen)];
}

/** Following: only creators the member follows, newest first. */
export function followingFeed(reels: Reel[], following: readonly string[]): Reel[] {
  const ids = new Set(following);
  return reels.filter((r) => ids.has(r.userId) && !r.mine).sort(newest);
}

/** Explore: creators the member does not follow yet, one creator at a time so no one fills the feed; the rest follows after. */
export function exploreFeed(reels: Reel[], following: readonly string[], seen: ReadonlySet<string> = new Set()): Reel[] {
  const ids = new Set(following);
  const fresh = reels.filter((r) => !ids.has(r.userId) && !r.mine).sort(newest);
  const byCreator = new Map<string, Reel[]>();
  for (const r of fresh) byCreator.set(r.userId, [...(byCreator.get(r.userId) ?? []), r]);
  const rounds: Reel[] = []; const queues = [...byCreator.values()];
  for (let i = 0; queues.some((q) => q.length > i); i++) for (const q of queues) { const r = q[i]; if (r) rounds.push(r); }
  const known = reels.filter((r) => ids.has(r.userId) || r.mine).sort(newest);
  return [...unseenFirst(rounds, seen), ...unseenFirst(known, seen)];
}

/** Search by creator, caption words, hashtag or category name. Every word must match something. */
export function searchReels(reels: Reel[], query: string): Reel[] {
  const words = query.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  return reels.filter((r) => {
    const tags = reelTags(r.caption);
    const hay = `${r.username} ${r.caption} ${reelCategoryKeys(r.caption).map(reelCategoryLabel).join(" ")}`.normalize("NFKC").toLowerCase();
    return words.every((w) => (w.startsWith("#") ? tags.includes(w.slice(1)) : w.startsWith("@") ? r.username.toLowerCase().includes(w.slice(1)) : hay.includes(w)));
  }).sort(newest);
}

/** Trending topics: hashtags used by the most different creators in the last two weeks (all reels when that is empty). */
export function trendingTopics(reels: Reel[], now: number = Date.now(), limit = 10): { tag: string; reels: number; creators: number }[] {
  const recent = reels.filter((r) => now - Date.parse(r.createdAt) <= 14 * 86_400_000);
  const pool = recent.length ? recent : reels;
  const stats = new Map<string, { reels: number; creators: Set<string> }>();
  for (const r of pool) for (const t of reelTags(r.caption)) { const s = stats.get(t) ?? { reels: 0, creators: new Set<string>() }; s.reels++; s.creators.add(r.userId); stats.set(t, s); }
  return [...stats.entries()].map(([tag, s]) => ({ tag, reels: s.reels, creators: s.creators.size }))
    .sort((a, b) => b.creators - a.creators || b.reels - a.reels || a.tag.localeCompare(b.tag)).slice(0, limit);
}

/** A Reel picture counts as shown only when the browser decoded a real frame; a video with no picture size is an unsupported format. */
export const reelFrameUsable = (width: number, height: number) => Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;

/**
 * A profile post that carries a video is a Reel: it shows in Reels (feed, Home section, profile), never as a
 * regular Community post. Videos posted from the Community composer are ordinary Community posts and never Reels.
 */
export const isReelPost = (p: { media: Array<{ kind: string }> }) => p.media.some((m) => m.kind === "video");
