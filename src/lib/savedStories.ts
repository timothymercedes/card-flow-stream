import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// Saved Stories. "Save to profile" puts a Story in one of the member's collections, so it stays on the
// profile after 24 hours for the audience chosen when it was posted (the database never widens it).
// "Keep in my private archive" is a separate choice; with both off the Story simply ends after 24 hours.

export const SAVED_COLLECTION_TITLE = "Saved Stories";

export type StorySaving = { keepInArchive: boolean; saveToProfile: boolean };
export const DEFAULT_STORY_SAVING: StorySaving = { keepInArchive: true, saveToProfile: false };

/** The private archive lists a Story while it is still live, or afterwards when the member kept it. */
export function showsInArchive(story: { expires_at: string; keep_in_archive?: boolean | null }, now = Date.now()) {
  return new Date(story.expires_at).getTime() > now || story.keep_in_archive !== false;
}

/** What happens to a Story after its 24 hours, in the member's words. */
export function storyAfterExpiry(s: StorySaving): "profile-and-archive" | "profile" | "archive" | "ends" {
  if (s.saveToProfile) return s.keepInArchive ? "profile-and-archive" : "profile";
  return s.keepInArchive ? "archive" : "ends";
}

type Db = SupabaseClient<Database>;

/** Adds the Story to the member's "Saved Stories" collection, creating the collection the first time. */
export async function saveStoryToProfile(db: Db, userId: string, storyId: string) {
  const { data: found, error: readError } = await db.from("story_highlights").select("id").eq("user_id", userId).eq("title", SAVED_COLLECTION_TITLE).order("created_at").limit(1);
  if (readError) throw readError;
  let id = found?.[0]?.id;
  if (!id) {
    const { count } = await db.from("story_highlights").select("id", { count: "exact", head: true }).eq("user_id", userId);
    const { data, error } = await db.from("story_highlights").insert({ user_id: userId, title: SAVED_COLLECTION_TITLE, cover_story_id: storyId, position: count ?? 0 }).select("id").single();
    if (error) throw error;
    id = data.id;
  }
  const { error } = await db.from("story_highlight_items").upsert({ highlight_id: id, story_id: storyId, position: Math.floor(Date.now() / 1000) % 2_000_000_000 }, { onConflict: "highlight_id,story_id" });
  if (error) throw error;
}

/** Takes the Story out of every collection of its owner (the rules only let an owner touch their own). */
export async function removeStoryFromProfile(db: Db, storyId: string) {
  const { error } = await db.from("story_highlight_items").delete().eq("story_id", storyId);
  if (error) throw error;
}

export async function setStoryArchive(db: Db, storyId: string, keep: boolean) {
  const { error } = await db.rpc("set_story_archive", { _story_id: storyId, _keep: keep });
  if (error) throw error;
}
