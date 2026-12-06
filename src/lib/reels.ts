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
