import { supabase } from "@/integrations/supabase/client";
import { normalizeHomeLayout, type HomeLayout } from "@/lib/homeLayout";
import { normalizeNavLayout, type NavLayout } from "@/lib/navLayout";

/**
 * Account-synchronized layout (Phase 2, requirement 4). The table is a release candidate
 * (release-candidates/account-layout-preferences) and does not exist in the live database yet, so this stays off
 * until the owner approves it and VITE_ACCOUNT_LAYOUT_SYNC is set to "true"; until then layouts stay on the device.
 */
export const accountLayoutSyncOn = () => import.meta.env["VITE_ACCOUNT_LAYOUT_SYNC"] === "true";

// The generated database types do not include the candidate table yet.
type Row = { home?: unknown; navigation?: unknown };
type Table = {
  select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: Row | null; error: unknown }> } };
  upsert: (row: { user_id: string; home?: HomeLayout; navigation?: NavLayout }, o: { onConflict: string }) => Promise<{ error: unknown }>;
};
const table = () => (supabase as unknown as { from: (t: string) => Table }).from("member_layout_preferences");
const filled = (v: unknown): v is object => !!v && typeof v === "object" && Object.keys(v).length > 0;

/** The member's saved Home layout, or null when they have none; undefined when it could not be read. */
export async function readAccountHomeLayout(userId: string): Promise<HomeLayout | null | undefined> {
  const { data, error } = await table().select("home").eq("user_id", userId).maybeSingle();
  if (error) return undefined;
  return filled(data?.home) ? normalizeHomeLayout(data.home) : null;
}

export async function saveAccountHomeLayout(userId: string, layout: HomeLayout): Promise<boolean> {
  const { error } = await table().upsert({ user_id: userId, home: normalizeHomeLayout(layout) }, { onConflict: "user_id" });
  return !error;
}

/** The member's saved shortcuts and pins; same answers as the Home layout read. */
export async function readAccountNavLayout(userId: string): Promise<NavLayout | null | undefined> {
  const { data, error } = await table().select("navigation").eq("user_id", userId).maybeSingle();
  if (error) return undefined;
  return filled(data?.navigation) ? normalizeNavLayout(data.navigation) : null;
}

export async function saveAccountNavLayout(userId: string, layout: NavLayout): Promise<boolean> {
  const { error } = await table().upsert({ user_id: userId, navigation: normalizeNavLayout(layout) }, { onConflict: "user_id" });
  return !error;
}
