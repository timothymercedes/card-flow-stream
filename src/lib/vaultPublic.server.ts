import { recordMediaReference } from './storageMedia';
// Server-only: visitor reads of Vault items. Rows are chosen by the database's own visibility rules for the
// caller (public, followers, blocks), and only the visitor-safe columns are ever requested or returned.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { VAULT_PUBLIC_COLUMNS, buildVaultDiscovery, exactUsernamePattern, hasPrivateVaultField, toPublicVaultItem, type PublicVaultItem, type VaultDiscovery } from "./vaultPublic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

/** A database client that acts as the caller (or as a signed-out visitor), never with staff powers. */
export function callerClient(request: Request | null): { db: Db; signedIn: boolean } {
  const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Vault is unavailable.");
  const header = request?.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const userToken = token && !token.startsWith("sb_") && token !== key ? token : null;
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers);
    if (userToken) headers.set("Authorization", `Bearer ${userToken}`);
    else if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  } } });
  return { db, signedIn: !!userToken };
}

async function decorate(db: Db, rows: Record<string, unknown>[], viewerId: string | null): Promise<{ items: PublicVaultItem[]; heartsOn: boolean }> {
  const ownerIds = [...new Set(rows.map((r) => String(r["user_id"] ?? "")).filter(Boolean))];
  const listingIds = [...new Set(rows.map((r) => r["listed_listing_id"]).filter((v): v is string => typeof v === "string"))];
  const ids = rows.map((r) => String(r["id"]));
  const [names, listings, hearts] = await Promise.all([
    ownerIds.length ? db.rpc("public_profiles_by_ids", { _ids: ownerIds }) : Promise.resolve({ data: [] }),
    // An asking price is public only while the owner's own listing is open for anyone to see.
    listingIds.length ? db.from("listings").select("id,price,buy_now_price,closed_at").in("id", listingIds).is("closed_at", null) : Promise.resolve({ data: [] }),
    ids.length ? db.rpc("vault_heart_summary", { _card_ids: ids }) : Promise.resolve({ data: [], error: null }),
  ]);
  const nameOf = new Map(((names.data ?? []) as Array<{ id: string; username: string | null }>).map((p) => [p.id, p.username]));
  const ask = new Map(((listings.data ?? []) as Array<{ id: string; price: number | null; buy_now_price: number | null }>).map((l) => [l.id, Math.round(Number(l.buy_now_price ?? l.price ?? 0) * 100)]));
  const heartsOn = !(hearts as { error?: unknown }).error;
  const heartOf = new Map(((heartsOn ? (hearts.data ?? []) : []) as Array<{ card_id: string; hearts: number; mine: boolean }>).map((h) => [h.card_id, h]));
  const items = rows.map((r) => toPublicVaultItem(r, {
    ownerName: nameOf.get(String(r["user_id"])) ?? null,
    askingCents: typeof r["listed_listing_id"] === "string" ? ask.get(r["listed_listing_id"]) ?? null : null,
    hearts: heartsOn ? heartOf.get(String(r["id"]))?.hearts ?? 0 : null, hearted: !!viewerId && heartOf.get(String(r["id"]))?.mine === true,
  })).filter((i): i is PublicVaultItem => !!i);
  // Last check before anything leaves the server.
  if (hasPrivateVaultField(items)) throw new Error("Vault is unavailable.");
  return { items, heartsOn };
}

/** The most items the full Public Vault page reads at once; Home previews keep their short groups. */
export const FULL_VAULT_LIMIT = 300;

/** Public Vault items for the homepage. Always read as a signed-out visitor, so only truly public items qualify. */
export async function readVaultDiscovery(full = false): Promise<{ ok: boolean; discovery: VaultDiscovery; heartsOn: boolean }> {
  const { db } = callerClient(null);
  const { data, error } = await db.from("vault_cards").select(VAULT_PUBLIC_COLUMNS).eq("visibility", "public").eq("is_demo", false).eq("is_sold", false).order("created_at", { ascending: false }).limit(full ? FULL_VAULT_LIMIT : 120);
  if (error) return { ok: false, discovery: buildVaultDiscovery([]), heartsOn: false };
  const { items, heartsOn } = await decorate(db, (data ?? []) as unknown as Record<string, unknown>[], null);
  return { ok: true, discovery: buildVaultDiscovery(items, full ? FULL_VAULT_LIMIT : undefined), heartsOn };
}

export type ProfileVault = { ok: boolean; found: boolean; mine: boolean; signedIn: boolean; items: PublicVaultItem[]; heartsOn: boolean; wholeVaultOffers: boolean | null };

/** One member's Vault as this caller is allowed to see it. The database decides which rows; nothing private is returned. */
export async function readProfileVault(request: Request, admin: Db, username: string): Promise<ProfileVault> {
  const empty: ProfileVault = { ok: true, found: false, mine: false, signedIn: false, items: [], heartsOn: false, wholeVaultOffers: null };
  const { db, signedIn } = callerClient(request);
  const { data: owner } = await admin.from("profiles").select("id").ilike("username", exactUsernamePattern(username)).maybeSingle();
  if (!owner?.id) return { ...empty, signedIn };
  const viewer = signedIn ? (await db.auth.getUser((request.headers.get("authorization") ?? "").slice(7))).data.user?.id ?? null : null;
  const { data, error } = await db.from("vault_cards").select(VAULT_PUBLIC_COLUMNS).eq("user_id", owner.id).eq("is_sold", false).order("created_at", { ascending: false }).limit(300);
  if (error) return { ...empty, ok: false, found: true, signedIn };
  const { items, heartsOn } = await decorate(db, (data ?? []) as unknown as Record<string, unknown>[], viewer);
  const settings = await db.from("vault_offer_settings").select("whole_vault_offers").eq("user_id", owner.id).maybeSingle();
  return { ok: true, found: true, mine: viewer === owner.id, signedIn, items, heartsOn, wholeVaultOffers: settings.error ? null : settings.data?.whole_vault_offers === true };
}

export type SavedVaultItem = { id: string; name: string; imageUrl: string | null; ownerId: string; ownerName: string | null; openForTrade: boolean };

/**
 * Names and pictures for Vault items a member bookmarked. Read as a signed-out visitor, so an item its
 * owner has since made private, sold or removed simply is not returned and the bookmark shows as gone.
 */
export async function readSavedVaultItems(ids: string[]): Promise<SavedVaultItem[]> {
  if (ids.length === 0) return [];
  const { db } = callerClient(null);
  const { data, error } = await db.from("vault_cards").select("id,user_id,name,image_url,accept_trades,collection_only")
    .in("id", ids).eq("visibility", "public").eq("is_demo", false).eq("is_sold", false);
  if (error) throw new Error("Vault is unavailable.");
  const rows = (data ?? []) as Array<{ id: string; user_id: string; name: string | null; image_url: string | null; accept_trades: boolean | null; collection_only: boolean | null }>;
  const owners = [...new Set(rows.map((r) => r.user_id))];
  const names = owners.length ? await db.rpc("public_profiles_by_ids", { _ids: owners }) : { data: [] };
  const nameOf = new Map(((names.data ?? []) as Array<{ id: string; username: string | null }>).map((p) => [p.id, p.username]));
  return rows.map((r) => ({ id: r.id, name: r.name ?? "", imageUrl: r.image_url ? recordMediaReference("vault",r.id) : null, ownerId: r.user_id, ownerName: nameOf.get(r.user_id) ?? null, openForTrade: r.accept_trades === true && r.collection_only !== true }));
}
