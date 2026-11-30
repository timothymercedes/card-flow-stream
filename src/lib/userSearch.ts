/** Normalizes a people/store search term: trims and drops leading "@". */
export function normalizeUserQuery(q: string): string {
  return q.trim().replace(/^@+/, "").slice(0, 100);
}

/** Where a person/store suggestion should go: storefront for named stores, personal profile otherwise. */
export function userSuggestionTarget(u: { username: string; shop_name?: string | null; is_seller?: boolean | null }) {
  return u.is_seller && u.shop_name ? ({ kind: "store", username: u.username } as const) : ({ kind: "profile", username: u.username } as const);
}
