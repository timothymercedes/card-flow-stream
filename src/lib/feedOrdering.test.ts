import { describe, expect, it } from 'vitest';
import { prioritizeFollowedItems } from './feedOrdering';

describe('follower-first community timeline', () => {
  it('puts followed creators first and preserves chronological order inside both groups', () => {
    const items = [
      { id: 'newest-other', userId: 'other-1' },
      { id: 'older-followed', userId: 'seller' },
      { id: 'older-other', userId: 'other-2' },
      { id: 'oldest-followed', userId: 'seller' },
    ];
    expect(prioritizeFollowedItems(items, ['seller'], item => item.userId).map(item => item.id)).toEqual(['older-followed', 'oldest-followed', 'newest-other', 'older-other']);
  });
  it('keeps the original order when the member follows nobody', () => {
    const items = [{ id: 'a', userId: 'a' }, { id: 'b', userId: 'b' }];
    expect(prioritizeFollowedItems(items, [], item => item.userId)).toEqual(items);
  });
});
