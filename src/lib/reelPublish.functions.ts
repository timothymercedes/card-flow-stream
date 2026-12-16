import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { reelBeginInput, reelFinishInput } from "./reelCreator";
import { REEL_BUCKET, beginReel, cancelReel, deleteReel, finishReel, identityUsername, type ReelBeginResult, type ReelFinishResult, type ReelPorts, type ReelStepResult } from "./reelPublish.server";
import { retryFeedModeration } from "./feedModeration";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;
/** Every read and write runs as the signed-in member, so the database's own-content rules still decide. */
async function ports(db: Db, userId: string): Promise<ReelPorts> {
  return {
    async ensureIdentity() {
      const found = await db.from("personal_social_identities").select("user_id").eq("user_id", userId).maybeSingle();
      if (found.error) return false;
      if (found.data) return true;
      const profile = await db.from("profiles").select("username").eq("id", userId).maybeSingle();
      if (profile.error || !profile.data?.username) return false;
      // Same starting point visitors already get for a profile that was never customised: public basics.
      for (let attempt = 0; attempt < 2; attempt++) {
        const made = await db.from("personal_social_identities").insert({ user_id: userId, username: identityUsername(profile.data.username, userId, attempt), display_name: String(profile.data.username).slice(0, 100), bio: "", audience: "public" }).select("user_id").maybeSingle();
        if (!made.error) return true;
        if (made.error.code !== "23505") return false;
        const again = await db.from("personal_social_identities").select("user_id").eq("user_id", userId).maybeSingle();
        if (again.data) return true;
      }
      return false;
    },
    async stored(path) {
      // The file is checked with the server's own access, by its exact server-built name inside this member's folder.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const signed = await supabaseAdmin.storage.from(REEL_BUCKET).createSignedUrl(path, 60);
      if (signed.error || !signed.data?.signedUrl) return null;
      const res = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-63" } }).catch(() => null);
      if (!res || (res.status !== 200 && res.status !== 206)) return null;
      const head = new Uint8Array(await res.arrayBuffer()).slice(0, 64);
      const total = Number((res.headers.get("content-range") ?? "").split("/")[1] ?? res.headers.get("content-length") ?? NaN);
      return { size: Number.isFinite(total) ? total : head.length, head };
    },
    async findPost(id) {
      const r = await db.from("personal_social_posts").select("audience").eq("id", id).eq("user_id", userId).maybeSingle();
      if (r.error) throw new Error("Your Reel could not be checked. Please try again.");
      return r.data ? { audience: String(r.data.audience) } : null;
    },
    async insertPost(row) {
      const r = await db.from("personal_social_posts").insert({ id: row.id, user_id: userId, caption: row.caption, audience: "only_me", allow_comments: row.allow_comments }).select("id").maybeSingle();
      return !r.error && !!r.data;
    },
    async findMedia(postId) {
      const r = await db.from("personal_social_media").select("id,object_path").eq("post_id", postId).eq("user_id", userId).eq("slot", "post").eq("kind", "video").limit(1).maybeSingle();
      if (r.error) throw new Error("Your Reel could not be checked. Please try again.");
      return r.data ? { id: String(r.data.id), object_path: String(r.data.object_path) } : null;
    },
    async insertMedia(row) {
      const r = await db.from("personal_social_media").insert({ user_id: userId, post_id: row.post_id, slot: "post", kind: "video", object_path: row.object_path }).select("id,object_path").maybeSingle();
      return r.error || !r.data ? null : { id: String(r.data.id), object_path: String(r.data.object_path) };
    },
    async setAudience(id, audience) {
      const r = await db.from("personal_social_posts").update({ audience }).eq("id", id).eq("user_id", userId).select("audience").maybeSingle();
      return !r.error && r.data?.audience === audience;
    },
    async deletePost(id) {
      const r = await db.from("personal_social_posts").delete().eq("id", id).eq("user_id", userId).select("id");
      return !r.error;
    },
    async removeObjects(paths) {
      const r = await db.storage.from(REEL_BUCKET).remove(paths);
      return !r.error;
    },
    async storePoster(path, image) {
      // Server-built name inside this member's own folder; the picture has already passed the content check.
      if (!path.startsWith(`${userId}/`)) return false;
      const bytes = Uint8Array.from(atob(image.slice(image.indexOf(",") + 1)), (c) => c.charCodeAt(0));
      // Only real JPEG bytes are stored, since the preview is always served as image/jpeg.
      if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return false;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const saved = await supabaseAdmin.storage.from(REEL_BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      return !saved.error;
    },
    async checkPoster(image) {
      const verdict = await retryFeedModeration(async () => {
        const res = await db.functions.invoke("moderate-image", { body: { image_url: image } });
        return res.error ? null : res.data;
      });
      // Only a clear refusal stops a Reel. When the check cannot run, the Reel is still published: nothing waits for a person.
      return { refused: verdict.status === "rejected" ? verdict.reason : null };
    },
  };
}

/** Names the place this Reel's video is stored. Nothing is saved yet, so a failed upload leaves no post behind. */
export const beginReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => reelBeginInput.parse(input))
  .handler(async ({ data, context }): Promise<ReelBeginResult> => beginReel(await ports(context.supabase as unknown as Db, context.userId), context.userId, data));

/** Publishes the Reel once its video is stored and passes the content rules. Repeating it never posts twice. */
export const finishReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => reelFinishInput.parse(input))
  .handler(async ({ data, context }): Promise<ReelFinishResult> => {
    try { return await finishReel(await ports(context.supabase as unknown as Db, context.userId), context.userId, data); }
    catch (e) { return { ok: false, reason: e instanceof Error ? e.message : "Your Reel could not be saved. Please try again.", retry: true }; }
  });

/** Removes the file of an upload that was cancelled before publishing. */
export const cancelReelPublish = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ draft_id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }): Promise<ReelStepResult> => {
    try { return await cancelReel(await ports(context.supabase as unknown as Db, context.userId), context.userId, data.draft_id); }
    catch { return { ok: false, reason: "The unfinished upload could not be removed." }; }
  });

/** Deletes the member's own published Reel: its video and its post, everywhere it showed. */
export const deleteReelPost = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ post_id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }): Promise<ReelStepResult> => {
    try { return await deleteReel(await ports(context.supabase as unknown as Db, context.userId), data.post_id); }
    catch { return { ok: false, reason: "The Reel could not be removed. Please try again." }; }
  });

/** Who can see the member's profile. A Reel is never shown more widely than its creator's profile. */
export const getReelProfileAudience = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ audience: string | null }> => {
    const r = await context.supabase.from("personal_social_identities").select("audience").eq("user_id", context.userId).maybeSingle();
    return { audience: r.error || !r.data ? null : String(r.data.audience) };
  });
