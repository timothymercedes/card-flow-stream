/** Stable follower-first presentation: no content is added, hidden, or re-fetched. */
export function prioritizeFollowedItems<T>(items: readonly T[], followedIds: readonly string[], userId: (item: T) => string): T[] {
  const followed = new Set(followedIds);
  return items.map((item, index) => ({ item, index, followed: followed.has(userId(item)) }))
    .sort((a, b) => Number(b.followed) - Number(a.followed) || a.index - b.index)
    .map(entry => entry.item);
}
