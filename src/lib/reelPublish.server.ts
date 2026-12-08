// Publishing a Reel. Members publish at once: there is no approval step and no closed switch here, and one
// must never be added (owner policy, Dec 7 2026). What is enforced is the content rules: a PG-13 / R rating
// is required, the stored file must be a real video within the size limit, and the automatic picture check
// used for Stories and Feed photos is applied to the Reel's preview frame.
// The Reel becomes a post only after its video is stored, so a half-finished upload is never a Reel.
import { REEL_EXTENSIONS, REEL_MAX_BYTES, REEL_RATINGS, composeReelCaption, looksLikeVideo, reelObjectPath, reelPosterPath, type ReelBeginInput, type ReelFinishInput } from "./reelCreator";

export const REEL_BUCKET = "personal-profile-media";
export type ReelPorts = {
  /** Makes sure the member has a profile identity, which every viewer check needs. */
  ensureIdentity(): Promise<boolean>;
  stored(path: string): Promise<{ size: number; head: Uint8Array } | null>;
  findPost(id: string): Promise<{ audience: string } | null>;
  insertPost(row: { id: string; caption: string; allow_comments: boolean }): Promise<boolean>;
  findMedia(postId: string): Promise<{ id: string; object_path: string } | null>;
  insertMedia(row: { post_id: string; object_path: string }): Promise<{ id: string; object_path: string } | null>;
  setAudience(id: string, audience: string): Promise<boolean>;
  deletePost(id: string): Promise<boolean>;
  removeObjects(paths: string[]): Promise<boolean>;
  /** The automatic picture check; a reason means the frame breaks the content rules. */
  checkPoster(image: string): Promise<{ refused: string | null }>;
  /** Keeps the checked preview picture beside the video, so showing a Reel never depends on a device playing its format. */
  storePoster(path: string, image: string): Promise<boolean>;
};
export type ReelBeginResult = { ok: true; object_path: string } | { ok: false; reason: string };
/** `retry` is true when trying the same step again can succeed (a dropped connection, a busy database). */
export type ReelFinishResult = { ok: true; post_id: string; media_id: string } | { ok: false; reason: string; retry: boolean };
export type ReelStepResult = { ok: true } | { ok: false; reason: string };
const refuse = (reason: string, retry = false) => ({ ok: false as const, reason, retry });

export async function beginReel(ports: ReelPorts, userId: string, input: ReelBeginInput): Promise<ReelBeginResult> {
  if (!(await ports.ensureIdentity())) return { ok: false, reason: "Your profile could not be prepared for posting. Open your profile once, then try again." };
  return { ok: true, object_path: reelObjectPath(userId, input) };
}

export async function finishReel(ports: ReelPorts, userId: string, input: ReelFinishInput): Promise<ReelFinishResult> {
  const id = input.draft_id, path = reelObjectPath(userId, input);
  const existing = await ports.findPost(id);
  if (!existing) {
    const file = await ports.stored(path);
    if (!file) return refuse("Your video did not finish uploading, so nothing was published. Your draft is saved: open My Drafts and publish it again.");
    if (file.size === 0 || file.size > REEL_MAX_BYTES || !looksLikeVideo(file.head, input.extension)) {
      await ports.removeObjects([path]);
      return refuse(file.size > REEL_MAX_BYTES ? "This video is over the 20 MB limit. Pick a shorter clip." : "This file is not a video we can play. Choose an MP4, MOV or WebM video.");
    }
    if (input.poster) {
      const check = await ports.checkPoster(input.poster);
      if (check.refused) { await ports.removeObjects([path]); return refuse(`This video can't be published: ${check.refused}.`); }
    }
    // Private until the video is attached, so nobody ever sees a Reel without its video.
    if (!(await ports.insertPost({ id, caption: composeReelCaption(input), allow_comments: input.allow_comments }))) return refuse("Your Reel could not be saved. Please try again.", true);
  }
  let media = await ports.findMedia(id);
  if (!media) media = await ports.insertMedia({ post_id: id, object_path: path });
  if (!media) { if (!existing) await ports.deletePost(id); return refuse("Your Reel could not be saved. Please try again.", true); }
  if (media.object_path !== path) return refuse("This Reel was already published. Start a new Reel to post again.");
  // Stored only after the picture passed the content check above. A failed save never stops the Reel: it then shows its stand-in picture.
  const posterPath = reelPosterPath(path);
  if (!existing && input.poster && posterPath) await ports.storePoster(posterPath, input.poster).catch(() => false);
  if ((existing?.audience ?? "only_me") !== input.audience && (!existing || existing.audience === "only_me")) {
    if (!(await ports.setAudience(id, input.audience))) return refuse("Your Reel was saved but could not be shared yet. Please try again.", true);
  }
  return { ok: true, post_id: id, media_id: media.id };
}

/** A cancelled upload leaves nothing behind. A Reel that is already published is never touched here. */
export async function cancelReel(ports: ReelPorts, userId: string, draftId: string): Promise<ReelStepResult> {
  if (await ports.findPost(draftId)) return { ok: true };
  const videos = REEL_RATINGS.flatMap((r) => REEL_EXTENSIONS.map((extension) => reelObjectPath(userId, { draft_id: draftId, rating: r.key, extension })));
  const paths = [...videos, ...new Set(videos.map(reelPosterPath).filter((p): p is string => !!p))];
  return (await ports.removeObjects(paths)) ? { ok: true } : { ok: false, reason: "The unfinished upload could not be removed." };
}

/** Removes a published Reel everywhere: the stored video first, then the post it belongs to. */
export async function deleteReel(ports: ReelPorts, postId: string): Promise<ReelStepResult> {
  const media = await ports.findMedia(postId);
  if (!media) return { ok: false, reason: "This Reel was not found." };
  const poster = reelPosterPath(media.object_path);
  if (!(await ports.removeObjects(poster ? [media.object_path, poster] : [media.object_path]))) return { ok: false, reason: "The video could not be removed. Please try again." };
  return (await ports.deletePost(postId)) ? { ok: true } : { ok: false, reason: "The Reel could not be removed. Please try again." };
}

/** A new member's profile identity, from their account username. Usernames here allow a-z, 0-9, "_" and ".". */
export function identityUsername(platform: string | null | undefined, userId: string, attempt: number): string {
  const tail = userId.replace(/-/g, "").slice(0, 8);
  const base = (platform ?? "").toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 40);
  if (attempt === 0 && base.length >= 3) return base;
  return `${(base || "member").slice(0, 31)}_${tail}`;
}
