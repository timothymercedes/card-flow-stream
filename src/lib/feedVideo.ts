import { z } from "zod";
import { MAX_FEED_CAPTION } from "./feedPhoto";

// Client-safe rules for regular video posts in the Community Feed. They are ordinary feed posts with a
// video instead of a photo; they are not Reels and never appear in the Reels player.
export const MAX_FEED_VIDEO_BYTES = 20 * 1024 * 1024;
export const FEED_VIDEO_TYPES: Record<string, "mp4" | "webm" | "mov"> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
export const FEED_VIDEO_ACCEPT = Object.keys(FEED_VIDEO_TYPES).join(",");
export type FeedVideoExtension = "mp4" | "webm" | "mov";

export const feedVideoExtension = (type: string): FeedVideoExtension | null => FEED_VIDEO_TYPES[(type.split(";")[0] ?? "").trim().toLowerCase()] ?? null;

export function feedVideoPath(userId: string, fileId: string, extension: FeedVideoExtension) {
  return `${userId}/feed/${fileId}.${extension}`;
}

/** The upload must be a feed video inside the caller's own folder. */
export function feedVideoPathOwned(path: string, userId: string) {
  const parts = path.split("/");
  return parts.length === 3 && parts[0] === userId && parts[1] === "feed" && /^[A-Za-z0-9-]{8,64}\.(mp4|webm|mov)$/.test(parts[2] ?? "");
}

export const feedVideoInput = z.object({
  path: z.string().min(10).max(200).regex(/^[0-9a-f-]{36}\/feed\/[A-Za-z0-9-]{8,64}\.(mp4|webm|mov)$/),
  caption: z.string().trim().max(MAX_FEED_CAPTION),
  allowComments: z.boolean(),
  /** One small preview frame made on the device, used for the automatic content check. */
  poster: z.string().max(400_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/).nullable(),
});

/** A feed post's media address is a video when it is a feed upload ending in a video type. */
export function isFeedVideoUrl(url: string | null | undefined): boolean {
  return !!url && /\/feed\/[A-Za-z0-9-]{8,64}\.(mp4|webm|mov)(?:[?#].*)?$/i.test(url);
}

/** Why a chosen file cannot be attached, or null when it is fine. */
export function feedVideoFileProblem(file: { type: string; size: number }): string | null {
  if (!feedVideoExtension(file.type)) return "Choose an MP4, MOV or WebM video.";
  if (file.size > MAX_FEED_VIDEO_BYTES) return "Video must be under 20 MB. Pick a shorter clip.";
  if (file.size <= 0) return "That video is empty.";
  return null;
}
