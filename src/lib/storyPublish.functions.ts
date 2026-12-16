import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { saveStoryToProfile } from "./savedStories";
import { storyPublishInput, storyPathOwned, storyVerdict, bytesToBase64, MAX_STORY_IMAGE_BYTES } from "./storyPublish";

// Server-side story publishing: the image check runs here, the row is inserted with the
// caller's own session (RLS + the database forces "pending"), and only this trusted path
// marks it approved. Submitters can never choose their own moderation outcome.
export const publishStory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => storyPublishInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!storyPathOwned(data.path, userId)) throw new Error("Upload not found");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let check: unknown = null;
    if (data.mediaType === "image") {
      const { data: blob, error } = await supabaseAdmin.storage.from("stories").download(data.path);
      if (error || !blob) throw new Error("Upload not found");
      if (blob.size > MAX_STORY_IMAGE_BYTES) throw new Error("Image is too large");
      const mime = blob.type?.startsWith("image/") ? blob.type : "image/jpeg";
      const image = `data:${mime};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`;
      const res = await supabase.functions.invoke("moderate-image", { body: { image_url: image } }).catch(() => null);
      if (res && !res.error) check = res.data;
      else console.error("story moderation unavailable");
    }
    const verdict = storyVerdict(data.mediaType, check);
    if (verdict.status === "rejected") return { ok: false as const, reason: verdict.reason };

    const { data: profile } = await supabase.from("profiles").select("username,avatar_url").eq("id", userId).maybeSingle();
    const { data: row, error } = await supabase.from("stories").insert({
      user_id: userId, username: profile?.username ?? "", avatar_url: profile?.avatar_url ?? null, image_url: data.path,
      caption: data.caption, visibility: data.visibility, media_type: data.mediaType,
      sequence_id: data.sequenceId, overlays: data.overlays as never,
      keep_in_archive: data.keepInArchive !== false,
    }).select("id").single();
    if (error || !row) throw new Error("Couldn't post story");

    // Saving to the profile uses the member's own session, so the collection rules apply; a failure here
    // never undoes the published Story (it can be saved again from the archive).
    if (data.saveToProfile) await saveStoryToProfile(supabase, userId, row.id).catch(() => console.error("story saved-to-profile step failed"));

    if (data.mediaType === "image" && verdict.status === "approved") {
      const { error: upErr } = await supabaseAdmin.from("stories")
        .update({ moderation_status: "approved", moderation_category: verdict.category })
        .eq("id", row.id).eq("user_id", userId).eq("moderation_status", "pending");
      if (upErr) return { ok: true as const, id: row.id, status: "pending" as const };
    }
    return { ok: true as const, id: row.id, status: data.mediaType === "video" ? "pending" as const : verdict.status };
  });
