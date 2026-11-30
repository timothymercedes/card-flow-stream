/** Client-safe helpers for the staff Order Lookup. */
export const LOOKUP_ROLES = ["owner", "admin", "moderator", "support"] as const;

/** Normalizes a staff-typed order fragment ("pb-1234", " 1234 ") to safe search text, or null when too short. */
export function normalizeOrderFragment(raw: string): string | null {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return cleaned.replace(/-/g, "").length >= 4 ? cleaned : null;
}

export function canLookupOrders(roles: readonly string[]): boolean {
  return roles.some((r) => (LOOKUP_ROLES as readonly string[]).includes(r));
}
