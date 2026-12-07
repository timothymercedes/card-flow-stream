import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { FEED_PHOTO_BUCKET } from "./feedPhoto";
import { MAX_FEED_VIDEO_BYTES, feedVideoInput, feedVideoPathOwned, type FeedVideoExtension } from "./feedVideo";
import { looksLikeVideo } from "./reelCreator";
import { retryFeedModeration } from "./feedModeration";

// Community Feed video post: a regular post with a video, not a Reel. The stored file is checked here
// before any post exists: it must be a real video within the size limit, and its preview frame goes
// through the same automatic picture check as feed photos. An allowed video is posted with the member's
// own session; when the check cannot run the post is saved as pending (only its author sees it) for staff
// review; a refused video is removed.
export const publishFeedVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => feedVideoInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!feedVideoPathOwned(data.path, userId)) throw new Error("Upload not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bucket = supabaseAdmin.storage.from(FEED_PHOTO_BUCKET);
    const refuse = async (reason: string) => { await bucket.remove([data.path]); return { ok: false as const, reason }; };

    // Only the first bytes are read: enough to know the size and that the file really is a video.
    const signed = await bucket.createSignedUrl(data.path, 60);
    if (signed.error || !signed.data?.signedUrl) throw new Error("Upload not found");
    const res = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-63" } }).catch(() => null);
    if (!res || (res.status !== 200 && res.status !== 206)) throw new Error("Upload not found");
    const head = new Uint8Array(await res.arrayBuffer()).slice(0, 64);
    const size = Number((res.headers.get("content-range") ?? "").split("/")[1] ?? res.headers.get("content-length") ?? NaN);
    if (!Number.isFinite(size) || size <= 0) return refuse("That video is empty.");
    if (size > MAX_FEED_VIDEO_BYTES) return refuse("Video must be under 20 MB. Pick a shorter clip.");
    const extension = data.path.split(".").pop() as FeedVideoExtension;
    if (!looksLikeVideo(head, extension)) return refuse("This file is not a video we can play. Choose an MP4, MOV or WebM video.");

    // No preview frame (the device could not read the video) means no check ran: the post waits for staff.
    const poster = data.poster;
    const verdict = poster
      ? await retryFeedModeration(async () => {
          const checked = await supabase.functions.invoke("moderate-image", { body: { image_url: poster } });
          return checked.error ? null : checked.data;
        })
      : { status: "pending" as const, reason: "" };
    if (verdict.status === "rejected") return refuse(verdict.reason);

    const { data: profile } = await supabase.from("profiles").select("username").eq("id", userId).maybeSingle();
    if (!profile?.username) throw new Error("Set up your profile before posting.");
    const row = { user_id: userId, username: profile.username, caption: data.caption, image_url: bucket.getPublicUrl(data.path).data.publicUrl, allow_comments: data.allowComments };
    // Same as photo posts: the id is made here and the insert asks for nothing back.
    const id = crypto.randomUUID();
    const saved = verdict.status === "approved"
      ? await supabase.from("posts").insert({ id, ...row })
      : await supabaseAdmin.from("posts").insert({ id, ...row, moderation_status: "pending" });
    if (saved.error) { console.error("feed video post failed", saved.error.code, saved.error.message); await bucket.remove([data.path]); throw new Error("Couldn't post your video. Please try again."); }
    return { ok: true as const, id, status: verdict.status };
  });
