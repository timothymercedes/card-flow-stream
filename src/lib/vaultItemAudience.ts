// Who can see one Vault item. The database shows an item to someone only when BOTH the owner's Vault
// setting and the item's own setting allow that person, so the narrower of the two always wins.
export const ITEM_AUDIENCES = ["private", "friends", "followers", "public"] as const;
export type ItemAudience = (typeof ITEM_AUDIENCES)[number];
export type EffectiveAudience = ItemAudience | "friends_who_follow";

/** An unknown or missing setting counts as Only me, so nothing is ever shown by mistake. */
export function itemAudienceOf(value: unknown): ItemAudience {
  return ITEM_AUDIENCES.includes(value as ItemAudience) ? (value as ItemAudience) : "private";
}

/** The people who really see an item, given the Vault setting and the item's own setting. */
export function whoSeesVaultItem(vault: unknown, item: unknown): EffectiveAudience {
  const a = itemAudienceOf(vault), b = itemAudienceOf(item);
  if (a === "private" || b === "private") return "private";
  if (a === b) return a;
  if (a === "public") return b;
  if (b === "public") return a;
  return "friends_who_follow";
}

/** How many items nobody but the owner can see. */
export function hiddenItemCount(vault: unknown, items: ReadonlyArray<{ visibility: unknown }>): number {
  return items.filter((i) => whoSeesVaultItem(vault, i.visibility) === "private").length;
}
