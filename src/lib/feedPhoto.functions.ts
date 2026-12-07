import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { FEED_PHOTO_BUCKET, MAX_FEED_PHOTO_BYTES, feedPhotoInput, feedPhotoPathOwned, sniffImageMime } from "./feedPhoto";
import { bytesToBase64 } from "./storyPublish";
import { retryFeedModeration } from './feedModeration';

// Community Feed photo post: the photo is checked here before any post exists. An allowed photo
// is posted with the member's own session; when the check cannot run the post is saved as
// pending (only its author sees it) for staff review; a refused photo is removed.
export const publishFeedPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => feedPhotoInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!feedPhotoPathOwned(data.path, userId)) throw new Error("Upload not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bucket = supabaseAdmin.storage.from(FEED_PHOTO_BUCKET);
    const refuse = async (reason: string) => { await bucket.remove([data.path]); return { ok: false as const, reason }; };

    const { data: blob, error } = await bucket.download(data.path);
    if (error || !blob) throw new Error("Upload not found");
    if (blob.size > MAX_FEED_PHOTO_BYTES) return refuse("Photo must be under 8 MB.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime) return refuse("Choose a JPG, PNG or WebP photo.");

    const verdict = await retryFeedModeration(async () => {
      const res = await supabase.functions.invoke('moderate-image', { body: { image_url: `data:${mime};base64,${bytesToBase64(bytes)}` } });
      return res.error ? null : res.data;
    });
    if (verdict.status === "rejected") return refuse(verdict.reason);

    const { data: profile } = await supabase.from("profiles").select("username").eq("id", userId).maybeSingle();
    if (!profile?.username) throw new Error("Set up your profile before posting.");
    const row = { user_id: userId, username: profile.username, caption: data.caption, image_url: bucket.getPublicUrl(data.path).data.publicUrl, allow_comments: data.allowComments };
    // The post id is made here and the insert asks for nothing back: a member's insert that reads the new row
    // back is refused, because the feed's read rule cannot see a row that is still being written.
    const id = crypto.randomUUID();
    const saved = verdict.status === "approved"
      ? await supabase.from("posts").insert({ id, ...row })
      : await supabaseAdmin.from("posts").insert({ id, ...row, moderation_status: "pending" });
    if (saved.error) { console.error("feed photo post failed", saved.error.code, saved.error.message); await bucket.remove([data.path]); throw new Error("Couldn't post your photo. Please try again."); }
    return { ok: true as const, id, status: verdict.status };
  });
