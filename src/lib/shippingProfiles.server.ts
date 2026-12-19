// Server-only reads and writes of a seller's saved shipping profiles.
// The table is added only after the Owner approves the database change (release-candidates/smart-shipping);
// until then every read answers "not installed" and nothing is saved.
import { normalizeAssignments, normalizeProfiles, PROFILE_LIMIT, type ProfileAssignments, type ShippingProfile } from "./smartShipping";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (table: string) => any };
export type ShippingProfilesState = { installed: boolean; profiles: ShippingProfile[]; assignments: ProfileAssignments; version: number | null };
const notInstalled = (e: { code?: string } | null) => e?.code === "PGRST205" || e?.code === "42P01" || e?.code === "PGRST204" || e?.code === "42501";
const EMPTY: ProfileAssignments = { storeDefault: null, categories: {} };

/** Read with the seller's own client, so the database's owner-only rule applies. */
export async function loadShippingProfiles(db: Db, sellerId: string): Promise<ShippingProfilesState> {
  const res = await db.from("seller_shipping_profiles").select("profiles,assignments,version").eq("seller_id", sellerId).maybeSingle();
  if (res.error) {
    if (notInstalled(res.error)) return { installed: false, profiles: [], assignments: EMPTY, version: null };
    throw new Error("Shipping profiles could not be loaded.");
  }
  const profiles = normalizeProfiles(res.data?.profiles);
  return { installed: true, profiles, assignments: normalizeAssignments(res.data?.assignments, profiles.map((p) => p.id)), version: res.data ? Number(res.data.version) : null };
}

export type SaveProfilesResult = { ok: true; profiles: ShippingProfile[]; assignments: ProfileAssignments } | { ok: false; reason: "invalid" | "too_many" | "not_installed" };
/** Saved with the server's client because browsers cannot write this table; the seller is always the verified caller. */
export async function saveShippingProfiles(admin: Db, sellerId: string, input: { profiles: unknown; assignments: unknown }): Promise<SaveProfilesResult> {
  if (!Array.isArray(input.profiles)) return { ok: false, reason: "invalid" };
  if (input.profiles.length > PROFILE_LIMIT) return { ok: false, reason: "too_many" };
  const profiles = normalizeProfiles(input.profiles);
  // One unusable profile refuses the whole save, so nothing is silently dropped.
  if (profiles.length !== input.profiles.length) return { ok: false, reason: "invalid" };
  const assignments = normalizeAssignments(input.assignments, profiles.map((p) => p.id));
  const { error } = await admin.from("seller_shipping_profiles").upsert({ seller_id: sellerId, profiles, assignments }, { onConflict: "seller_id" });
  if (error) {
    if (notInstalled(error)) return { ok: false, reason: "not_installed" };
    throw new Error("Shipping profiles could not be saved.");
  }
  return { ok: true, profiles, assignments };
}
