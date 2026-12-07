// Saving an edit to a post the member already published. One request does everything in order:
// confirm the post is the caller's own, keep the previous version for staff review, change the
// existing record (never a new one), then read it back so "saved" is only said when it is true.
import { NOT_YOUR_POST, type PostEditInput, type SavedPost } from "./postEdit";

type Row = Record<string, unknown>;
type Result<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
type Filter<T> = { eq(column: string, value: string): Filter<T>; maybeSingle(): Result<T>; select(columns: string): Filter<T> };
/** The signed-in member's own database session: the database's ownership rules still apply to every call. */
export type EditDb = { from(table: string): { select(columns: string): Filter<Row>; update(values: Row): Filter<Row>; insert(values: Row): Result<unknown> } };

const FEED = "id,user_id,caption,image_url,allow_comments,visibility,deleted_at";
const PERSONAL = "id,user_id,caption,allow_comments,audience";

export async function saveOwnPostEdit(db: EditDb, userId: string, input: PostEditInput): Promise<SavedPost> {
  const feed = input.source === "feed";
  const table = feed ? "posts" : "personal_social_posts";
  const audienceColumn = feed ? "visibility" : "audience";
  const found = await db.from(table).select(feed ? FEED : PERSONAL).eq("id", input.id).maybeSingle();
  if (found.error) throw new Error("Your post could not be loaded. Nothing was changed.");
  const post = found.data;
  if (!post || post["user_id"] !== userId || post["deleted_at"]) throw new Error(NOT_YOUR_POST);

  const caption = input.caption?.trim();
  if (caption !== undefined && !caption && !(feed && post["image_url"])) throw new Error("Write something before saving.");
  const patch: Row = {};
  if (caption !== undefined && caption !== post["caption"]) patch["caption"] = caption;
  if (input.allowComments !== undefined && input.allowComments !== post["allow_comments"]) patch["allow_comments"] = input.allowComments;
  if (input.audience !== undefined && input.audience !== post[audienceColumn]) patch[audienceColumn] = input.audience;
  const shape = (row: Row, changed: boolean): SavedPost => ({ id: String(row["id"]), caption: String(row["caption"] ?? ""), allowComments: row["allow_comments"] !== false, audience: String(row[audienceColumn] ?? ""), changed });
  if (!Object.keys(patch).length) return shape(post, false);

  // The previous wording is kept before the change, so staff review never loses a version.
  if (feed && "caption" in patch) {
    const kept = await db.from("post_edits").insert({ post_id: input.id, user_id: userId, prev_caption: post["caption"] ?? null, prev_image_url: post["image_url"] ?? null, action: "edit" });
    if (kept.error) throw new Error("Your change could not be saved. Nothing was changed.");
  }
  const saved = await db.from(table).update(patch).eq("id", input.id).eq("user_id", userId).select(feed ? FEED : PERSONAL).maybeSingle();
  if (saved.error || !saved.data) throw new Error("Your change could not be saved. Please try again.");
  for (const [key, value] of Object.entries(patch)) if (saved.data[key] !== value) throw new Error("Your change could not be confirmed. Please try again.");
  return shape(saved.data, true);
}
