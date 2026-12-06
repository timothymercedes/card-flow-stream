import type { FeedProfilePost } from "./feedProfilePosts";

export type Reel = { id: string; mediaId: string; postId: string; userId: string; username: string; caption: string; createdAt: string; mine: boolean; allowComments: boolean };

/**
 * Reels are the videos inside profile posts the viewer is already allowed to see in the
 * Community Feed. They add no audience of their own: a post missing from that list never appears here.
 */
export function reelsFromPosts(posts: FeedProfilePost[]): Reel[] {
  return posts.flatMap((p) => p.media.filter((m) => m.kind === "video").map((m) => ({
    id: `${p.id}:${m.id}`, mediaId: m.id, postId: p.id, userId: p.user_id, username: p.username, caption: p.caption,
    createdAt: p.created_at, mine: p.mine, allowComments: p.allow_comments,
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
export const REEL_CATEGORIES = [
  { key: "politics", label: "Politics", tags: ["politics", "political"] },
  { key: "collections", label: "Collections", tags: ["collections", "collection", "collecting", "collector"] },
  { key: "comedy", label: "Funny / Comedy", tags: ["funny", "comedy", "humor"] },
  { key: "podcasts", label: "Podcasts", tags: ["podcasts", "podcast"] },
  { key: "religion", label: "Religion", tags: ["religion", "faith"] },
  { key: "lifestyle", label: "Lifestyle", tags: ["lifestyle"] },
  { key: "education", label: "Education", tags: ["education", "learn", "howto"] },
  { key: "gaming", label: "Gaming", tags: ["gaming", "games"] },
  { key: "music", label: "Music", tags: ["music"] },
  { key: "business", label: "Business", tags: ["business"] },
  { key: "sports", label: "Sports", tags: ["sports", "sport"] },
] as const;
const NAMED_TAGS = new Map<string, string>(REEL_CATEGORIES.flatMap((c) => c.tags.map((t) => [t, c.key] as [string, string])));
export const reelTags = (caption: string) => [...new Set(captionParts(caption).flatMap((p) => (p.tag ? [p.tag] : [])))];
/** Named topics a reel belongs to; "other" when its caption names none of them. */
export function reelCategoryKeys(caption: string): string[] {
  const keys = [...new Set(reelTags(caption).flatMap((t) => { const k = NAMED_TAGS.get(t); return k ? [k] : []; }))];
  return keys.length ? keys : ["other"];
}
/** Topics members made themselves: hashtags in use that are not one of the named topics, most used first. */
export function customReelTopics(reels: Pick<Reel, "caption">[], limit = 8): string[] {
  const count = new Map<string, number>();
  for (const r of reels) for (const t of reelTags(r.caption)) if (!NAMED_TAGS.has(t)) count.set(t, (count.get(t) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t);
}
/** topic is "all", a named key, "other", or "#tag" for a member-made topic. */
export function reelsInTopic<T extends Pick<Reel, "caption">>(reels: T[], topic: string): T[] {
  if (topic === "all") return reels;
  if (topic.startsWith("#")) return reels.filter((r) => reelTags(r.caption).includes(topic.slice(1)));
  return reels.filter((r) => reelCategoryKeys(r.caption).includes(topic));
}
