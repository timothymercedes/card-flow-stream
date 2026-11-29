/** Like ownership is derived from a verified session, never from a requested viewer ID. */
export async function ownCommunityLikes(callerDb: any, userId: string, postIds: string[]): Promise<Set<string>> {
  if (!userId || !postIds.length) return new Set();
  const result = await callerDb.from("community_post_likes").select("post_id")
    .eq("user_id", userId).in("post_id", postIds.slice(0, 100));
  if (result.error) throw new Error("Activity unavailable.");
  return new Set((result.data ?? []).map((row: { post_id: string }) => row.post_id));
}