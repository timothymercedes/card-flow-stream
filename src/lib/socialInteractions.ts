import { z } from 'zod';

export const SOCIAL_REACTIONS = [
  { key: 'like', emoji: '👍', label: 'Like' },
  { key: 'dislike', emoji: '👎', label: 'Dislike' },
  { key: 'love', emoji: '❤️', label: 'Love' },
  { key: 'fire', emoji: '🔥', label: 'Fire' },
  { key: 'laugh', emoji: '😂', label: 'Funny' },
  { key: 'money', emoji: '💯', label: '100' },
] as const;
export const socialSource = z.enum(['feed', 'community', 'personal']);
export const socialTarget = z.object({ source: socialSource, postId: z.string().uuid() });
export const reactionInput = socialTarget.extend({ kind: z.enum(['post', 'comment', 'photo']), targetId: z.string().uuid(), reaction: z.enum(['like', 'dislike', 'love', 'fire', 'laugh', 'money']).nullable() }).superRefine((v, ctx) => {
  if (v.kind === 'photo' && v.reaction !== null && v.reaction !== 'love') ctx.addIssue({ code: 'custom', message: 'Photos can be hearted.' });
  if (v.kind === 'post' && v.targetId !== v.postId) ctx.addIssue({ code: 'custom', message: 'Post target does not match.' });
});
export const commentInput = socialTarget.extend({ content: z.string().trim().min(1).max(2000), parentId: z.string().uuid().nullable().default(null) });
export type SocialSource = z.infer<typeof socialSource>;
export type ReactionKey = typeof SOCIAL_REACTIONS[number]['key'];
export type ReactionSummary = { kind: string; target_id: string; reaction: string; count: number; mine: boolean };
export type SocialComment = { id: string; user_id: string; username: string; content: string; parent_comment_id: string | null; created_at: string };
/** One post's answer inside a combined read: `ok: false` means the reader may not see that post. */
export type SocialThreadResult = { ok: true; owner: boolean; comments: SocialComment[]; reactions: ReactionSummary[]; hasMore: boolean } | { ok: false };
export function isSoldListing(l: { closed_at?: string | null; closed_by?: string | null; auction_status?: string | null; quantity?: number | null; sold_count?: number | null }) {
  return (!!l.closed_at && ['buy_now', 'offer', 'auction', 'trade', 'sellout'].includes(l.closed_by ?? '')) || l.auction_status === 'sold' || Number(l.sold_count ?? 0) >= Math.max(1, Number(l.quantity ?? 1));
}
export function threadComments(comments: SocialComment[]) {
  const byId = new Map(comments.map(c => [c.id, c]));
  const roots: SocialComment[] = [], replies = new Map<string, SocialComment[]>();
  for (const c of comments) {
    // Missing/deleted parents remain readable rather than silently losing replies.
    if (!c.parent_comment_id || !byId.has(c.parent_comment_id)) roots.push(c);
    else replies.set(c.parent_comment_id, [...(replies.get(c.parent_comment_id) ?? []), c]);
  }
  return { roots, replies };
}