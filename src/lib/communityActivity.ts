// Automatic Community activity (P2-06). These choices live inside the existing account-synced activity record.
// Public activity rows reuse ordinary posts; the database, not these labels, decides whether a row is visible.
export const COMMUNITY_ACTIVITY_KINDS = ["vault", "show", "seller", "achievement", "trade", "merchandise"] as const;
export type CommunityActivityKind = (typeof COMMUNITY_ACTIVITY_KINDS)[number];
export type CommunityActivityPreferences = { enabled: boolean; kinds: Record<CommunityActivityKind, boolean> };

export const DEFAULT_COMMUNITY_ACTIVITY: CommunityActivityPreferences = {
  enabled: true,
  kinds: { vault: true, show: true, seller: true, achievement: true, trade: true, merchandise: true },
};

export function normalizeCommunityActivity(value: unknown): CommunityActivityPreferences {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const saved = row["kinds"] && typeof row["kinds"] === "object" ? row["kinds"] as Record<string, unknown> : {};
  return {
    enabled: row["enabled"] !== false,
    kinds: Object.fromEntries(COMMUNITY_ACTIVITY_KINDS.map(kind => [kind, saved[kind] !== false])) as Record<CommunityActivityKind, boolean>,
  };
}

export function communityActivityAllowed(value: unknown, kind: CommunityActivityKind): boolean {
  const preferences = normalizeCommunityActivity(value);
  return preferences.enabled && preferences.kinds[kind];
}

export const COMMUNITY_ACTIVITY_LABELS: Record<CommunityActivityKind, string> = {
  vault: "Public Vault announcements and items",
  show: "Scheduled shows",
  seller: "New seller stores",
  achievement: "Eligible achievements",
  trade: "Items available for trade",
  merchandise: "Newly shared public merchandise",
};

export type CommunityActivityPost = {
  activity_kind?: string | null;
  activity_source_id?: string | null;
  activity_href?: string | null;
  activity_updated_at?: string | null;
};

/** Only server-generated local destinations are rendered as activity links. */
export function safeCommunityActivityHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  if (/^\/(vault\/discover\?owner=[A-Za-z0-9._-]+(?:&item=[0-9a-fA-F-]{36})?|shows\/[0-9a-fA-F-]{36}|seller\/[A-Za-z0-9._-]+|rewards|market\/[0-9a-fA-F-]{36})$/.test(value)) return value;
  return null;
}

export function safeCommunityActivityImage(value: unknown): string | null {
  return typeof value === "string" && value.length <= 2000 && /^https:\/\//.test(value) ? value : null;
}

/** Missing activity columns mean the release candidate is not applied; every other read failure stays an error. */
export function communityActivitySchemaMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return (error.code === "42703" || error.code === "PGRST204") && /activity_(kind|source_id|href|updated_at)/.test(message);
}
