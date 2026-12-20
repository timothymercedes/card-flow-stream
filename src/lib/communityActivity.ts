// Automatic Community activity (P2-06). These choices live inside the existing account-synced activity record.
// Public activity rows reuse ordinary posts; the database, not these labels, decides whether a row is visible.
export const COMMUNITY_ACTIVITY_KINDS = ["vault", "show", "seller", "achievement", "trade", "merchandise", "store_design", "pictures"] as const;
export type CommunityActivityKind = (typeof COMMUNITY_ACTIVITY_KINDS)[number];
export type CommunityActivityPreferences = { enabled: boolean; kinds: Record<CommunityActivityKind, boolean> };

export const DEFAULT_COMMUNITY_ACTIVITY: CommunityActivityPreferences = {
  enabled: true,
  kinds: { vault: true, show: true, seller: true, achievement: true, trade: true, merchandise: true, store_design: true, pictures: true },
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
  store_design: "Store design announcements",
  pictures: "Profile picture, cover photo, store logo and banner updates",
};

/** Automatic posts about a picture the member changed; the database shows each one only while that picture is public. */
export const PICTURE_ACTIVITY_KINDS = ["profile_picture", "cover_photo", "store_logo", "store_banner"] as const;
export const isPictureActivity = (kind: string | null | undefined): boolean => !!kind && (PICTURE_ACTIVITY_KINDS as readonly string[]).includes(kind);

export type CommunityActivityPost = {
  activity_kind?: string | null;
  activity_source_id?: string | null;
  activity_href?: string | null;
  activity_updated_at?: string | null;
};

/** Only server-generated local destinations are rendered as activity links. */
export function safeCommunityActivityHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  if (/^\/(vault\/discover\?owner=[A-Za-z0-9._-]+(?:&item=[0-9a-fA-F-]{36})?|shows\/[0-9a-fA-F-]{36}|seller\/[A-Za-z0-9._-]+|@[A-Za-z0-9._-]+|rewards|market\/[0-9a-fA-F-]{36})$/.test(value)) return value;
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

const VAULT_GROUP_KINDS = new Set(["vault_item", "vault_announcement"]);
export type VaultActivityGroup<P> = { anchor: P; posts: P[]; count: number; thumbs: string[]; /** The exact Vault item behind each small picture, in the same order. */ links: (string | null)[]; extra: number };
export type GroupedFeedItem<P> = { type: "post"; post: P } | { type: "vault"; group: VaultActivityGroup<P> };

/**
 * One compact announcement per member for their Public Vault activity. Every automatic Vault post of one
 * member in the list becomes a single entry at the place of the newest one, which also carries the
 * reactions and comments; nothing is deleted. At most three small pictures, the rest as a number.
 */
export function groupVaultActivity<P extends CommunityActivityPost & { id: string; user_id: string; image_url: string | null }>(posts: readonly P[]): GroupedFeedItem<P>[] {
  const out: GroupedFeedItem<P>[] = [], byOwner = new Map<string, VaultActivityGroup<P>>(), sources = new Map<string, Set<string>>();
  for (const post of posts) {
    if (!post.activity_kind || !VAULT_GROUP_KINDS.has(post.activity_kind)) { out.push({ type: "post", post }); continue; }
    let group = byOwner.get(post.user_id);
    if (!group) { group = { anchor: post, posts: [], count: 0, thumbs: [], links: [], extra: 0 }; byOwner.set(post.user_id, group); sources.set(post.user_id, new Set()); out.push({ type: "vault", group }); }
    group.posts.push(post);
    if (post.activity_kind !== "vault_item") continue;
    const seen = sources.get(post.user_id)!, key = post.activity_source_id ?? post.id;
    if (seen.has(key)) continue;
    seen.add(key); group.count += 1;
    const image = safeCommunityActivityImage(post.image_url);
    if (image && group.thumbs.length < 3 && !group.thumbs.includes(image)) { group.thumbs.push(image); group.links.push(safeCommunityActivityHref(post.activity_href)); }
  }
  for (const g of byOwner.values()) g.extra = Math.max(0, g.count - g.thumbs.length);
  return out;
}

/** The sentence of a grouped Vault announcement. Wording is for every kind of item, not only cards. */
export function vaultGroupText(name: string, count: number): string {
  if (count <= 0) return `${name} opened their Vault to the public. Check it out!`;
  return `${name} added ${count} ${count === 1 ? "item" : "items"} to their Public Vault. Check it out!`;
}

export type MerchandiseActivityGroup<P> = { anchor: P; posts: P[]; count: number; items: { image: string | null; href: string | null }[]; extra: number };
export type ProfileFeedItem<P> = GroupedFeedItem<P> | { type: "merchandise"; group: MerchandiseActivityGroup<P> };

/**
 * A profile's posts with every automatic announcement folded: Public Vault activity as above, and a member's
 * shared merchandise as one entry with at most three small pictures (each to its own listing) and the rest
 * as a number. Member-created posts are never folded. Nothing is deleted; the newest post carries engagement.
 */
export function groupProfileActivity<P extends CommunityActivityPost & { id: string; user_id: string; image_url: string | null }>(posts: readonly P[]): ProfileFeedItem<P>[] {
  const out: ProfileFeedItem<P>[] = [], byOwner = new Map<string, MerchandiseActivityGroup<P>>(), sources = new Map<string, Set<string>>();
  for (const item of groupVaultActivity(posts)) {
    if (item.type !== "post" || item.post.activity_kind !== "merchandise") { out.push(item); continue; }
    const post = item.post;
    let group = byOwner.get(post.user_id);
    if (!group) { group = { anchor: post, posts: [], count: 0, items: [], extra: 0 }; byOwner.set(post.user_id, group); sources.set(post.user_id, new Set()); out.push({ type: "merchandise", group }); }
    group.posts.push(post);
    const seen = sources.get(post.user_id)!, key = post.activity_source_id ?? post.id;
    if (seen.has(key)) continue;
    seen.add(key); group.count += 1;
    if (group.items.length < 3) group.items.push({ image: safeCommunityActivityImage(post.image_url), href: safeCommunityActivityHref(post.activity_href) });
  }
  for (const g of byOwner.values()) g.extra = Math.max(0, g.count - g.items.length);
  return out;
}

export function merchandiseGroupText(name: string, count: number): string {
  return `${name} shared ${count} new items for sale.`;
}
