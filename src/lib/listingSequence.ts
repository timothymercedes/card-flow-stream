// The order a buyer was browsing the Marketplace in, kept while the browser tab is open, so a listing page can step to the
// previous or next item of that same list. It holds identifiers only; every listing is still read and authorized on its own page.

/** How to read the next page of the same search, when the list on screen was one page of a longer result. */
export type SequenceMore = { q: string; department: string; filters: Record<string, string>; page: number; seed: number | null };
export type ListingSequence = { ids: string[]; total: number; offset: number; more: SequenceMore | null };

const KEY = "pb:listing-sequence";
let current: ListingSequence | null = null;

const unique = (ids: string[]) => [...new Set(ids.filter(Boolean))];

export function buildSequence(ids: string[], total: number, offset = 0, more: SequenceMore | null = null): ListingSequence {
  const list = unique(ids);
  return { ids: list, offset: Math.max(0, offset), total: Math.max(total, Math.max(0, offset) + list.length), more: more && Math.max(0, offset) + list.length < total ? more : null };
}

export function rememberListingSequence(seq: ListingSequence): void {
  current = seq;
  try { sessionStorage.setItem(KEY, JSON.stringify(seq)); } catch { /* private browsing: the in-memory copy still works */ }
}

export function readListingSequence(): ListingSequence | null {
  if (current) return current;
  try {
    const raw = sessionStorage.getItem(KEY);
    const seq = raw ? (JSON.parse(raw) as ListingSequence) : null;
    if (seq && Array.isArray(seq.ids) && typeof seq.total === "number") current = seq;
  } catch { /* nothing remembered */ }
  return current;
}

/** Where a listing sits in the remembered list: "12 of 85". Null when the buyer did not reach it from that list. */
export function sequencePlace(seq: ListingSequence | null, id: string): { index: number; position: number; total: number } | null {
  if (!seq) return null;
  const index = seq.ids.indexOf(id);
  return index < 0 ? null : { index, position: seq.offset + index + 1, total: seq.total };
}

/** The identifiers within reach on both sides, whose availability is checked before an arrow points at them. */
export function nearbyIds(seq: ListingSequence, index: number, reach = 6): string[] {
  return seq.ids.slice(Math.max(0, index - reach), index + reach + 1).filter((_, i) => i !== Math.min(index, reach));
}

/** The closest listing in one direction that can still be opened and bought; sold, removed and hidden ones are stepped over. */
export function stepTo(seq: ListingSequence, index: number, direction: 1 | -1, open: (id: string) => boolean, reach = 6): string | null {
  for (let step = 1; step <= reach; step++) {
    const id = seq.ids[index + direction * step];
    if (id === undefined) return null;
    if (open(id)) return id;
  }
  return null;
}

/** Adds the next page of the same search to the end of the list, keeping what is already there in place. */
export function extendSequence(seq: ListingSequence, moreIds: string[], pageSize: number): ListingSequence {
  const added = unique(moreIds).filter((id) => !seq.ids.includes(id));
  const ids = [...seq.ids, ...added];
  const more = seq.more && added.length > 0 && moreIds.length >= pageSize && seq.offset + ids.length < seq.total ? { ...seq.more, page: seq.more.page + 1 } : null;
  // When the search has nothing further, the total is what was really found, so the last item reads "85 of 85".
  return { ids, offset: seq.offset, total: more ? Math.max(seq.total, seq.offset + ids.length) : seq.offset + ids.length, more };
}

/** A sideways swipe that should change listing: long, flat and quick, so scrolling and photo gestures are left alone. */
export function swipeDirection(dx: number, dy: number, ms: number): 1 | -1 | null {
  if (ms > 700 || Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2.5) return null;
  return dx < 0 ? 1 : -1;
}
