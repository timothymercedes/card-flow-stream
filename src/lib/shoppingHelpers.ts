// Small pure rules shared by shopping and Seller Hub screens.

/** Related items for a product page: same results minus the item itself, no repeats. */
export function pickRecommendations<T extends { id: string }>(items: readonly T[], currentId: string, limit = 8): T[] {
  const seen = new Set<string>([currentId]);
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export type LabelOrder = { id: string; label_url?: string | null; status?: string | null; shipped_at?: string | null; order_number?: string | null; title?: string | null };

/** Orders whose purchased label is ready to print: a label exists, not cancelled, one entry per label file. */
export function labelsReadyToPrint<T extends LabelOrder>(orders: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const o of orders) {
    const url = (o.label_url ?? "").trim();
    if (!/^https:\/\//i.test(url)) continue;
    if (o.status === "cancelled") continue;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(o);
  }
  return out;
}
