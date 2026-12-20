import { forgetRecent, recentRead } from "./recentRead";
// Account synchronization for a member's own preferences and private bookmarks (client-safe, no imports so the
// isolated rehearsal can run this exact file against a throwaway database).
// The two tables are a release candidate (release-candidates/member-account-sync). Until the owner approves
// them, every call answers "unavailable" and the app keeps the device copy; nothing is ever reported as saved
// to the account unless the database confirmed it.
export const SYNC_KINDS = ["home_layout", "nav_layout", "saved_collections", "recent_searches", "activity", "appearance", "mgmt_shortcuts", "tours"] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];
export const SAVED_ITEM_SOURCES = ["hub", "bazaar", "vault", "trade", "post", "reel"] as const;
export type SavedItemSource = (typeof SAVED_ITEM_SOURCES)[number];
export const MAX_SYNC_BYTES = 60_000;

type Failure = { code?: string; message?: string } | null;
type Answer = Promise<{ data?: unknown; error: Failure }>;
/** The part of the database client this module uses; the real client and the rehearsal's client both fit. */
export type SyncClient = { from: (table: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** True when the answer means "these tables are not there (yet) or are closed", never a wrong value. */
export function syncUnavailable(error: Failure): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  if (code === "PGRST205" || code === "42P01") return true;
  // 42501 covers two things: the table is closed to members (unavailable) or a row was refused (a real error).
  return code === "42501" && (error.message ?? "").startsWith("permission denied");
}
export const validItemId = (id: string) => /^[A-Za-z0-9-]{1,80}$/.test(id);

export type SyncRead = { status: "ok"; payload: unknown | null } | { status: "unavailable" } | { status: "error" };
export type SyncWrite = "ok" | "unavailable" | "error";
const outcome = (error: Failure): SyncWrite => (!error ? "ok" : syncUnavailable(error) ? "unavailable" : "error");

/** The member's saved copy of one kind: null when they have none yet. */
export async function readSynced(client: SyncClient, userId: string, kind: SyncKind, fresh = false): Promise<SyncRead> {
  // Every page's frame asks for several kinds (menu layout, home layout, appearance, tours, …). They used to be
  // eight separate requests, one after another; all of a member's saved copies are now read together once and
  // shared for a few seconds. A deliberate refresh (fresh) always asks the account again, so another device's
  // change is never missed.
  if (fresh) forgetRecent(`synced:${userId}`);
  const all = await recentRead(`synced:${userId}`, 20_000, () => readAllSyncedNow(client, userId));
  if (all.status !== "ok") return all;
  return { status: "ok", payload: all.payloads[kind] ?? null };
}
type AllSynced = { status: "ok"; payloads: Record<string, unknown> } | { status: "unavailable" } | { status: "error" };
async function readAllSyncedNow(client: SyncClient, userId: string): Promise<AllSynced> {
  const { data, error } = await (client.from("member_synced_state").select("kind,payload").eq("user_id", userId) as Answer);
  if (error) return syncUnavailable(error) ? { status: "unavailable" } : { status: "error" };
  const payloads: Record<string, unknown> = {};
  for (const row of (data ?? []) as { kind?: string; payload?: unknown }[]) if (typeof row.kind === "string") payloads[row.kind] = row.payload ?? null;
  return { status: "ok", payloads };
}

export async function writeSynced(client: SyncClient, userId: string, kind: SyncKind, payload: unknown): Promise<SyncWrite> {
  if (payload === null || typeof payload !== "object" || JSON.stringify(payload).length > MAX_SYNC_BYTES) return "error";
  const { error } = await (client.from("member_synced_state").upsert({ user_id: userId, kind, payload }, { onConflict: "user_id,kind" }) as Answer);
  forgetRecent(`synced:${userId}`);
  return outcome(error);
}

export async function eraseSynced(client: SyncClient, userId: string, kind: SyncKind): Promise<SyncWrite> {
  const { error } = await (client.from("member_synced_state").delete().eq("user_id", userId).eq("kind", kind) as Answer);
  forgetRecent(`synced:${userId}`);
  return outcome(error);
}

export type SavedItemRow = { source: SavedItemSource; item_id: string; created_at: string };
export type SavedItemsRead = { status: "ok"; items: SavedItemRow[] } | { status: "unavailable" } | { status: "error" };

/** The member's private bookmarks, newest first; one division or all of them. */
export async function listSavedItems(client: SyncClient, userId: string, source?: SavedItemSource): Promise<SavedItemsRead> {
  let query = client.from("member_saved_items").select("source,item_id,created_at").eq("user_id", userId);
  if (source) query = query.eq("source", source);
  const { data, error } = await (query.order("created_at", { ascending: false }).limit(500) as Answer);
  if (error) return syncUnavailable(error) ? { status: "unavailable" } : { status: "error" };
  return { status: "ok", items: (data ?? []) as SavedItemRow[] };
}

/** Saving twice is the same as saving once. */
export async function saveItem(client: SyncClient, userId: string, source: SavedItemSource, itemId: string): Promise<SyncWrite | "full"> {
  if (!validItemId(itemId)) return "error";
  const { error } = await (client.from("member_saved_items").upsert({ user_id: userId, source, item_id: itemId }, { onConflict: "user_id,source,item_id", ignoreDuplicates: true }) as Answer);
  if (error?.message?.includes("Saved item limit reached")) return "full";
  return outcome(error);
}

export async function unsaveItem(client: SyncClient, userId: string, source: SavedItemSource, itemId: string): Promise<SyncWrite> {
  const { error } = await (client.from("member_saved_items").delete().eq("user_id", userId).eq("source", source).eq("item_id", itemId) as Answer);
  return outcome(error);
}
