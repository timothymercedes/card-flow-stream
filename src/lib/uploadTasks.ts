// What each kind of background upload does, start to finish. Every step that stores a file or
// saves a record runs once per task, so retrying or reopening the app never posts twice.
import { supabase } from "@/integrations/supabase/client";
import { confirmPersonalCover, preparePersonalMedia, removePersonalMedia } from "./personalProfileCandidate.functions";
import { savePersonalLook } from "./personalCustomization.functions";
import { publishStory } from "./storyPublish.functions";
import { publishFeedPhoto } from "./feedPhoto.functions";
import { publishFeedVideo } from "./feedVideo.functions";
import { FEED_PHOTO_BUCKET } from "./feedPhoto";
import { compressStoryImage, solidStoryImage, withTimeout } from "./storyUpload";
import { storyBackground, type StoryOverlay } from "./stories";
import { fatal, type Json, type UploadContext, type UploadTask } from "./uploadManager";
import { uploadObject } from "./uploadTransport";
import { uploads } from "./uploads";
import { beginReelPublish, cancelReelPublish, finishReelPublish } from "./reelPublish.functions";
import type { ReelBeginInput, ReelDraft, ReelExtension } from "./reelCreator";
import { reelDrafts } from "./reelDrafts";
import { blobToDataUrl } from "./reelPoster";
import { syncProfilePictureAlbum } from "@/lib/memberPhotoAlbum.functions";

type Look = { profile_layout: "classic" | "centered" | "compact"; profile_cover_position: number };
type ImagePayload = { path?: string; slot: string; replaceIds: string[]; look?: Look | null };
type StoryPart = { video: boolean; blank: boolean; overlays: StoryOverlay[]; type: string; ext: string };
type StoryPayload = { parts: StoryPart[]; caption: string | null; visibility: "public" | "followers" | "close_friends"; sequenceId: string | null; stamp: number; keepInArchive?: boolean; saveToProfile?: boolean };
type FeedPayload = { path: string; caption: string; allowComments: boolean; contentType: string };
type FilePayload = { bucket: string; path: string; contentType: string; cacheControl: string };
type ReelPayload = { begin: ReelBeginInput; contentType: string };
const payloadOf = <T,>(task: Readonly<UploadTask>) => task.payload as unknown as T;
const need = (blob: Blob | undefined) => { if (!blob) throw fatal("The file for this upload is no longer on this device. Please choose it again."); return blob; };

/** Stores the image in its profile slot, then removes the ones it replaces (new first, old after). */
async function storeProfileSlot(ctx: UploadContext, image: Blob, from: number, to: number) {
  const p = payloadOf<ImagePayload>(ctx.task);
  const binding = await ctx.step("binding", async () => {
    const b = await preparePersonalMedia({ data: { post_id: null, slot: p.slot as never, kind: "image", extension: "jpg" } });
    return { id: b.id as string, object_path: b.object_path as string };
  });
  await ctx.step("slot", async () => {
    ctx.setStatus("uploading", from);
    await uploadObject({ bucket: "personal-profile-media", path: binding.object_path, blob: image, contentType: "image/jpeg", cacheControl: "0", signal: ctx.signal, onProgress: (f) => ctx.setProgress(from + f * (to - from)) });
    return true;
  });
  if (p.slot.startsWith("cover")) await ctx.step("announced", async () => { await confirmPersonalCover({ data: { id: binding.id } }).catch(() => {}); return true; });
  ctx.setStatus("saving", to);
  for (const id of p.replaceIds) await ctx.step(`removed:${id}`, async () => { await removePersonalMedia({ data: { id, keep: p.slot.startsWith("cover") } }); return true; });
}
async function dropBinding(task: UploadTask) {
  const binding = task.steps["binding"] as { id?: string } | undefined;
  if (binding?.id) await removePersonalMedia({ data: { id: binding.id } }).catch(() => {});
}

