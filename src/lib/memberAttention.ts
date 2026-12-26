/**
 * The member side of the one badge system: what a buyer or seller still has to act on, counted from their own
 * records. A count is a number once read, null when it could not be read (shown as a dash, never zero) and
 * absent while loading or when it does not apply to this member. Each record belongs to exactly one count and
 * each count to exactly one destination, so a parent that adds its sections can never count a record twice.
 */
export type Count = number | null | undefined;
export const MEMBER_COUNT_KEYS = ["payment", "cart", "buyerOffers", "receivedOffers", "trades", "buyerDisputes", "toShip", "sellerOffers", "sellerDisputes", "notices"] as const;
export type MemberCountKey = (typeof MEMBER_COUNT_KEYS)[number];
export type MemberCounts = Partial<Record<MemberCountKey, number | null>>;

/** Adds section counts for a parent: parts that do not apply are skipped, and one unreadable part makes the total unknown. */
export function sumCounts(parts: readonly Count[]): Count {
  const known = parts.filter((p) => p !== undefined);
  if (!known.length) return undefined;
  if (known.some((p) => p === null)) return null;
  return known.reduce<number>((sum, p) => sum + (p ?? 0), 0);
}

/** What a badge shows: nothing for zero or not-applicable, a dash when unknown, 99+ above 99, and "3+" when more may be waiting in a part that could not be read. */
export function badgeText(count: Count, atLeast = false): string | null {
  if (count === undefined || count === 0) return null;
  if (count === null) return "—";
  return count > 99 ? "99+" : atLeast ? `${count}+` : String(count);
}

export type BadgeCount = { count: Count; /** Some part could not be read: the number is what is known to be waiting, never the full total. */ atLeast: boolean };
/** A parent's badge when a part is unreadable: the known work still shows, marked as "at least"; with nothing known it is a dash. */
export function badgeOf(parts: readonly Count[]): BadgeCount {
  const total = sumCounts(parts);
  if (total !== null) return { count: total, atLeast: false };
  const known = parts.reduce<number>((sum, p) => sum + (p ?? 0), 0);
  return known > 0 ? { count: known, atLeast: true } : { count: null, atLeast: false };
}

/** Which counts sit behind each menu destination. Chat and the portal keep their own counts. */
const DESTINATION_COUNTS: Record<string, readonly MemberCountKey[]> = {
  "/cart": ["cart"],
  "/orders": ["payment", "buyerDisputes"],
  "/offers": ["buyerOffers", "receivedOffers"],
  "/trades": ["trades"],
  "/store": ["toShip", "sellerOffers", "sellerDisputes"],
  "/notifications": ["notices"],
};

/** The badge for one menu entry, by where it leads. */
export function destinationCount(counts: MemberCounts, to: string | undefined): Count {
  const keys = to ? DESTINATION_COUNTS[to] : undefined;
  return keys ? sumCounts(keys.map((k) => counts[k])) : undefined;
}
export function destinationBadge(counts: MemberCounts, to: string | undefined): BadgeCount {
  return badgeOf((to ? DESTINATION_COUNTS[to] : undefined)?.map((k) => counts[k]) ?? []);
}

/** The badge for a parent (More, the account menu): its entries added together, each destination once. */
function parentParts(counts: MemberCounts, destinations: readonly (string | undefined)[], extra: readonly Count[]): Count[] {
  const keys = new Set<MemberCountKey>();
  for (const to of new Set(destinations)) for (const k of (to ? DESTINATION_COUNTS[to] : undefined) ?? []) keys.add(k);
  return [...[...keys].map((k) => counts[k]), ...extra];
}
export function parentCount(counts: MemberCounts, destinations: readonly (string | undefined)[], extra: readonly Count[] = []): Count {
  return sumCounts(parentParts(counts, destinations, extra));
}
export function parentBadge(counts: MemberCounts, destinations: readonly (string | undefined)[], extra: readonly Count[] = []): BadgeCount {
  return badgeOf(parentParts(counts, destinations, extra));
}

export type MemberAttentionItem = { key: MemberCountKey; label: string; count: number | null; to: string; search?: Record<string, string>; hash?: string; params?: Record<string, string>; urgent: boolean };
const ITEMS: Record<MemberCountKey, Omit<MemberAttentionItem, "key" | "count">> = {
  payment: { label: "Payment required", to: "/orders", search: { section: "payment" }, urgent: true },
  toShip: { label: "Paid orders to ship", to: "/store/manage/$section", params: { section: "orders" }, search: { tab: "to_ship" }, urgent: true },
  buyerDisputes: { label: "Open disputes on your purchases", to: "/disputes", urgent: true },
  sellerDisputes: { label: "Open disputes on your sales", to: "/disputes", urgent: true },
  buyerOffers: { label: "Counteroffers waiting for your answer", to: "/offers", hash: "offers-sent", urgent: false },
  receivedOffers: { label: "Offers on your Vault items", to: "/offers", hash: "offers-received", urgent: false },
  sellerOffers: { label: "Offers on your listings", to: "/store/manage/$section", params: { section: "offers" }, urgent: false },
  trades: { label: "Trade offers to answer", to: "/trades", urgent: false },
  cart: { label: "Items waiting in your cart", to: "/cart", urgent: false },
  notices: { label: "Unread notifications", to: "/notifications", urgent: false },
};

/**
 * Rows for a Needs Your Attention panel: urgent work first, then the largest queue, routine notices after the work; zeros are left out and a count
 * that could not be read stays listed last, never hidden. `only` limits the panel to one section's own counts.
 */
export function memberAttentionItems(counts: MemberCounts, only?: readonly MemberCountKey[]): MemberAttentionItem[] {
  return MEMBER_COUNT_KEYS.filter((k) => !only || only.includes(k))
    .flatMap((k, n) => { const count = counts[k]; return count === undefined || count === 0 ? [] : [{ item: { key: k, count, ...ITEMS[k] }, n }]; })
    .sort((a, b) => Number(a.item.count === null) - Number(b.item.count === null) || Number(b.item.urgent) - Number(a.item.urgent) || Number(a.item.key === "notices") - Number(b.item.key === "notices") || (b.item.count ?? 0) - (a.item.count ?? 0) || a.n - b.n)
    .map((x) => x.item);
}

/** True only when every count that applies was read and none has anything waiting. */
export function memberCaughtUp(counts: MemberCounts, only?: readonly MemberCountKey[]): boolean {
  const applied = MEMBER_COUNT_KEYS.filter((k) => (!only || only.includes(k)) && counts[k] !== undefined);
  return applied.length > 0 && applied.every((k) => counts[k] === 0);
}
