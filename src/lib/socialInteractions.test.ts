import { describe, it, expect } from 'vitest';
import { reactionInput, commentInput, isSoldListing, threadComments } from './socialInteractions';
const id = '11111111-1111-4111-8111-111111111111';
describe('social interaction rules', () => {
  it('allows dislike on posts', () => expect(reactionInput.parse({ source: 'feed', postId: id, kind: 'post', targetId: id, reaction: 'dislike' }).reaction).toBe('dislike'));
  it('allows freely chosen comment reactions', () => expect(reactionInput.parse({ source: 'community', postId: id, kind: 'comment', targetId: id, reaction: 'fire' }).reaction).toBe('fire'));
  it('restricts pictures to hearts', () => { expect(reactionInput.safeParse({ source: 'personal', postId: id, kind: 'photo', targetId: id, reaction: 'dislike' }).success).toBe(false); expect(reactionInput.parse({ source: 'personal', postId: id, kind: 'photo', targetId: id, reaction: 'love' }).reaction).toBe('love'); });
  it('binds replies to an actual comment id', () => expect(commentInput.safeParse({ source: 'feed', postId: id, content: 'Reply', parentId: 'not-an-id' }).success).toBe(false));
  it('retains sold listings without mistaking an ended unsold auction for a sale', () => { expect(isSoldListing({ sold_count: 1, quantity: 1 })).toBe(true); expect(isSoldListing({ auction_status: 'expired', sold_count: 0, quantity: 1 })).toBe(false); });
  it('keeps replies when their parent is deleted', () => { const c = { id, user_id: id, username: 'Collector', content: 'Reply', created_at: '', parent_comment_id: 'deleted' }; expect(threadComments([c]).roots).toEqual([c]); });
});