export function registerUploadHandlers() {
  uploads.registerHandler("avatar", {
    async run(ctx) {
      const p = payloadOf<ImagePayload>(ctx.task), image = need(ctx.files["image"]), path = p.path!;
      await ctx.step("stored", async () => {
        ctx.setStatus("uploading", 0);
        await uploadObject({ bucket: "avatars", path, blob: image, contentType: "image/jpeg", signal: ctx.signal, onProgress: (f) => ctx.setProgress(f * 0.45) });
        return true;
      });
      const publicUrl = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      const verdict = await ctx.step("checked", async () => {
        ctx.setStatus("saving", 0.5);
        const { data } = await supabase.functions.invoke("moderate-image", { body: { image_url: await blobToDataUrl(image) } }).catch(() => ({ data: null }));
        return data && data.allowed === false ? { allowed: false, reason: String(data.reason || "not appropriate for a public profile") } : { allowed: true, reason: "" };
      });
      if (!verdict.allowed) { await supabase.storage.from("avatars").remove([path]); throw fatal(`This picture can't be used: ${verdict.reason}.`); }
      await storeProfileSlot(ctx, image, 0.55, 0.9);
      await ctx.step("saved", async () => {
        const saved = await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", ctx.task.userId).select("avatar_url").single();
        if (saved.error || saved.data?.avatar_url !== publicUrl) throw new Error("Your picture uploaded but could not be saved to your account.");
        return true;
      });
      // The replaced picture stays in the member's Photos and the new one is added. The picture itself is already
      // saved, so a failure here never fails the upload: Photos repeats this step the next time the member opens it.
      await syncProfilePictureAlbum().catch(() => {});
      window.dispatchEvent(new Event("pb:profile-changed"));
      return "Your profile picture has been saved.";
    },
    async cleanup(task) {
      if (task.steps["saved"]) return;
      const p = payloadOf<ImagePayload>(task);
      if (p.path) await supabase.storage.from("avatars").remove([p.path]);
      await dropBinding(task);
    },
  });

  uploads.registerHandler("cover", {
    async run(ctx) {
      const p = payloadOf<ImagePayload>(ctx.task);
      await storeProfileSlot(ctx, need(ctx.files["image"]), 0, 0.9);
      if (p.look) { const look = p.look; await ctx.step("look", async () => { await savePersonalLook({ data: look }); return true; }); }
      return "Your cover photo has finished uploading.";
    },
    async cleanup(task) { if (!Object.keys(task.steps).some((k) => k.startsWith("removed:"))) await dropBinding(task); },
  });

  uploads.registerHandler("story", {
    async run(ctx) {
      const p = payloadOf<StoryPayload>(ctx.task), userId = ctx.task.userId, total = p.parts.length;
      let posted = 0, pending = 0, blocked = 0, reason = "";
      for (let i = 0; i < total; i++) {
        const part = p.parts[i]!; const span = (f: number) => (i + f) / total;
        const path = `${userId}/${p.stamp}-${i}.${part.ext}`;
        await ctx.step(`stored:${i}`, async () => {
          ctx.setStatus("preparing", span(0));
          const blob = part.blank ? await solidStoryImage(storyBackground(part.overlays)) : part.video ? need(ctx.files[`part${i}`]) : (await compressStoryImage(need(ctx.files[`part${i}`]) as File)).blob;
          ctx.setStatus("uploading", span(0));
          await uploadObject({ bucket: "stories", path, blob, contentType: part.type, signal: ctx.signal, onProgress: (f) => ctx.setProgress(span(f * 0.8)) });
          return true;
        });
        const triedBefore = ctx.task.steps[`tried:${i}`] !== undefined;
        const result = await ctx.step(`published:${i}`, async () => {
          ctx.setStatus("saving", span(0.85));
          // If an earlier try reached the server before the connection dropped, do not post it twice.
          if (triedBefore) {
            const { data: already } = await supabase.from("stories").select("id,moderation_status").eq("user_id", userId).eq("image_url", path).maybeSingle();
            if (already) return { ok: true, status: already.moderation_status === "pending" ? "pending" : "approved", reason: "" };
          }
          await ctx.step(`tried:${i}`, async () => true);
          const res = await withTimeout(publishStory({ data: { path, caption: i === 0 ? p.caption : null, visibility: p.visibility, mediaType: part.video ? "video" : "image", sequenceId: p.sequenceId, overlays: part.overlays, keepInArchive: p.keepInArchive !== false, saveToProfile: p.saveToProfile === true } }), 90_000, "Publishing took too long.");
          if (!res.ok) { await supabase.storage.from("stories").remove([path]); return { ok: false, status: "blocked", reason: String(res.reason || "inappropriate content") }; }
          return { ok: true, status: String(res.status), reason: "" };
        });
        if (!result.ok) { blocked++; reason = result.reason; } else { posted++; if (result.status === "pending") pending++; }
      }
      if (!posted) throw fatal(`Your Story was not published: ${reason || "it is not allowed"}.`);
      if (pending) return "Your Story is uploaded and will show once review finishes.";
      return blocked ? `Your Story has been published (${blocked} part${blocked > 1 ? "s" : ""} not allowed).` : "Your Story has been published.";
    },
    async cleanup(task) {
      const p = payloadOf<StoryPayload>(task);
      const loose = p.parts.map((part, i) => (task.steps[`stored:${i}`] && !task.steps[`tried:${i}`] ? `${task.userId}/${p.stamp}-${i}.${part.ext}` : null)).filter((x): x is string => !!x);
      if (loose.length) await supabase.storage.from("stories").remove(loose);
    },
  });

  uploads.registerHandler("feed-photo", {
    async run(ctx) {
      const p = payloadOf<FeedPayload>(ctx.task);
      await ctx.step("stored", async () => {
        ctx.setStatus("uploading", 0);
        await uploadObject({ bucket: FEED_PHOTO_BUCKET, path: p.path, blob: need(ctx.files["photo"]), contentType: p.contentType, signal: ctx.signal, onProgress: (f) => ctx.setProgress(f * 0.8) });
        return true;
      });
      const triedBefore = ctx.task.steps["tried"] !== undefined;
      const result = await ctx.step("published", async () => {
        ctx.setStatus("saving", 0.85);
        if (triedBefore) {
          const url = supabase.storage.from(FEED_PHOTO_BUCKET).getPublicUrl(p.path).data.publicUrl;
          const { data: already } = await supabase.from("posts").select("id").eq("user_id", ctx.task.userId).eq("image_url", url).maybeSingle();
          if (already) return { ok: true, status: "approved", reason: "" };
        }
        await ctx.step("tried", async () => true);
        const res = await publishFeedPhoto({ data: { path: p.path, caption: p.caption, allowComments: p.allowComments } });
        return res.ok ? { ok: true, status: String(res.status), reason: "" } : { ok: false, status: "refused", reason: String(res.reason) };
      });
      if (!result.ok) throw fatal(`Photo not posted: ${result.reason}`);
      window.dispatchEvent(new Event("community-posts-changed"));
      return result.status === "pending" ? "Your post is uploaded. Others will see it once the photo is reviewed." : "Your photo has been posted.";
    },
    async cleanup(task) { if (!task.steps["tried"]) await supabase.storage.from(FEED_PHOTO_BUCKET).remove([payloadOf<FeedPayload>(task).path]); },
  });

  // A regular video post in the Community Feed (not a Reel): stored first, then checked and posted by the server.
  uploads.registerHandler("feed-video", {
    async run(ctx) {
      const p = payloadOf<FeedPayload>(ctx.task);
      await ctx.step("stored", async () => {
        ctx.setStatus("uploading", 0);
        await uploadObject({ bucket: FEED_PHOTO_BUCKET, path: p.path, blob: need(ctx.files["video"]), contentType: p.contentType, signal: ctx.signal, onProgress: (f) => ctx.setProgress(f * 0.85) });
        return true;
      });
      const triedBefore = ctx.task.steps["tried"] !== undefined;
      const result = await ctx.step("published", async () => {
        ctx.setStatus("saving", 0.9);
        if (triedBefore) {
          const url = supabase.storage.from(FEED_PHOTO_BUCKET).getPublicUrl(p.path).data.publicUrl;
          const { data: already } = await supabase.from("posts").select("id").eq("user_id", ctx.task.userId).eq("image_url", url).maybeSingle();
          if (already) return { ok: true, status: "approved", reason: "" };
        }
        await ctx.step("tried", async () => true);
        const frame = ctx.files["poster"];
        const poster = frame ? await blobToDataUrl(frame).catch(() => null) : null;
        const res = await publishFeedVideo({ data: { path: p.path, caption: p.caption, allowComments: p.allowComments, poster: poster && poster.length <= 400_000 && poster.startsWith("data:image/jpeg;base64,") ? poster : null } });
        return res.ok ? { ok: true, status: String(res.status), reason: "" } : { ok: false, status: "refused", reason: String(res.reason) };
      });
      if (!result.ok) throw fatal(`Video not posted: ${result.reason}`);
      window.dispatchEvent(new Event("community-posts-changed"));
      return result.status === "pending" ? "Your video is uploaded. Others will see it once it is reviewed." : "Your video has been posted.";
    },
    async cleanup(task) { if (!task.steps["tried"]) await supabase.storage.from(FEED_PHOTO_BUCKET).remove([payloadOf<FeedPayload>(task).path]); },
  });

  // A Reel: the video is stored first, then the Reel is published. Its draft stays on this device until that succeeds.
  uploads.registerHandler("reel", {
    async run(ctx) {
      const p = payloadOf<ReelPayload>(ctx.task);
      const begun = await ctx.step("begun", async () => {
        ctx.setStatus("preparing", 0);
        const res = await beginReelPublish({ data: p.begin });
        if (!res.ok) throw fatal(res.reason);
        return { object_path: res.object_path };
      });
      await ctx.step("stored", async () => {
        ctx.setStatus("uploading", 0.05);
        await uploadObject({ bucket: "personal-profile-media", path: begun.object_path, blob: need(ctx.files["video"]), contentType: p.contentType, cacheControl: "0", signal: ctx.signal, onProgress: (f) => ctx.setProgress(0.05 + f * 0.85) });
        return true;
      });
      await ctx.step("published", async () => {
        ctx.setStatus("saving", 0.92);
        const frame = ctx.files["poster"];
        const poster = frame ? await blobToDataUrl(frame).catch(() => null) : null;
        const res = await finishReelPublish({ data: { ...p.begin, poster: poster && poster.length <= 400_000 && poster.startsWith("data:image/jpeg;base64,") ? poster : null } });
        if (!res.ok) throw res.retry ? new Error(res.reason) : fatal(res.reason);
        return { post_id: res.post_id };
      });
      // Published for certain: only now is the draft removed from this device.
      await reelDrafts.remove(ctx.task.userId, p.begin.draft_id).catch(() => {});
      window.dispatchEvent(new Event("pb:reels-changed"));
      return "Your Reel has been published.";
    },
    async cleanup(task) {
      if (!task.steps["published"]) await cancelReelPublish({ data: { draft_id: payloadOf<ReelPayload>(task).begin.draft_id } }).catch(() => {});
    },
  });

  // A single file for a form that is still open on its page (product photos, attachments, store media).
  uploads.registerHandler("file", {
    async run(ctx) {
      const p = payloadOf<FilePayload>(ctx.task);
      ctx.setStatus("uploading", 0);
      await uploadObject({ bucket: p.bucket, path: p.path, blob: need(ctx.files["file"]), contentType: p.contentType, cacheControl: p.cacheControl, signal: ctx.signal, onProgress: ctx.setProgress });
    },
    async cleanup(task) { const p = payloadOf<FilePayload>(task); await supabase.storage.from(p.bucket).remove([p.path]); },
  });
}

