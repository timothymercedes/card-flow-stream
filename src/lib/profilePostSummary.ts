/** Counts only loaded sources; a failed feed read is not an empty profile. */
export function profilePostSummary(personal: readonly { id: string }[], feed: readonly { id: string }[], community: readonly { id: string }[], feedUnavailable: boolean) {
  const count = personal.length + feed.length + community.length;
  return { count: feedUnavailable ? null : count, empty: !feedUnavailable && count === 0 };
}