async function memberId() {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error("Sign in to upload.");
  return id;
}

export function queueProfilePicture(o: { userId: string; image: Blob; replaceIds: string[] }) {
  return uploads.enqueue({ userId: o.userId, kind: "avatar", label: "Profile picture", fileName: "profile-picture.jpg", files: { image: o.image },
    payload: { path: `${o.userId}/avatar-${Date.now()}.jpg`, slot: "avatar", replaceIds: o.replaceIds }, dedupeKey: `avatar:${o.userId}`, replaceActive: true });
}
export function queueCoverPhoto(o: { userId: string; image: Blob; slot: string; replaceIds: string[]; look: Look | null }) {
  return uploads.enqueue({ userId: o.userId, kind: "cover", label: "Cover photo", fileName: "cover-photo.jpg", files: { image: o.image },
    payload: { slot: o.slot, replaceIds: o.replaceIds, look: o.look }, dedupeKey: `cover:${o.userId}:${o.slot}`, replaceActive: true });
}
export function queueStory(o: { userId: string; parts: Array<{ file: File | null; video: boolean; blank: boolean; overlays: StoryOverlay[] }>; caption: string | null; visibility: StoryPayload["visibility"]; sequenceId: string | null; dedupeKey: string; keepInArchive?: boolean; saveToProfile?: boolean }) {
  const files: Record<string, Blob> = {};
  const parts: StoryPart[] = o.parts.map((part, i) => {
    if (part.file) files[`part${i}`] = part.file;
    const original = (part.file?.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (part.video) return { video: true, blank: false, overlays: part.overlays, type: part.file?.type || "video/mp4", ext: original || "mp4" };
    // Photos are shrunk to JPEG before upload; animated GIFs are kept as they are.
    const gif = part.file?.type === "image/gif";
    return { video: false, blank: part.blank, overlays: part.overlays, type: gif ? "image/gif" : "image/jpeg", ext: gif ? "gif" : "jpg" };
  });
  const first = o.parts[0]?.file;
  return uploads.enqueue({ userId: o.userId, kind: "story", label: parts.length > 1 ? `Story (${parts.length} parts)` : "Story", fileName: first?.name ?? null, files,
    payload: { parts, caption: o.caption, visibility: o.visibility, sequenceId: o.sequenceId, stamp: Date.now(), keepInArchive: o.keepInArchive !== false, saveToProfile: o.saveToProfile === true } as unknown as Json, dedupeKey: o.dedupeKey });
}
export function queueFeedPhoto(o: { userId: string; photo: File; path: string; caption: string; allowComments: boolean }) {
  return uploads.enqueue({ userId: o.userId, kind: "feed-photo", label: "Feed post", fileName: o.photo.name, files: { photo: o.photo },
    payload: { path: o.path, caption: o.caption, allowComments: o.allowComments, contentType: o.photo.type }, dedupeKey: `feed:${o.userId}:${o.photo.name}:${o.photo.size}:${o.caption}` });
}

export function queueFeedVideo(o: { userId: string; video: File; poster: Blob | null; path: string; caption: string; allowComments: boolean }) {
  return uploads.enqueue({ userId: o.userId, kind: "feed-video", label: "Feed video", fileName: o.video.name, files: o.poster ? { video: o.video, poster: o.poster } : { video: o.video },
    payload: { path: o.path, caption: o.caption, allowComments: o.allowComments, contentType: (o.video.type.split(";")[0] ?? "").trim() }, dedupeKey: `feed-video:${o.userId}:${o.video.name}:${o.video.size}:${o.caption}` });
}

export const reelUploadKey = (draftId: string) => `reel:${draftId}`;
/** Publishes one draft. Asking again while it is still uploading returns the same upload, never a second one. */
export function queueReel(o: { userId: string; draftId: string; video: Blob; videoName: string | null; poster: Blob | null; draft: ReelDraft; extension: ReelExtension }) {
  // An earlier failed try for this same Reel is cleared from the list, so it does not keep asking for attention.
  for (const t of uploads.getTasks()) if (t.dedupeKey === reelUploadKey(o.draftId) && t.userId === o.userId && t.status === "failed") uploads.dismiss(t.id);
  return uploads.enqueue({ userId: o.userId, kind: "reel", label: "Reel", fileName: o.videoName, files: o.poster ? { video: o.video, poster: o.poster } : { video: o.video },
    payload: { begin: { ...o.draft, draft_id: o.draftId, extension: o.extension }, contentType: o.video.type.split(";")[0]!.trim() } as unknown as Json,
    dedupeKey: reelUploadKey(o.draftId) });
}

/**
 * Drop-in for `supabase.storage.from(bucket).upload(...)` on forms that stay open: the file goes through
 * the shared queue (progress, automatic retries, cancel) and the result has the same `{ error }` shape.
 */
export async function managedStorageUpload(bucket: string, path: string, blob: Blob, o: { contentType?: string; cacheControl?: string; label: string }): Promise<{ error: { message: string } | null }> {
  try {
    const userId = await memberId();
    const id = uploads.enqueue({ userId, kind: "file", label: o.label, fileName: blob instanceof File ? blob.name : null, files: { file: blob }, persist: false, quiet: true,
      payload: { bucket, path, contentType: (o.contentType || blob.type || "application/octet-stream").split(";")[0]!.trim(), cacheControl: o.cacheControl ?? "3600" }, dedupeKey: `file:${bucket}:${path}` });
    await uploads.whenDone(id);
    return { error: null };
  } catch (e) { return { error: { message: e instanceof Error ? e.message : "Upload failed" } }; }
}
